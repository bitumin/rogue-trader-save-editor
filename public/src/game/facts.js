// Facts of a unit: features ("feats"), abilities and buffs.
//
// All three live side by side in the unit's `Facts.m_Facts` array and are told
// apart by `$type`. A fact is identified by its raw JSON object: the lists
// returned here carry it as `fact`, and every function that changes or removes a
// fact takes that object. Lists are built fresh on every call, so they never go
// stale; entries read and write the save directly through getters and setters.
//
// Facts record where they came from in `m_Sources`. Removing a feature also
// removes the facts that feature granted (see `removeFeat`).

import { JsonNumber, num, parse, stringify } from '../core/lossless-json.js';
import { formatTimeSpan, parseTimeSpan } from '../core/timespan.js';
import { FactType, newGuid } from './game.js';
import { FALLBACK_FACT_GRANTS, actualLevel } from './rt-tables.js';

/** Blueprint classes a feature can be added from, as in the desktop editor. */
export const FEAT_BLUEPRINT_TYPES = Object.freeze([
    'BlueprintFeature',
    'BlueprintCareerPath',
    'BlueprintAttributeAdvancement',
    'BlueprintShipPostExpertise',
]);

/** Line that makes `importFeats` add features the unit already has. */
export const ALLOW_DUPLICATES = '$allow-dups';
/** Line that makes `importFeats` skip features the unit already has (the default). */
export const DENY_DUPLICATES = '$deny-dups';

const ADD_FACTS_COMPONENT = '$AddFacts$';
/** When a fact created by the editor claims to have been attached: noon of the first day. */
const ATTACH_TIME_GAME_START = '12:00:00';

/**
 * @typedef {object} FeatEntry
 * @property {object} fact the raw fact; pass it to the functions of this module
 * @property {string} id blueprint id
 * @property {string} uniqueId unique id of this fact
 * @property {string} displayName readable name, or the blueprint id when the blueprint is unknown
 * @property {string} originalName internal blueprint name, '' when unknown
 * @property {string | undefined} type blueprint class name, undefined when unknown
 * @property {string} tooltip "internal name, id, type", '' when the blueprint is unknown
 * @property {boolean} isRanked whether the rank can be edited
 * @property {number} rank current rank; assigning writes it to the save
 * @property {number} level character level of the last level-up that granted or advanced the feature, 0 when unknown
 * @property {boolean} hasSources whether the save records where the feature came from
 */

/**
 * @typedef {object} BlueprintChoice
 * @property {string} id
 * @property {string} displayName
 * @property {string} originalName
 * @property {string} type
 * @property {string} tooltip
 */

/**
 * @typedef {object} AbilityEntry
 * @property {object} fact
 * @property {string} id blueprint id
 * @property {string} displayName
 * @property {string} originalName
 * @property {boolean} isActive assigning writes it to the save
 */

/**
 * @typedef {object} BuffEntry
 * @property {object} fact
 * @property {string} id blueprint id
 * @property {string} displayName
 * @property {string} originalName
 * @property {boolean} isActive assigning writes it to the save
 * @property {number} rank
 * @property {string | null} duration remaining time as a .NET TimeSpan string, null when the buff stores none
 *   (Rogue Trader counts buffs in combat rounds, so this is null for the buffs the game writes);
 *   assigning a TimeSpan string writes it when the buff stores one
 * @property {number | null} durationInRounds rounds the buff lasts, null when it has no round limit;
 *   assigning a whole number writes it when the buff has a round limit
 * @property {string | null} endCondition when the buff ends, e.g. "CombatEnd"; null when not stored
 */

/**
 * @typedef {object} ImportResult
 * @property {object[]} added the raw facts that were added
 * @property {string[]} skipped lines that were valid but left out because the unit already has the feature
 * @property {string[]} failed lines that are not feature codes
 * @property {string | null} error message for the user when lines failed, otherwise null
 * @property {string} remaining the failed lines, one per line, to leave in the input box
 */

