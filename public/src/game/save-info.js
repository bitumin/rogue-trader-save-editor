// Header-level helpers: what a save list shows about a save, the header updates
// that belong to saving, and the naming rule for new manual saves.
//
// Ported from Arcemi.SaveGameEditor/Models/EditFileSession.cs (`Save`),
// Components/SaveGamesView.razor, Arcemi.Models/SaveFileHeader.cs,
// SaveFileLocation.cs and FileSystemSaveFileIterator.cs.

import { JsonDoc } from '../core/json-doc.js';
import { formatTimeSpan, parseTimeSpan } from '../core/timespan.js';
import { Game, PartType, newGuid } from './game.js';

/** Values of the header's `Type` the editor itself deals with. */
export const SaveType = Object.freeze({ Manual: 'Manual', Auto: 'Auto', Quick: 'Quick' });

const EXTENSION = '.zks';
const HEADER_KEYS = ['PlayerCharacterName', 'GameId', 'GameSaveTime', 'Type', 'Name', 'QuickSaveNumber'];

/**
 * "3d 4h 12min", the desktop editor's `AsDisplayableDayHourMinute`.
 * @param {string | null | undefined} value .NET TimeSpan text
 */
export function displayDayHourMinute(value) {
    const parts = parseTimeSpan(value);
    const sign = parts.negative ? -1 : 1;
    const part = n => (n === 0 ? 0 : sign * n);
    return `${part(parts.days)}d ${part(parts.hours)}h ${part(parts.minutes)}min`;
}

/**
 * @typedef {object} SaveSummary
 * @property {string} name the save's name in the game's load screen
 * @property {string} playerCharacterName
 * @property {string} area blueprint id of the area
 * @property {string} areaName readable area name, or the id when unknown
 * @property {string} type "Manual", "Quick", "Auto", "IronMan", ...
 * @property {boolean} isManual
 * @property {number} quickSaveNumber
 * @property {string} gameTime campaign time, e.g. "100d 16h 42min"
 * @property {string} realTime playtime, e.g. "0d 12h 28min"
 * @property {string} systemSaveTime when the save was written, as stored (ISO 8601)
 * @property {number} systemSaveTimeMs the same as epoch milliseconds, NaN when unreadable
 * @property {string} gameId identifies the playthrough; saves are grouped by it
 */

/**
 * What a save list shows about a save.
 * @param {object} headerRoot root object of header.json
 * @param {import('../data/blueprints.js').Blueprints} [blueprints]
 * @returns {SaveSummary}
 */
export function saveSummary(headerRoot, blueprints) {
    const header = headerRoot ?? {};
    const string = key => (typeof header[key] === 'string' ? header[key] : '');
    const area = string('Area');
    const type = string('Type');
    const systemSaveTime = string('SystemSaveTime');
    return {
        name: string('Name'),
        playerCharacterName: string('PlayerCharacterName') || string('GameName'),
        area,
        areaName: blueprints ? blueprints.name(area) : area,
        type,
        isManual: type === SaveType.Manual,
        quickSaveNumber: Number(header.QuickSaveNumber) || 0,
        gameTime: displayDayHourMinute(header.GameSaveTime),
        realTime: displayDayHourMinute(header.GameTotalTime),
        systemSaveTime,
        systemSaveTimeMs: Date.parse(systemSaveTime),
        gameId: string('GameId'),
    };
}

/**
 * Groups saves by playthrough like the desktop editor's save list: saves without
 * a GameId are left out, each group lists its newest save first and the groups
 * are ordered by their newest save.
 * @template {{ summary: SaveSummary }} T
 * @param {T[]} saves anything carrying a `summary`
 * @returns {{ gameId: string, playerCharacterName: string, lastSystemSaveTimeMs: number, saves: T[] }[]}
 */
export function groupSaves(saves) {
    const time = save => (Number.isNaN(save.summary.systemSaveTimeMs) ? -Infinity : save.summary.systemSaveTimeMs);
    const groups = new Map();
    for (const save of saves) {
        const id = save.summary.gameId;
        if (!id) continue;
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(save);
    }
    return [...groups.entries()]
        .map(([gameId, members]) => {
            const sorted = members.slice().sort((a, b) => time(b) - time(a));
            return {
                gameId,
                playerCharacterName: sorted[0].summary.playerCharacterName,
                lastSystemSaveTimeMs: time(sorted[0]),
                saves: sorted,
            };
        })
        .sort((a, b) => b.lastSystemSaveTimeMs - a.lastSystemSaveTimeMs);
}

/**
 * The main character's current name: the custom name in its PartUnitDescription,
 * or the blueprint's name when there is none. '' when it cannot be determined.
 * @param {import('./game.js').Game} game
 */
export function mainCharacterName(game) {
    const unit = game.mainCharacter;
    if (!unit) return '';
    const customName = game.part(unit, PartType.Description)?.CustomName;
    if (typeof customName === 'string') return customName;
    return game.blueprints.get(unit.Blueprint)?.displayName ?? '';
}

/**
 * The main character's name when the save was opened (or last saved): the
 * documents' saved baseline is parsed again, so this never goes stale.
 * @param {import('./game.js').Game} game
 */
export function openedMainCharacterName(game) {
    const baseline = new Game({
        header: game.headerDoc,
        player: new JsonDoc(game.playerDoc.name, game.playerDoc.originalText),
        party: new JsonDoc(game.partyDoc.name, game.partyDoc.originalText),
    }, game.blueprints);
    return mainCharacterName(baseline);
}

