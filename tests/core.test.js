import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { JsonDoc } from '../public/src/core/json-doc.js';
import { JsonNumber, float, num, parse, stringify } from '../public/src/core/lossless-json.js';
import { md5 } from '../public/src/core/md5.js';
import { formatTimeSpan, parseTimeSpan, secondsToTimeSpan, timeSpanToSeconds } from '../public/src/core/timespan.js';
import { ZipReader, crc32, rewriteZip } from '../public/src/core/zip.js';

test('lossless json keeps number lexemes', () => {
    const text = '{"a":1,"b":1.0,"c":-0.5,"d":1E-05,"e":12345678901234567890,"f":[0.0,2],"g":"x\\"y\\n","h":null,"i":true}';
    const value = parse(text);
    assert.equal(value.a, 1);
    assert.ok(value.b instanceof JsonNumber);
    assert.equal(num(value.b), 1);
    assert.equal(stringify(value), text);
});

test('lossless json writes new numbers like Json.NET', () => {
    assert.equal(stringify({ a: float(3), b: float(0.25), c: 7, d: float(1e-7) }), '{"a":3.0,"b":0.25,"c":7,"d":1E-07}');
});

test('lossless json escapes like Json.NET', () => {
    assert.equal(stringify('a\u0001\u2028/é'), '"a\\u0001\\u2028/é"');
});

test('md5 matches node crypto', () => {
    for (const size of [0, 1, 55, 56, 63, 64, 65, 1000, 70000]) {
        const bytes = new Uint8Array(size).map((_, i) => (i * 31 + size) & 0xff);
        assert.equal(Buffer.from(md5(bytes)).toString('hex'), createHash('md5').update(bytes).digest('hex'));
    }
});

test('timespan round trips', () => {
    for (const text of ['01:22:59.4467018', '20.00:00:00', '12:00:00', '-1.02:03:04', '00:00:00']) {
        assert.equal(formatTimeSpan(parseTimeSpan(text)), text);
    }
    assert.equal(formatTimeSpan({ days: 0, hours: 30, minutes: 61, seconds: 5, fraction: '' }), '1.07:01:05');
    assert.equal(secondsToTimeSpan(timeSpanToSeconds('2.03:04:05.5000000')), '2.03:04:05.5000000');
});

test('json doc creates ids after the highest existing one', () => {
    const doc = new JsonDoc('t', '{"$id":"1","a":{"$id":"7"},"b":{"$ref":"7"}}');
    assert.equal(doc.get(doc.root, 'b'), doc.root.a);
    assert.equal(doc.create().$id, '8');
    assert.equal(doc.hasChanges, false);
});

test('normalize moves a definition to the first surviving reference', () => {
    const doc = new JsonDoc('t', '{"$id":"1","list":[{"$id":"2","inner":{"$id":"3","v":1}},{"$id":"4","use":{"$ref":"3"}}]}');
    doc.root.list.splice(0, 1);
    assert.equal(doc.serialize(), '{"$id":"1","list":[{"$id":"4","use":{"$id":"3","v":1}}]}');
});

test('normalize hoists a definition that follows its reference', () => {
    const doc = new JsonDoc('t', '{"$id":"1","a":null,"b":{"$id":"2","v":1}}');
    doc.root.a = doc.ref(doc.root.b);
    assert.equal(doc.serialize(), '{"$id":"1","a":{"$id":"2","v":1},"b":{"$ref":"2"}}');
});

test('normalize keeps a nested definition single when its owner is detached', () => {
    const doc = new JsonDoc('t', '{"$id":"1","first":{"$ref":"9"},"x":[{"$id":"2","inner":{"$id":"3"}}],"y":{"$ref":"3"},"z":{"$ref":"2"}}'.replace('{"$ref":"9"}', 'null'));
    doc.root.x.length = 0;
    assert.equal(doc.serialize(), '{"$id":"1","first":null,"x":[],"y":{"$id":"3"},"z":{"$id":"2","inner":{"$ref":"3"}}}');
});

test('zip rewrite copies untouched entries and replaces changed ones', async () => {
    const { zipSync } = await buildFixtureZip();
    const reader = await ZipReader.open(new Blob([zipSync]));
    assert.deepEqual(reader.entries.map(entry => entry.name), ['a.json', 'big.bin']);
    const replacement = new TextEncoder().encode('{"changed":true}');
    const blob = await rewriteZip(reader, new Map([['a.json', replacement]]));
    const again = await ZipReader.open(blob);
    assert.equal(await again.readText('a.json'), '{"changed":true}');
    const big = await again.read('big.bin');
    assert.equal(big.length, 200000);
    assert.equal(crc32(big), reader.entry('big.bin').crc);
    assert.equal(again.entry('big.bin').compressedSize, reader.entry('big.bin').compressedSize);
});

// Builds a tiny archive with our own writer primitives so the test has no dependencies.
async function buildFixtureZip() {
    const { deflateRaw } = await import('../public/src/core/zip.js');
    const files = [
        ['a.json', new TextEncoder().encode('{"a":1}')],
        ['big.bin', new Uint8Array(200000).map((_, i) => (i % 7) * 3)],
    ];
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const [name, bytes] of files) {
        const nameBytes = new TextEncoder().encode(name);
        const data = await deflateRaw(bytes);
        const local = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(8, 8, true);
        lv.setUint32(14, crc32(bytes), true);
        lv.setUint32(18, data.length, true);
        lv.setUint32(22, bytes.length, true);
        lv.setUint16(26, nameBytes.length, true);
        local.set(nameBytes, 30);
        const record = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(record.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(10, 8, true);
        cv.setUint32(16, crc32(bytes), true);
        cv.setUint32(20, data.length, true);
        cv.setUint32(24, bytes.length, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint32(42, offset, true);
        record.set(nameBytes, 46);
        chunks.push(local, data);
        central.push(record);
        offset += local.length + data.length;
    }
    const size = central.reduce((total, record) => total + record.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, size, true);
    ev.setUint32(16, offset, true);
    return { zipSync: new Uint8Array(await new Blob([...chunks, ...central, end]).arrayBuffer()) };
}