const byDisplayName = (a, b) => a.displayName.localeCompare(b.displayName);

function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof JsonNumber);
}

function hasValue(text) {
    return typeof text === 'string' && text !== '';
}

function describe(game, blueprintId) {
    const blueprint = game.blueprints.get(blueprintId);
    return {
        displayName: game.blueprints.name(blueprintId),
        originalName: blueprint?.name ?? '',
        type: blueprint?.type,
        tooltip: blueprint ? `${blueprint.name}, ${blueprint.id}, ${blueprint.type}` : '',
    };
}

function setActive(fact, value) {
    fact.IsActive = Boolean(value);
}

// ------------------------------------------------------------------ low level

/** Whether the unit stores facts at all. */
export function hasFacts(game, unit) {
    return isObject(game.partyDoc.get(unit, 'Facts'));
}

function writableFacts(game, unit) {
    if (!hasFacts(game, unit)) throw new Error('This unit has no facts.');
    return game.factsArray(unit);
}

/** Whether the raw fact is (still) one of the unit's facts. */
export function ownsFact(game, unit, fact) {
    return game.factsArray(unit).some(item => game.partyDoc.deref(item) === fact);
}

/**
 * Takes a fact out of the unit's facts without any cascade.
 * @returns {boolean} whether it was found
 */
export function detachFact(game, unit, fact) {
    const array = game.factsArray(unit);
    const index = array.findIndex(item => game.partyDoc.deref(item) === fact);
    if (index < 0) return false;
    array.splice(index, 1);
    return true;
}

/**
 * The `m_Sources` entries of a fact with references followed; `undefined`
 * when the fact has no source list.
 * @returns {object[] | undefined}
 */
export function factSources(game, fact) {
    return Array.isArray(fact?.m_Sources) ? game.partyDoc.items(fact.m_Sources) : undefined;
}

/** Whether the save records at least one source for the fact. */
export function hasSources(fact) {
    return Array.isArray(fact?.m_Sources) && fact.m_Sources.length > 0;
}

/** Whether the feature keeps ranks (its context has a rank table). */
export function isRankedFeat(game, fact) {
    const ranks = game.partyDoc.get(fact, 'm_Context')?.m_Ranks;
    return Array.isArray(ranks) && ranks.length > 0;
}

/** Rank of a feature: the stored rank, or 1 for a ranked feature that stores none. */
export function featRank(game, fact) {
    const rank = num(fact.Rank);
    if (rank > 0) return rank;
    return isRankedFeat(game, fact) ? 1 : 0;
}

/** The unit's raw feature facts in save order, optionally only those of one blueprint. @returns {object[]} */
export function featFacts(game, unit, blueprintId) {
    const feats = game.facts(unit, FactType.Feature);
    return blueprintId === undefined ? feats : feats.filter(fact => fact.Blueprint === blueprintId);
}

/** Whether the unit has a feature of the given blueprint. */
export function hasFeat(game, unit, blueprintId) {
    return featFacts(game, unit, blueprintId).length > 0;
}

/**
 * The properties of a new feature fact, in the order the desktop editor writes them.
 * @param {string | null} blueprintId
 * @param {string} ownerUniqueId unique id of the unit that will own the feature
 */
export function featureTemplate(blueprintId, ownerUniqueId) {
    return {
        $type: FactType.Feature,
        m_Context: {
            m_OwnerRef: ownerUniqueId,
            m_CasterRef: ownerUniqueId,
            m_Ranks: [0, 0, 0, 0, 0, 0, 0],
            m_SharedValues: [0, 0, 0, 0, 0, 0, 0],
            AssociatedBlueprint: blueprintId,
        },
        m_Components: [],
        m_Sources: [],
        Rank: 1,
        Param: {},
        IgnorePrerequisites: true,
        DisabledBecauseOfPrerequisites: false,
        Blueprint: blueprintId,
        UniqueId: newGuid(),
        IsActive: true,
    };
}