function sameTime(a, b) {
    const x = parseTimeSpan(a);
    const y = parseTimeSpan(b);
    return x.negative === y.negative && x.days === y.days && x.hours === y.hours && x.minutes === y.minutes
        && x.seconds === y.seconds && x.fraction.padEnd(7, '0') === y.fraction.padEnd(7, '0');
}

/** The text .NET writes for a TimeSpan value. */
function canonicalTime(value) {
    const parts = parseTimeSpan(value);
    return formatTimeSpan(parts);
}

/**
 * The display name of a save created from what the user typed or picked: the
 * name without a `.zks` extension.
 * @param {string} name
 */
export function saveNameOf(name) {
    const text = String(name ?? '');
    return text.toLowerCase().endsWith(EXTENSION) ? text.slice(0, -EXTENSION.length) : text;
}

/**
 * Updates header.json for saving, exactly as the desktop editor does right
 * before it writes the file:
 *  - a renamed (or replaced) main character becomes the header's
 *    PlayerCharacterName and the save gets a new GameId, so the game lists it as
 *    its own playthrough;
 *  - GameSaveTime follows the player's GameTime;
 *  - "save as": saving over another save keeps that save's Type, Name and
 *    QuickSaveNumber (`targetHeader`); saving to a new file (`fileName` and/or
 *    `name`) makes it a manual save named after what the user chose.
 * Pass none of these when the save is written back to the file it came from.
 * @param {import('./game.js').Game} game
 * @param {object} [options]
 * @param {string} [options.fileName] file name of the new save. Only used for the save's
 *   name when `name` is not given; a generated "Manual_N_" prefix would then show up in it.
 * @param {string} [options.name] the name the user typed or picked, with or without `.zks`;
 *   it becomes the header's Name
 * @param {object} [options.targetHeader] header.json root of the save being overwritten
 * @param {string} [options.openedCharacterName] the main character's name when the save was
 *   opened or last saved; determined from the unedited documents when omitted
 * @returns {() => void} undo: restores the header, for when writing the file fails
 */
export function prepareHeaderForSave(game, options = {}) {
    const header = game.header;
    const previous = HEADER_KEYS.map(key => ({ key, present: key in header, value: header[key] }));
    const undo = () => {
        for (const { key, present, value } of previous) {
            if (present) header[key] = value;
            else delete header[key];
        }
    };

    try {
        const opened = options.openedCharacterName ?? openedMainCharacterName(game);
        const current = mainCharacterName(game);
        if (opened && current && opened.toLowerCase() !== current.toLowerCase()) {
            header.PlayerCharacterName = current;
            header.GameId = newGuid();
        }

        const gameTime = game.player.GameTime;
        if (!sameTime(header.GameSaveTime, gameTime)) header.GameSaveTime = canonicalTime(gameTime);

        const target = options.targetHeader;
        if (target) {
            header.Type = target.Type ?? null;
            header.Name = target.Name ?? null;
            header.QuickSaveNumber = Number(target.QuickSaveNumber) || 0;
        }
        else if ((options.name ?? options.fileName ?? null) !== null) {
            header.Type = SaveType.Manual;
            header.QuickSaveNumber = 0;
            header.Name = saveNameOf(options.name ?? options.fileName);
        }
    }
    catch (error) {
        undo();
        throw error;
    }
    return undo;
}

/**
 * The highest N among files named `Manual_N_….zks`, 0 when there is none.
 * @param {Iterable<string>} existingFileNames
 */
export function lastManualSaveIndex(existingFileNames) {
    let last = 0;
    for (const fileName of existingFileNames) {
        const lower = fileName.toLowerCase();
        if (!lower.startsWith('manual_') || !lower.endsWith(EXTENSION)) continue;
        const end = fileName.indexOf('_', 7);
        if (end < 0) continue;
        const digits = fileName.slice(7, end);
        if (!/^\s*[+-]?\d+\s*$/.test(digits)) continue;
        const n = Number(digits);
        if (n <= 2147483647 && n > last) last = n;
    }
    return last;
}

/**
 * The file name for a save called `name`, following the game's convention for
 * manual saves: spaces become underscores and, unless the name already starts
 * with "Manual_" or is an existing file, it gets the next free "Manual_N_" prefix.
 *
 *   nextManualSaveName(['Manual_4_Rykad.zks'], 'Before the fight') → 'Manual_5_Before_the_fight.zks'
 *
 * @param {Iterable<string>} existingFileNames file names in the save folder
 * @param {string} name what the user typed, with or without `.zks`
 * @returns {string} file name including the `.zks` extension
 */
export function nextManualSaveName(existingFileNames, name) {
    const existing = [...existingFileNames];
    const typed = String(name ?? '');
    const exists = existing.some(fileName => fileName.toLowerCase() === typed.toLowerCase());
    let fileName;
    if (typed.toLowerCase().endsWith(EXTENSION)) {
        const base = typed.slice(0, -EXTENSION.length);
        fileName = exists ? base : base.replaceAll(' ', '_');
    }
    else {
        // Anything after a dot is part of the name, not an extension.
        fileName = typed.replaceAll('.', '_').replaceAll(' ', '_');
    }
    if (!exists && !fileName.toLowerCase().startsWith('manual_')) {
        fileName = `Manual_${lastManualSaveIndex(existing) + 1}_${fileName}`;
    }
    return fileName + EXTENSION;
}
