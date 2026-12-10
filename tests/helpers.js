// Real saves are not checked in (they are large and personal). Tests that need
// one look in RT_SAVE_DIR, falling back to the default macOS save folder, and
// skip themselves when no save is available.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
    process.env.RT_SAVE_DIR,
    join(homedir(), 'Library/Application Support/com.Owlcat-Games.Warhammer-40000-Rogue-Trader/Saved Games'),
    join(homedir(), 'AppData/LocalLow/Owlcat Games/Warhammer 40000 Rogue Trader/Saved Games'),
    join(homedir(), '.config/unity3d/Owlcat Games/Warhammer 40000 Rogue Trader/Saved Games'),
].filter(Boolean);

/** @returns {string[]} absolute paths of available saves, newest first */
export function findSaves() {
    for (const dir of CANDIDATES) {
        if (!existsSync(dir)) continue;
        const saves = readdirSync(dir)
            .filter(name => name.endsWith('.zks') || name.endsWith('.zks.bck'))
            .map(name => join(dir, name))
            .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
        if (saves.length > 0) return saves;
    }
    return [];
}

export function readSaveBlob(path) {
    return new Blob([readFileSync(path)]);
}