// ---------------------------------------------------------------------- feats

function featLevel(game, fact) {
    const sources = factSources(game, fact) ?? [];
    for (let i = sources.length - 1; i >= 0; i--) {
        const source = sources[i];
        if (source && typeof source.m_Blueprint === 'string' && source.m_PathRank !== undefined && source.m_PathRank !== null) {
            return actualLevel(source.m_Blueprint, num(source.m_PathRank));
        }
    }
    return 0;
}

function featEntry(game, fact) {
    const id = fact.Blueprint;
    return {
        fact,
        id,
        uniqueId: fact.UniqueId,
        ...describe(game, id),
        isRanked: isRankedFeat(game, fact),
        get rank() {
            return featRank(game, fact);
        },
        set rank(value) {
            setFeatRank(game, fact, value);
        },
        level: featLevel(game, fact),
        hasSources: hasSources(fact),
    };
}

/**
 * The unit's features, sorted by display name.
 * @param {import('./game.js').Game} game
 * @param {object} unit
 * @param {{ search?: string }} [options] `search` keeps the features whose display name contains the text (case ignored)
 * @returns {FeatEntry[]}
 */
export function listFeats(game, unit, { search } = {}) {
    const term = typeof search === 'string' ? search.toLowerCase() : '';
    return featFacts(game, unit)
        .map(fact => featEntry(game, fact))
        .filter(entry => term === '' || entry.displayName.toLowerCase().includes(term))
        .sort(byDisplayName);
}

/** Whether features can be added to the unit (it stores facts). */
export function canAddFeats(game, unit) {
    return hasFacts(game, unit);
}

/**
 * Features that can be added from the blueprint index: every feature, career
 * path, attribute advancement and ship post expertise the unit does not have
 * yet, sorted by display name.
 * @returns {BlueprintChoice[]}
 */
export function availableFeats(game, unit) {
    const owned = new Set(featFacts(game, unit).map(fact => fact.Blueprint));
    return game.blueprints.ofType(...FEAT_BLUEPRINT_TYPES)
        .filter(blueprint => !owned.has(blueprint.id))
        .map(blueprint => ({
            id: blueprint.id,
            displayName: blueprint.displayName,
            originalName: blueprint.name,
            type: blueprint.type,
            tooltip: `${blueprint.name}, ${blueprint.id}, ${blueprint.type}`,
        }));
}

/**
 * Adds a rank 1 feature of the given blueprint to the unit.
 * @returns {object} the new raw fact
 */
export function addFeat(game, unit, blueprintId) {
    if (!hasValue(blueprintId)) throw new Error('A feature needs a blueprint id.');
    return createFeat(game, unit, blueprintId);
}

/**
 * `addFeat` without the check on the blueprint id, for the progression code
 * that has to carry on with whatever a save contains.
 * @returns {object} the new raw fact
 */
export function createFeat(game, unit, blueprintId) {
    const facts = writableFacts(game, unit);
    const fact = game.partyDoc.create(featureTemplate(blueprintId ?? null, unit.UniqueId));
    facts.push(fact);
    return fact;
}

/**
 * Removes a feature and, with it, every fact (feature, ability, buff, …) whose
 * only recorded source is that feature; removed features cascade in turn.
 * @returns {boolean} whether the feature was one of the unit's facts
 */
export function removeFeat(game, unit, fact) {
    if (!detachFact(game, unit, fact)) return false;
    removeGrants(game, unit, fact);
    return true;
}

