// Character appearance: the doll stored in the PartUnitViewSettings part, and
// the appearance codes that move a look between characters and saves. Codes
// are interchangeable with the desktop editor's: base64 of the doll's compact
// JSON with every `$id`/`$ref` removed.

import { clone, num, parse, stringify } from '../core/lossless-json.js';
import { PartType, UnitType } from './game.js';

/** The genders the game knows. */
export const GENDERS = Object.freeze(['Female', 'Male']);

/** Body presets (`RacePreset`). @type {readonly import('./fields.js').Option[]} */
export const RACE_PRESETS = Object.freeze([
    Object.freeze({ value: '58181bf151eb0c0408f82546541dcc03', label: 'Human' }),
    Object.freeze({ value: '10d74847c1492bf428b462f948e69d4f', label: 'Human Large' }),
    Object.freeze({ value: 'e03b9c63971878743b8f53bdf14673ee', label: 'Human Thin' }),
]);

const RAMP_PROPERTY = Object.freeze({ primary: 'EntityRampIdices', secondary: 'EntitySecondaryRampIdices' });

/** Whether the unit has an appearance section (a view settings part; pets have none). */
export function hasAppearance(game, unit) {
    return game.unitType(unit) !== UnitType.Pet && game.part(unit, PartType.ViewSettings) !== undefined;
}

/**
 * The unit's raw doll object, or undefined: story companions and starships
 * have a view settings part without appearance data.
 */
export function doll(game, unit) {
    const part = game.part(unit, PartType.ViewSettings);
    return (part && game.partyDoc.get(part, 'Doll')) || undefined;
}

function requireDoll(game, unit) {
    const data = doll(game, unit);
    if (!data) throw new Error('This character has no appearance data.');
    return data;
}

/** Entity ids and ramp keys are 32 character asset GUIDs. */
export function isValidEntityId(value) {
    return typeof value === 'string' && value.length === 32;
}

// ---------------------------------------------------------------------- preset

/** The doll's gender ("Male" / "Female"). */
export function gender(game, unit) {
    return requireDoll(game, unit).Gender ?? null;
}

/**
 * Gender choices; a value the game does not list is offered first so it is not lost.
 * @returns {import('./fields.js').Option[]}
 */
export function genderOptions(game, unit) {
    const current = gender(game, unit);
    const values = GENDERS.includes(current) ? GENDERS : [current, ...GENDERS];
    return values.map(value => ({ value, label: value }));
}

/** Sets the gender on the doll and on the unit's description, which the game keeps in step. */
export function setGender(game, unit, value) {
    requireDoll(game, unit).Gender = value;
    const description = game.part(unit, PartType.Description);
    if (description) description.CustomGender = value;
}

/** The doll's body preset id (see RACE_PRESETS). */
export function racePreset(game, unit) {
    return requireDoll(game, unit).RacePreset ?? null;
}

/** Sets the body preset. */
export function setRacePreset(game, unit, value) {
    requireDoll(game, unit).RacePreset = value;
}

// ------------------------------------------------------------------- equipment

/** The equipment entity ids that make up the doll (hair, face, tattoos, ...). @returns {string[]} a copy */
export function equipmentEntityIds(game, unit) {
    const ids = requireDoll(game, unit).EquipmentEntityIds;
    return Array.isArray(ids) ? [...ids] : [];
}

/** Appends an equipment entity id. */
export function addEquipmentEntityId(game, unit, id) {
    if (!isValidEntityId(id)) throw new Error('An equipment entity id has 32 characters.');
    const data = requireDoll(game, unit);
    if (!Array.isArray(data.EquipmentEntityIds)) data.EquipmentEntityIds = [];
    data.EquipmentEntityIds.push(id);
}

/**
 * Removes the first occurrence of an equipment entity id.
 * @returns {boolean} whether it was found
 */
export function removeEquipmentEntityId(game, unit, id) {
    const ids = requireDoll(game, unit).EquipmentEntityIds;
    const index = Array.isArray(ids) ? ids.indexOf(id) : -1;
    if (index < 0) return false;
    ids.splice(index, 1);
    return true;
}

// ----------------------------------------------------------------------- ramps

function rampArray(game, unit, kind, create = false) {
    const property = RAMP_PROPERTY[kind];
    if (!property) throw new Error(`Unknown ramp list '${kind}'.`);
    const data = requireDoll(game, unit);
    if (!Array.isArray(data[property])) {
        if (!create) return [];
        data[property] = [];
    }
    return data[property];
}

/**
 * The colour ramp index per equipment entity.
 * @param {'primary' | 'secondary'} kind
 * @returns {{ key: string, value: number }[]} a copy, in save order
 */
export function rampIndices(game, unit, kind) {
    return game.partyDoc.items(rampArray(game, unit, kind))
        .map(entry => ({ key: entry?.Key ?? '', value: num(entry?.Value) }));
}

/** Appends a ramp index entry. @param {'primary' | 'secondary'} kind */
export function addRampIndex(game, unit, kind, key, value) {
    if (!isValidEntityId(key)) throw new Error('A style key has 32 characters.');
    if (!Number.isSafeInteger(value)) throw new RangeError('A style value must be a whole number.');
    rampArray(game, unit, kind, true).push({ Key: key, Value: value });
}

