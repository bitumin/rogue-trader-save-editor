// Minimal ZIP reader/writer built on the Compression Streams API.
//
// Owlcat `.zks` saves are plain deflate ZIP archives. Most of their weight is
// fog-of-war and area data the editor never touches, so the writer copies the
// original compressed bytes of every unchanged entry straight from the source
// Blob and only deflates the entries that were replaced.

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const UTF8_FLAG = 0x0800;
const DESCRIPTOR_FLAG = 0x0008;

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[n] = c >>> 0;
}

export function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

async function transform(bytes, stream) {
    const piped = new Blob([bytes]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(piped).arrayBuffer());
}

export const deflateRaw = bytes => transform(bytes, new CompressionStream('deflate-raw'));
export const inflateRaw = bytes => transform(bytes, new DecompressionStream('deflate-raw'));

const utf8 = new TextDecoder('utf-8');
const cp437 = new TextDecoder('latin1');

/**
 * @typedef {object} ZipEntry
 * @property {string} name
 * @property {Uint8Array} nameBytes
 * @property {number} flags
 * @property {number} method 0 = stored, 8 = deflate
 * @property {number} time DOS time
 * @property {number} date DOS date
 * @property {number} crc
 * @property {number} compressedSize
 * @property {number} size
 * @property {number} internalAttributes
 * @property {number} externalAttributes
 * @property {number} versionMadeBy
 * @property {number} localOffset
 */

export class ZipReader {
    /** @param {Blob} blob @param {ZipEntry[]} entries */
    constructor(blob, entries) {
        this.blob = blob;
        this.entries = entries;
        this.byName = new Map(entries.map(entry => [entry.name.toLowerCase(), entry]));
    }

    /** @param {Blob} blob */
    static async open(blob) {
        const tailSize = Math.min(blob.size, 0xffff + 22);
        const tail = new Uint8Array(await blob.slice(blob.size - tailSize).arrayBuffer());
        const tailView = new DataView(tail.buffer);
        let end = -1;
        for (let i = tail.length - 22; i >= 0; i--) {
            if (tailView.getUint32(i, true) === SIG_END) {
                end = i;
                break;
            }
        }
        if (end < 0) throw new Error('This file is not a ZIP archive (no end of central directory record).');

        const count = tailView.getUint16(end + 10, true);
        const directorySize = tailView.getUint32(end + 12, true);
        const directoryOffset = tailView.getUint32(end + 16, true);
        if (count === 0xffff || directoryOffset === 0xffffffff || directorySize === 0xffffffff) {
            throw new Error('ZIP64 archives are not supported.');
        }

        const directory = new Uint8Array(await blob.slice(directoryOffset, directoryOffset + directorySize).arrayBuffer());
        const view = new DataView(directory.buffer);
        const entries = [];
        let pos = 0;
        for (let i = 0; i < count; i++) {
            if (view.getUint32(pos, true) !== SIG_CENTRAL) throw new Error('The ZIP central directory is corrupt.');
            const flags = view.getUint16(pos + 8, true);
            const nameLength = view.getUint16(pos + 28, true);
            const extraLength = view.getUint16(pos + 30, true);
            const commentLength = view.getUint16(pos + 32, true);
            const nameBytes = directory.slice(pos + 46, pos + 46 + nameLength);
            if (flags & 0x0001) throw new Error('Encrypted ZIP entries are not supported.');
            entries.push({
                name: (flags & UTF8_FLAG ? utf8 : cp437).decode(nameBytes),
                nameBytes,
                flags,
                versionMadeBy: view.getUint16(pos + 4, true),
                method: view.getUint16(pos + 10, true),
                time: view.getUint16(pos + 12, true),
                date: view.getUint16(pos + 14, true),
                crc: view.getUint32(pos + 16, true),
                compressedSize: view.getUint32(pos + 20, true),
                size: view.getUint32(pos + 24, true),
                internalAttributes: view.getUint16(pos + 36, true),
                externalAttributes: view.getUint32(pos + 38, true),
                localOffset: view.getUint32(pos + 42, true),
            });
            pos += 46 + nameLength + extraLength + commentLength;
        }
        return new ZipReader(blob, entries);
    }

