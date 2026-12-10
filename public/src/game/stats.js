// Unit stats: the base values in the PartStatsContainer part, grouped the way
// the editor shows them, plus adding and removing the psy rating stat.

import { num } from '../core/lossless-json.js';
import { PartType } from './game.js';
import { asDisplayable } from './units.js';

const PSY_RATING = 'PsyRating';
const NAME_PREFIXES = ['Skill', 'Warhammer', 'Save'];
const GROUP_ORDER = ['General', 'Ship', 'Attributes', 'Skills', 'Saves', 'Combat', 'Other'];

/**
 * @typedef {object} Stat
 * @property {string} key the stat's key in the save, e.g. "WarhammerBallisticSkill"
 * @property {string} name readable name, e.g. "Ballistic Skill"
 * @property {number} value the base value; assigning writes it to the save (integers only)
 */

/**
 * @typedef {object} StatGroup
 * @property {string} name "General", "Ship", "Attributes", "Skills", "Saves", "Combat" or "Other"
 * @property {Stat[]} stats
 */

function converter(game, unit) {
    const part = game.part(unit, PartType.Stats);
    const container = part && game.partyDoc.get(part, 'Container');
    return Array.isArray(container?.ContainerConverter) ? container.ContainerConverter : undefined;
}

function groupOf(key) {
    if (key === 'HitPoints' || key === 'Resolve' || key === PSY_RATING) return 'General';
    if (key === 'Inertia' || key === 'Morale' || key === 'Crew' || key === 'MilitaryRating') return 'Ship';
    if (key.startsWith('Turret') || key.startsWith('Armour')) return 'Ship';
    if (key === 'AttackOfOpportunityCount' || key === 'Initiative' || key === 'Speed') return 'Combat';
    if (key.startsWith('Skill')) return 'Skills';
    if (key.startsWith('Warhammer')) return 'Attributes';
    if (key.startsWith('Save')) return 'Saves';
    return 'Other';
}

/** Readable name of a stat key: the "Skill"/"Warhammer"/"Save" prefix is dropped and the rest split into words. */
export function statName(key) {
    const prefix = NAME_PREFIXES.find(candidate => key.startsWith(candidate));
    return asDisplayable(prefix ? key.slice(prefix.length) : key);
}

/** Whether the unit has a stats part. */
export function hasStats(game, unit) {
    return game.part(unit, PartType.Stats) !== undefined;
}

/**
 * The unit's stats in display groups; empty groups are left out.
 * @returns {StatGroup[]}
 */
export function statGroups(game, unit) {
    const doc = game.partyDoc;
    const groups = new Map(GROUP_ORDER.map(name => [name, []]));
    for (const entry of doc.items(converter(game, unit))) {
        if (!entry || typeof entry.Key !== 'string') continue;
        const key = entry.Key;
        groups.get(groupOf(key)).push({
            key,
            name: statName(key),
            get value() {
                return num(doc.get(entry, 'Value')?.m_BaseValue);
            },
            set value(value) {
                if (!Number.isSafeInteger(value)) throw new RangeError(`${statName(key)} must be a whole number.`);
                const target = doc.get(entry, 'Value');
                if (!target) throw new Error(`${statName(key)} has no value to edit.`);
                target.m_BaseValue = value;
            },
        });
    }
    return GROUP_ORDER.map(name => ({ name, stats: groups.get(name) })).filter(group => group.stats.length > 0);
}

/** Finds one stat by its key, e.g. "HitPoints". @returns {Stat | undefined} */
export function stat(game, unit, key) {
    for (const group of statGroups(game, unit)) {
        const found = group.stats.find(candidate => candidate.key === key);
        if (found) return found;
    }
    return undefined;
}

/** Whether the unit has a psy rating stat. */
export function hasPsyRating(game, unit) {
    return game.partyDoc.items(converter(game, unit)).some(entry => entry?.Key === PSY_RATING);
}

/**
 * Adds the psy rating stat (base value 0) when the unit has none.
 * @returns {boolean} whether it was added
 */
export function addPsyRating(game, unit) {
    const entries = converter(game, unit);
    if (!entries || hasPsyRating(game, unit)) return false;
    entries.push({ Key: PSY_RATING, Value: game.partyDoc.create() });
    return true;
}

/**
 * Removes the psy rating stat.
 * @returns {boolean} whether it was removed
 */
export function removePsyRating(game, unit) {
    const entries = converter(game, unit);
    if (!entries) return false;
    const index = entries.findIndex(item => game.partyDoc.deref(item)?.Key === PSY_RATING);
    if (index < 0) return false;
    entries.splice(index, 1);
    return true;
}