/**
 * Changes the value of the first ramp index entry with the given key.
 * @param {'primary' | 'secondary'} kind
 * @returns {boolean} whether the key was found
 */
export function setRampIndex(game, unit, kind, key, value) {
    if (!Number.isSafeInteger(value)) throw new RangeError('A style value must be a whole number.');
    const entry = game.partyDoc.items(rampArray(game, unit, kind)).find(candidate => candidate?.Key === key);
    if (!entry) return false;
    entry.Value = value;
    return true;
}

/**
 * Removes the first ramp index entry with the given key.
 * @param {'primary' | 'secondary'} kind
 * @returns {boolean} whether the key was found
 */
export function removeRampIndex(game, unit, kind, key) {
    const array = rampArray(game, unit, kind);
    const index = array.findIndex(item => game.partyDoc.deref(item)?.Key === key);
    if (index < 0) return false;
    array.splice(index, 1);
    return true;
}

// -------------------------------------------------------------- clothes colour

/** The clothes colour indices; -1 means "not set". @returns {{ primary: number, secondary: number }} */
export function clothesColors(game, unit) {
    const data = requireDoll(game, unit);
    return { primary: num(data.ClothesPrimaryIndex), secondary: num(data.ClothesSecondaryIndex) };
}

/** Sets one clothes colour index (-1 or greater). @param {'primary' | 'secondary'} which */
export function setClothesColor(game, unit, which, index) {
    if (!Number.isSafeInteger(index) || index < -1) throw new RangeError('A clothes colour index is a whole number of -1 or more.');
    const data = requireDoll(game, unit);
    if (which === 'primary') data.ClothesPrimaryIndex = index;
    else if (which === 'secondary') data.ClothesSecondaryIndex = index;
    else throw new Error(`Unknown clothes colour '${which}'.`);
}

// ----------------------------------------------------------------------- codes

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value) && value.constructor === Object;
/** Objects and arrays are merged into, everything else is replaced. */
const isContainer = value => Array.isArray(value) || isObject(value);

/** A deep copy without `$id` and `$ref` properties (a reference therefore becomes `{}`). */
function exportToken(token) {
    if (token === null || token === undefined) return null;
    if (Array.isArray(token)) return token.map(exportToken);
    if (isObject(token)) {
        const copy = {};
        for (const key of Object.keys(token)) {
            if (key === '$id' || key === '$ref') continue;
            copy[key] = exportToken(token[key]);
        }
        return copy;
    }
    return clone(token);
}

/**
 * Merges `source` into `target` the way the desktop editor imports a code:
 * the target keeps its `$` properties and its nested objects and arrays, loses
 * every other property, and then takes each property of the source; arrays
 * are replaced item for item, nested objects are merged the same way.
 */
function importTo(doc, source, target) {
    if (source === null || source === undefined || target === null || target === undefined) return;
    if (Array.isArray(source) && Array.isArray(target)) {
        target.length = 0;
        for (const item of source) target.push(item);
        return;
    }
    if (!isObject(source) || !isObject(target)) return;
    for (const key of Object.keys(target)) {
        if (!isContainer(target[key]) && !key.startsWith('$')) delete target[key];
    }
    for (const key of Object.keys(source)) {
        if (key === '$id' || key === '$ref') continue;
        const value = source[key];
        if (!(key in target)) target[key] = value;
        else if (isContainer(value)) importTo(doc, value, doc.deref(target[key]));
        else target[key] = value;
    }
}

function toBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
}

/** @returns {string | null} the decoded text, or null when `code` is not base64 */
function fromBase64(code) {
    const compact = code.replace(/[ \t\r\n]/g, '');
    if (compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) return null;
    const binary = atob(compact);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
}

/** @returns {object | null} the object a code holds, or null when the code is not valid */
function decodeCode(code) {
    if (typeof code !== 'string') return null;
    const text = fromBase64(code.trim().replace(/^"+|"+$/g, ''));
    if (text === null || text === '') return null;
    try {
        const data = parse(text.replace(/^﻿/, ''));
        return isObject(data) ? data : null;
    }
    catch {
        return null;
    }
}

/** Whether a pasted text is an appearance code that `importAppearanceCode` accepts. */
export function isValidAppearanceCode(code) {
    return decodeCode(code) !== null;
}

/** The unit's appearance as a code that this editor and the desktop editor can import. */
export function exportAppearanceCode(game, unit) {
    return toBase64(stringify(exportToken(requireDoll(game, unit))));
}

/**
 * Replaces the unit's appearance with the one in the code. The doll keeps its
 * identity (`$id`); the unit's description takes over the imported gender.
 */
export function importAppearanceCode(game, unit, code) {
    const target = requireDoll(game, unit);
    const data = decodeCode(code);
    if (data === null) throw new Error('This is not a valid appearance code.');
    // A code never carries reference ids; drop any so they cannot clash with the save's.
    importTo(game.partyDoc, exportToken(data), target);
    const description = game.part(unit, PartType.Description);
    if (description) description.CustomGender = target.Gender ?? null;
}