    has(name) {
        return this.byName.has(name.toLowerCase());
    }

    /** @returns {ZipEntry | undefined} */
    entry(name) {
        return this.byName.get(name.toLowerCase());
    }

    /** The entry's compressed payload as a slice of the source Blob (no copy). */
    async rawData(entry) {
        const header = new DataView(await this.blob.slice(entry.localOffset, entry.localOffset + 30).arrayBuffer());
        if (header.getUint32(0, true) !== SIG_LOCAL) throw new Error(`The ZIP entry '${entry.name}' is corrupt.`);
        const start = entry.localOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
        return this.blob.slice(start, start + entry.compressedSize);
    }

    /** @returns {Promise<Uint8Array>} the entry's uncompressed bytes */
    async read(name) {
        const entry = this.entry(name);
        if (!entry) throw new Error(`The save does not contain '${name}'.`);
        const raw = new Uint8Array(await (await this.rawData(entry)).arrayBuffer());
        let bytes;
        if (entry.method === 0) bytes = raw;
        else if (entry.method === 8) bytes = await inflateRaw(raw);
        else throw new Error(`Unsupported ZIP compression method ${entry.method} for '${entry.name}'.`);
        if (crc32(bytes) !== entry.crc) throw new Error(`The ZIP entry '${entry.name}' failed its CRC check.`);
        return bytes;
    }

    async readText(name) {
        return utf8.decode(await this.read(name));
    }
}

/**
 * Builds a new archive from `reader`, keeping entry order, names, timestamps
 * and attributes, and substituting the payload of every entry in `changes`.
 * @param {ZipReader} reader
 * @param {Map<string, Uint8Array>} changes entry name -> new uncompressed bytes
 * @returns {Promise<Blob>}
 */
export async function rewriteZip(reader, changes) {
    const parts = [];
    const central = [];
    let offset = 0;

    for (const entry of reader.entries) {
        let method = entry.method;
        let crc = entry.crc;
        let size = entry.size;
        let data;
        if (changes.has(entry.name)) {
            const bytes = changes.get(entry.name);
            const deflated = await deflateRaw(bytes);
            method = 8;
            crc = crc32(bytes);
            size = bytes.length;
            data = new Blob([deflated]);
        }
        else {
            data = await reader.rawData(entry);
        }
        // Sizes are written up front, so a streaming data descriptor is never needed.
        const flags = entry.flags & ~DESCRIPTOR_FLAG;

        const local = new Uint8Array(30 + entry.nameBytes.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, SIG_LOCAL, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, flags, true);
        lv.setUint16(8, method, true);
        lv.setUint16(10, entry.time, true);
        lv.setUint16(12, entry.date, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, data.size, true);
        lv.setUint32(22, size, true);
        lv.setUint16(26, entry.nameBytes.length, true);
        lv.setUint16(28, 0, true);
        local.set(entry.nameBytes, 30);

        const record = new Uint8Array(46 + entry.nameBytes.length);
        const cv = new DataView(record.buffer);
        cv.setUint32(0, SIG_CENTRAL, true);
        cv.setUint16(4, entry.versionMadeBy, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, flags, true);
        cv.setUint16(10, method, true);
        cv.setUint16(12, entry.time, true);
        cv.setUint16(14, entry.date, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, data.size, true);
        cv.setUint32(24, size, true);
        cv.setUint16(28, entry.nameBytes.length, true);
        cv.setUint16(36, entry.internalAttributes, true);
        cv.setUint32(38, entry.externalAttributes, true);
        cv.setUint32(42, offset, true);
        record.set(entry.nameBytes, 46);

        parts.push(local, data);
        central.push(record);
        offset += local.length + data.size;
        if (offset > 0xfffffffe) throw new Error('The save is too large to write without ZIP64.');
    }

    const directorySize = central.reduce((total, record) => total + record.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, SIG_END, true);
    ev.setUint16(8, central.length, true);
    ev.setUint16(10, central.length, true);
    ev.setUint32(12, directorySize, true);
    ev.setUint32(16, offset, true);

    return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