function removeGrants(game, unit, fact) {
    const id = fact.UniqueId;
    if (!hasValue(id)) return;

    // Older editor builds reused the unit id for every feature they created (and
    // duplicated features share an id): the fact id then says nothing, so only
    // the facts this blueprint is known to grant are taken away.
    const ambiguous = id === unit.UniqueId || game.facts(unit).some(other => other?.UniqueId === id);
    const knownGrants = FALLBACK_FACT_GRANTS[fact.Blueprint] ?? [];
    removeSourcedFacts(game, unit, (child, source) => {
        const reference = source.m_FactRef;
        if (!isObject(reference) || reference.EntityId !== unit.UniqueId || reference.FactId !== id) return false;
        if (!ambiguous) return true;
        const component = source.m_ComponentId;
        return knownGrants.includes(child.Blueprint) && typeof component === 'string' && component.startsWith(ADD_FACTS_COMPONENT);
    });
}

/**
 * Drops the sources matching `isGrant` from every fact of the unit (soul marks
 * excepted) and removes the facts that are left without any source.
 * @param {(fact: object, source: object) => boolean} isGrant
 */
function removeSourcedFacts(game, unit, isGrant) {
    const doc = game.partyDoc;
    for (const fact of game.facts(unit)) {
        if (!fact || fact.$type === FactType.SoulMark || !ownsFact(game, unit, fact)) continue;
        const sources = fact.m_Sources;
        if (!Array.isArray(sources)) continue;
        let removed = false;
        for (let i = sources.length - 1; i >= 0; i--) {
            const source = doc.deref(sources[i]);
            if (isObject(source) && isGrant(fact, source)) {
                sources.splice(i, 1);
                removed = true;
            }
        }
        if (!removed || sources.length > 0) continue;
        if (fact.$type === FactType.Feature) removeFeat(game, unit, fact);
        else detachFact(game, unit, fact);
    }
}

/**
 * Removes what an item applied to the unit while equipped: the facts whose
 * only source is the item with the given unique id.
 */
export function removeItemGrants(game, unit, itemUniqueId) {
    removeSourcedFacts(game, unit, (_, source) => source.m_EntityRef === itemUniqueId);
}

/** Writes the rank of a feature. Ranks are whole numbers of at least 1. */
export function setFeatRank(game, fact, rank) {
    if (!Number.isSafeInteger(rank) || rank < 1) throw new RangeError('A rank is a whole number of at least 1.');
    fact.Rank = rank;
}

/** Raises the rank of a feature by one. @returns {number} the new rank */
export function rankUpFeat(game, fact) {
    const rank = featRank(game, fact) + 1;
    fact.Rank = rank;
    return rank;
}

/** Lowers the rank of a feature by one, never below 1. @returns {number} the new rank */
export function rankDownFeat(game, fact) {
    const rank = featRank(game, fact);
    if (rank <= 1) return rank;
    fact.Rank = rank - 1;
    return rank - 1;
}

// --------------------------------------------------------------- feature codes

function toBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
}

function fromBase64(code) {
    const binary = atob(code);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
}

/** Deep copy without the `$id` / `$ref` bookkeeping, as codes carry no references. */
function withoutReferences(node) {
    if (node === null || typeof node !== 'object' || node instanceof JsonNumber) return node;
    if (Array.isArray(node)) return node.map(withoutReferences);
    const copy = {};
    for (const key of Object.keys(node)) {
        if (key === '$id' || key === '$ref') continue;
        copy[key] = withoutReferences(node[key]);
    }
    return copy;
}

/**
 * The feature as a code that can be imported into another character, here or
 * in the desktop editor: base64 of the fact's JSON without references and
 * without what belongs to this unit (owner, unique id, activity flags).
 * @returns {string}
 */
export function exportFeat(game, fact) {
    const data = withoutReferences(fact);
    if (isObject(data.m_Context)) {
        delete data.m_Context.m_OwnerRef;
        delete data.m_Context.m_CasterRef;
        delete data.m_Context.m_ParentContext;
        delete data.m_Context.Direction;
    }
    delete data.UniqueId;
    delete data.IgnorePrerequisites;
    delete data.DisabledBecauseOfPrerequisites;
    delete data.IsTemporary;
    delete data.IsActive;
    return toBase64(stringify(data));
}

