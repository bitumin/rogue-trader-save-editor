import assert from 'node:assert/strict';
import { test } from 'node:test';

import { num } from '../public/src/core/lossless-json.js';
import { ZipReader } from '../public/src/core/zip.js';
import { SaveDocument, checksumDigest } from '../public/src/save/save-document.js';
import { findSaves, readSaveBlob } from './helpers.js';

const saves = findSaves();
const skip = saves.length === 0 ? 'no Rogue Trader saves found (set RT_SAVE_DIR)' : false;
const limit = Number(process.env.RT_SAVE_LIMIT ?? 6);

test('every part of a real save re-serialises byte for byte', { skip }, async () => {
    for (const path of saves.slice(0, limit)) {
        const save = await SaveDocument.open(readSaveBlob(path));
        assert.deepEqual(save.lossyParts, [], path);
        assert.equal(save.hasChanges, false, path);
        for (const doc of save.docs) assert.deepEqual(doc.normalize(), [], `${path} ${doc.name}`);
    }
});

test('the checksum manifest of a real save matches our digest', { skip }, async () => {
    const zip = await ZipReader.open(readSaveBlob(saves[0]));
    if (!zip.has('checksums')) return;
    const manifest = Buffer.from(await zip.read('checksums'));
    for (const name of ['player.json', 'party.json']) {
        const line = Buffer.concat([Buffer.from(`${name}: `), Buffer.from(checksumDigest(await zip.read(name)))]);
        assert.ok(manifest.includes(line), `${name} digest not found in manifest`);
    }
});

test('an edit changes only the edited part and its checksum', { skip }, async () => {
    const source = readSaveBlob(saves[0]);
    const save = await SaveDocument.open(source);
    const scrap = save.player.root.Scrap;
    scrap.m_Value = num(scrap.m_Value) + 1234;
    const expected = scrap.m_Value;

    const { blob, changed, dangling } = await save.build();
    assert.deepEqual(dangling, []);
    assert.deepEqual(changed.sort(), save.zip.has('checksums') ? ['checksums', 'player.json'] : ['player.json']);

    const before = await ZipReader.open(source);
    const after = await ZipReader.open(blob);
    assert.deepEqual(after.entries.map(entry => entry.name), before.entries.map(entry => entry.name));
    for (const entry of before.entries) {
        const other = after.entry(entry.name);
        assert.equal(other.time, entry.time);
        assert.equal(other.date, entry.date);
        if (changed.includes(entry.name)) continue;
        assert.equal(other.crc, entry.crc, entry.name);
        assert.equal(other.compressedSize, entry.compressedSize, entry.name);
    }

    const reopened = await SaveDocument.open(blob);
    assert.equal(num(reopened.player.root.Scrap.m_Value), expected);
    assert.equal(reopened.party.serialize(), save.party.originalText);
    if (after.has('checksums')) {
        const manifest = Buffer.from(await after.read('checksums'));
        const line = Buffer.concat([Buffer.from('player.json: '), Buffer.from(checksumDigest(await after.read('player.json')))]);
        assert.ok(manifest.includes(line));
        assert.equal(manifest.length, (await before.read('checksums')).length);
    }
});
