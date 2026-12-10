// A Rogue Trader `.zks` save opened for editing.
//
// Only header.json, player.json and party.json are parsed. Every other entry
// (area state, fog of war, thumbnails, history) is carried over byte for byte.

import { JsonDoc } from '../core/json-doc.js';
import { md5 } from '../core/md5.js';
import { ZipReader, rewriteZip } from '../core/zip.js';

const HEADER = 'header.json';
const PLAYER = 'player.json';
const PARTY = 'party.json';
const CHECKSUMS = 'checksums';

const encoder = new TextEncoder();

export class SaveFormatError extends Error { }

export class SaveDocument {
    /**
     * @param {ZipReader} zip
     * @param {JsonDoc} header
     * @param {JsonDoc} player
     * @param {JsonDoc} party
     */
    constructor(zip, header, player, party) {
        this.zip = zip;
        this.header = header;
        this.player = player;
        this.party = party;
    }

    /** @param {Blob} blob */
    static async open(blob) {
        let zip;
        try {
            zip = await ZipReader.open(blob);
        }
        catch (error) {
            throw new SaveFormatError(`This does not look like a save file: ${error.message}`);
        }
        if (!zip.has(HEADER)) throw new SaveFormatError('This archive has no header.json, so it is not an Owlcat save.');
        if (zip.has('player.owl') || zip.has('party.owl')) {
            throw new SaveFormatError('This is a Warhammer 40,000: Dark Heresy save. Only Rogue Trader saves are supported.');
        }
        if (!zip.has(PLAYER) || !zip.has(PARTY)) {
            throw new SaveFormatError('This save is missing player.json or party.json.');
        }
        const [header, player, party] = await Promise.all(
            [HEADER, PLAYER, PARTY].map(async name => new JsonDoc(name, await zip.readText(name))),
        );
        if (player.root === null || typeof player.root !== 'object' || !('StarSystemsState' in player.root)) {
            throw new SaveFormatError('This save is from another Owlcat game. Only Warhammer 40,000: Rogue Trader saves are supported.');
        }
        return new SaveDocument(zip, header, player, party);
    }

    get docs() {
        return [this.header, this.player, this.party];
    }

    get hasChanges() {
        return this.docs.some(doc => doc.hasChanges);
    }

    /** Parts that would not re-serialise to their original bytes even when untouched. */
    get lossyParts() {
        return this.docs.filter(doc => !doc.isLossless).map(doc => doc.name);
    }

    /**
     * Builds the edited archive.
     * @returns {Promise<{ blob: Blob, changed: string[], dangling: string[] }>}
     */
    async build() {
        const changes = new Map();
        const dangling = [];
        for (const doc of this.docs) {
            for (const id of doc.normalize()) dangling.push(`${doc.name}#${id}`);
            const text = doc.serialize();
            if (text !== doc.originalText) changes.set(this.zip.entry(doc.name).name, encoder.encode(text));
        }

        if (this.zip.has(CHECKSUMS) && changes.size > 0) {
            let manifest = await this.zip.read(CHECKSUMS);
            let touched = false;
            for (const [name, bytes] of changes) {
                const updated = replaceChecksum(manifest, name, bytes);
                if (updated) {
                    manifest = updated;
                    touched = true;
                }
            }
            if (touched) changes.set(this.zip.entry(CHECKSUMS).name, manifest);
        }

        const blob = await rewriteZip(this.zip, changes);
        return { blob, changed: [...changes.keys()], dangling };
    }

    /** Call after the built archive was written successfully. */
    acceptChanges() {
        for (const doc of this.docs) doc.acceptChanges();
    }
}

/**
 * The game stores an MD5 per JSON entry in `checksums`, as
 * `<entry name>: <digest>\n===========\n`. The digest is the 16 raw MD5 bytes
 * run through an ASCII decoder, so every byte above 0x7F became '?'.
 */
export function checksumDigest(bytes) {
    return md5(bytes).map(byte => (byte > 0x7f ? 0x3f : byte));
}

const SEPARATOR = encoder.encode('\n===========\n');

function endsWithSeparator(manifest, end) {
    if (end < SEPARATOR.length) return false;
    for (let i = 0; i < SEPARATOR.length; i++) {
        if (manifest[end - SEPARATOR.length + i] !== SEPARATOR[i]) return false;
    }
    return true;
}

/** @returns {Uint8Array | null} the updated manifest, or null when the entry is not listed */
export function replaceChecksum(manifest, entryName, bytes) {
    const prefix = encoder.encode(`${entryName}: `);
    for (let start = 0; start + prefix.length + 16 <= manifest.length; start++) {
        // A line starts at the beginning of the manifest or right after a separator.
        if (start !== 0 && !endsWithSeparator(manifest, start)) continue;
        let matches = true;
        for (let i = 0; i < prefix.length; i++) {
            if (manifest[start + i] !== prefix[i]) {
                matches = false;
                break;
            }
        }
        if (!matches) continue;
        const updated = manifest.slice();
        updated.set(checksumDigest(bytes), start + prefix.length);
        return updated;
    }
    return null;
}