/**
 * Codes of several features as text: a `# name` comment line followed by the
 * code, entries separated by an empty line. `importFeats` reads it back.
 * @param {import('./game.js').Game} game
 * @param {object} unit
 * @param {FeatEntry[]} [feats] the features to export; all of the unit's by default
 * @returns {string}
 */
export function exportAllFeats(game, unit, feats = listFeats(game, unit)) {
    return feats.map(entry => `# ${entry.displayName}\n${exportFeat(game, entry.fact)}\n`).join('\n');
}

/**
 * Reads a feature code.
 * @returns {{ data: object, blueprint: string }}
 * @throws {Error} when the text is not a feature code
 */
export function parseFeatCode(code) {
    const text = String(code).trim().replace(/^"+|"+$/g, '');
    let data;
    try {
        data = parse(fromBase64(text));
    } catch {
        throw new Error('The text is not a feature code.');
    }
    if (!isObject(data)) throw new Error('The text is not a feature code.');
    if (typeof data.Blueprint !== 'string' || data.Blueprint.trim() === '') {
        throw new Error('The feat code must include a blueprint ID.');
    }
    if (data.$type !== undefined && data.$type !== null && data.$type !== FactType.Feature) {
        throw new Error('The code does not describe a Rogue Trader feature.');
    }
    return { data: withoutReferences(data), blueprint: data.Blueprint };
}

/** Whether importing the code would duplicate a feature the unit already has. */
function isDuplicate(game, unit, data, blueprint) {
    if (!hasFeat(game, unit, blueprint)) return false;
    const param = data.Param;
    if (!isObject(param)) return true;
    // A parametrised feature (weapon category, spell school) is a different
    // feature per parameter; Rogue Trader features carry no such category.
    for (const key of ['WeaponCategory', 'SpellSchool']) {
        if (Object.hasOwn(param, key)) return param[key] === null;
    }
    return true;
}

/** Overlays imported data on a prepared fact: values replace, arrays are replaced whole, objects merge. */
function overlay(source, target) {
    for (const key of Object.keys(source)) {
        const value = source[key];
        if (!Object.hasOwn(target, key)) {
            target[key] = value;
        } else if (isObject(value)) {
            if (isObject(target[key])) overlay(value, target[key]);
        } else if (Array.isArray(value)) {
            if (Array.isArray(target[key])) target[key] = value;
        } else {
            target[key] = value;
        }
    }
}

/**
 * Adds the feature described by a code to the unit. The new fact belongs to
 * this unit: owner, unique id and activity are set fresh.
 * @returns {object} the new raw fact
 * @throws {Error} when the text is not a feature code
 */
export function addFeatByCode(game, unit, code) {
    const { data, blueprint } = parseFeatCode(code);
    const facts = writableFacts(game, unit);
    const properties = featureTemplate(blueprint, unit.UniqueId);
    overlay(data, properties);
    const fact = game.partyDoc.create(properties);
    facts.push(fact);
    return fact;
}

/**
 * Imports feature codes, one per line. Lines starting with `#` are comments;
 * `$allow-dups` lets the following codes add features the unit already has,
 * `$deny-dups` switches that off again (the default); other lines starting with
 * `$` are ignored.
 * @param {import('./game.js').Game} game
 * @param {object} unit
 * @param {string} text
 * @returns {ImportResult}
 */
export function importFeats(game, unit, text) {
    const lines = String(text ?? '').split(/[\r\n]+/).map(line => line.trim()).filter(line => line !== '');
    const added = [];
    const skipped = [];
    const failed = [];
    let allowDuplicates = false;
    for (const line of lines) {
        if (line.startsWith('#')) continue;
        const directive = line.toLowerCase();
        if (directive === ALLOW_DUPLICATES) {
            allowDuplicates = true;
            continue;
        }
        if (directive === DENY_DUPLICATES) {
            allowDuplicates = false;
            continue;
        }
        if (line.startsWith('$')) continue;
        try {
            const { data, blueprint } = parseFeatCode(line);
            if (allowDuplicates || !isDuplicate(game, unit, data, blueprint)) {
                added.push(addFeatByCode(game, unit, line));
            } else {
                skipped.push(line);
            }
        } catch {
            failed.push(line);
        }
    }
    let error = null;
    if (failed.length === 1) error = 'One line could not be imported. Paste a feat code exported by the editor.';
    else if (failed.length > 1) error = `${failed.length} lines could not be imported. Paste feat codes exported by the editor.`;
    return { added, skipped, failed, error, remaining: failed.join('\n') };
}

// ------------------------------------------------------------------ abilities

/**
 * The unit's abilities, sorted by display name. Abilities cannot be added by
 * hand: the game adds them for the features that grant them.
 * @returns {AbilityEntry[]}
 */
export function listAbilities(game, unit) {
    return game.facts(unit, FactType.Ability).map(fact => ({
        fact,
        id: fact.Blueprint,
        displayName: game.blueprints.name(fact.Blueprint),
        originalName: game.blueprints.originalName(fact.Blueprint),
        get isActive() {
            return fact.IsActive === true;
        },
        set isActive(value) {
            setActive(fact, value);
        },
    })).sort(byDisplayName);
}

/** Removes an ability. @returns {boolean} whether it was one of the unit's facts */
export function removeAbility(game, unit, fact) {
    return detachFact(game, unit, fact);
}

/**
 * Adds an ability fact. Not offered to the user (see `listAbilities`); the
 * character creation selections use it for the one ability the game does not
 * derive from a feature.
 * @returns {object} the new raw fact
 */
export function addAbility(game, unit, blueprintId) {
    const facts = writableFacts(game, unit);
    const fact = game.partyDoc.create({
        $type: FactType.Ability,
        AttachTime: ATTACH_TIME_GAME_START,
        UniqueId: crypto.randomUUID(),
        IsActive: true,
        Components: {},
        Blueprint: blueprintId,
    });
    facts.push(fact);
    return fact;
}

// ---------------------------------------------------------------------- buffs

function isTimeSpan(text) {
    return typeof text === 'string' && /^-?(?:\d+\.)?\d{1,2}:\d{2}:\d{2}(?:\.\d{1,7})?$/.test(text.trim());
}

/**
 * The unit's buffs, sorted by display name. Buffs cannot be added by hand.
 * @returns {BuffEntry[]}
 */
export function listBuffs(game, unit) {
    return game.facts(unit, FactType.Buff).map(fact => ({
        fact,
        id: fact.Blueprint,
        displayName: game.blueprints.name(fact.Blueprint),
        originalName: game.blueprints.originalName(fact.Blueprint),
        get isActive() {
            return fact.IsActive === true;
        },
        set isActive(value) {
            setActive(fact, value);
        },
        get rank() {
            return num(fact.Rank);
        },
        get duration() {
            return isTimeSpan(fact.m_EndTime) ? fact.m_EndTime : null;
        },
        set duration(value) {
            if (!isTimeSpan(value)) throw new RangeError('A duration is written as [d.]hh:mm:ss.');
            if (isTimeSpan(fact.m_EndTime)) fact.m_EndTime = formatTimeSpan(parseTimeSpan(value));
        },
        get durationInRounds() {
            return fact.m_DurationInRounds === undefined || fact.m_DurationInRounds === null ? null : num(fact.m_DurationInRounds);
        },
        set durationInRounds(value) {
            if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('A duration in rounds is a whole number of at least 0.');
            if (fact.m_DurationInRounds !== undefined && fact.m_DurationInRounds !== null) fact.m_DurationInRounds = value;
        },
        get endCondition() {
            return typeof fact.EndCondition === 'string' ? fact.EndCondition : null;
        },
    })).sort(byDisplayName);
}

/** Removes a buff. @returns {boolean} whether it was one of the unit's facts */
export function removeBuff(game, unit, fact) {
    return detachFact(game, unit, fact);
}
