// Character progression: experience, level, respec info and the selections a
// character made at creation and at every level-up.
//
// The save keeps the selections in the progression part (`m_Selections`, one
// `{ Path, Level, Selection, Feature, Rank }` per choice) and the result of each
// choice as a feature fact whose `m_Sources` name the path, rank and selection
// that granted it. Every edit here keeps the two in step:
//
//  - the level can only be lowered, one level at a time, taking back the
//    selections of that level, the features they granted and the automatic
//    features of the career path rank that is lost;
//  - changing a creation selection takes back what the old option granted
//    (rolling the level back to before the first level-up choice that depended
//    on it) and grants what the new one does;
//  - changing the starting archetype returns the character to level 1.
//
// A selection is identified by its raw JSON object (`selection` in the entries
// of `listSelections`). Lists are built fresh on every call; build them again
// after an edit, as selections come and go.

import { num } from '../core/lossless-json.js';
import { FactType, PartType, UnitType } from './game.js';
import {
    addAbility, createFeat, detachFact, factSources, featFacts, featRank, hasFeat, hasSources, ownsFact,
    removeFeat, removeItemGrants,
} from './facts.js';
import { createItem, hasInventory, removeItem } from './inventory.js';
import { addPsyRating, removePsyRating } from './stats.js';
import { removePetOf } from './units.js';
import {
    ALL_ATTRIBUTES, ARBITRATOR_DEATH_SENTENCE_ABILITY, ARCHETYPE_TIER1, ARCHETYPE_TIERS, FORGE_WORLD, ORIGIN_PATHS,
    SELECTIONS, actualLevel, canonicalForgeWorldChoice, findArchetype, findSelection,
} from './rt-tables.js';

const INT32_MAX = 2147483647;

/**
 * @typedef {object} SelectionEntry
 * @property {object} selection the raw selection; pass it to `setSelectionFeature`
 * @property {string} name name of the choice, e.g. "Homeworld"
 * @property {string} title "path > selection", as shown in the list of all choices
 * @property {string} feature blueprint id of the chosen option; assigning it changes the selection with all cascades
 * @property {string} featureName readable name of the chosen feature
 * @property {number} level character level at which the choice was made (0 for character creation)
 * @property {boolean} isCreation whether this is a character creation choice
 * @property {{ id: string, name: string }[]} options what can be chosen, sorted by name; empty for level-up choices
 * @property {boolean} isReadOnly true when the current feature is not one of the known options: leave it alone
 */

/**
 * @typedef {object} RespecInfo
 * @property {number} count respecs done so far; assignable (whole number of at least 0)
 * @property {boolean} extra whether an extra respec is available; assignable
 */

function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasValue(text) {
    return typeof text === 'string' && text !== '';
}

// --------------------------------------------------------------- basic values

/** The unit's progression part, or undefined. */
export function progressionPart(game, unit) {
    return game.part(unit, PartType.Progression);
}

/** Whether the unit has progression data at all. */
export function hasProgression(game, unit) {
    return progressionPart(game, unit) !== undefined;
}

function requirePart(game, unit) {
    const part = progressionPart(game, unit);
    if (!part) throw new Error('This unit has no progression.');
    return part;
}

/** Experience points of the unit (0 without progression). */
export function getExperience(game, unit) {
    return num(progressionPart(game, unit)?.Experience);
}

/** Writes the experience points. Levels are not affected: the game offers the level-ups it finds missing. */
export function setExperience(game, unit, value) {
    if (!Number.isSafeInteger(value) || value < 0 || value > INT32_MAX) {
        throw new RangeError('Experience is a whole number of at least 0.');
    }
    requirePart(game, unit).Experience = value;
}

/** Character level of the unit (0 without progression). */
export function getLevel(game, unit) {
    return num(progressionPart(game, unit)?.CharacterLevel);
}

/**
 * Lowers the level to `value`, one level at a time (see `downgradeLevel`).
 * Raising the level is not possible: it would leave the level-up selections
 * of the new levels missing. Values outside 1..current level are ignored.
 * @returns {number} the level afterwards
 */
export function setLevel(game, unit, value) {
    const part = progressionPart(game, unit);
    if (!part) return 0;
    const level = num(part.CharacterLevel);
    if (!Number.isSafeInteger(value) || value <= 0 || value > level) return level;
    for (let step = level - value; step > 0; step--) downgradeOneLevel(game, unit, part);
    return num(part.CharacterLevel);
}

/**
 * Takes the character's last level back: removes the selections made at that
 * level with the features they granted (or one rank of them), the automatic
 * features of the career path rank that is lost and, when a career path loses
 * its first rank, the path itself. Experience is kept, so the game offers the
 * level-up again.
 * @returns {boolean} whether a level was removed (false at level 1 or without progression)
 */
export function downgradeLevel(game, unit) {
    const part = progressionPart(game, unit);
    if (!part || num(part.CharacterLevel) <= 1) return false;
    downgradeOneLevel(game, unit, part);
    return true;
}

/**
 * Respec bookkeeping of the unit, or null when the save has none.
 * @returns {RespecInfo | null}
 */
export function respecInfo(game, unit) {
    const info = game.partyDoc.get(progressionPart(game, unit), 'RespecInfo');
    if (!isObject(info)) return null;
    return {
        get count() {
            return num(info.m_RespecCount);
        },
        set count(value) {
            if (!Number.isSafeInteger(value) || value < 0 || value > INT32_MAX) {
                throw new RangeError('The respec count is a whole number of at least 0.');
            }
            info.m_RespecCount = value;
        },
        get extra() {
            return info.m_HasExtraRespec === true;
        },
        set extra(value) {
            info.m_HasExtraRespec = Boolean(value);
        },
    };
}

// ----------------------------------------------------------------- selections

function selectionsArray(game, unit, create = false) {
    const part = progressionPart(game, unit);
    if (!part) return undefined;
    if (!Array.isArray(part.m_Selections)) {
        if (!create) return undefined;
        part.m_Selections = [];
    }
    return part.m_Selections;
}

/** The raw selections of the unit in save order. @returns {object[]} */
function rawSelections(game, unit) {
    return game.partyDoc.items(selectionsArray(game, unit)).filter(isObject);
}

function detachSelection(game, unit, selection) {
    const array = selectionsArray(game, unit);
    const index = array ? array.findIndex(item => game.partyDoc.deref(item) === selection) : -1;
    if (index >= 0) array.splice(index, 1);
}

/** The chosen feature; a Forge World choice stored the way older editor builds wrote it is mapped back to its option. */
function chosenFeature(selection) {
    return selection.Selection === FORGE_WORLD.selection ? canonicalForgeWorldChoice(selection.Feature) : selection.Feature;
}

function selectionLevel(selection) {
    return actualLevel(selection.Path, num(selection.Level));
}

function isCreationSelection(selection) {
    return num(selection.Level) === 0;
}

function nameWithout(name, suffix) {
    const tail = ` ${suffix}`;
    return name.toLowerCase().endsWith(tail.toLowerCase()) ? name.slice(0, name.length - tail.length) : name;
}

function selectionEntry(game, unit, selection) {
    const blueprints = game.blueprints;
    const definition = findSelection(selection.Selection);
    let name = nameWithout(blueprints.name(selection.Selection), 'Selection');
    let options = [];
    if (definition) {
        options = definition.options.map(option => ({ id: option.id, name: option.name }));
        name = definition.name;
    } else if (selection.Selection === ARCHETYPE_TIER1.selectionId) {
        options = ARCHETYPE_TIER1.selectionOptions.map(option => ({ id: option.id, name: option.name }));
    }
    const current = chosenFeature(selection);
    let isReadOnly = false;
    if (hasValue(current) && !options.some(option => option.id === current)) {
        const blueprint = blueprints.get(current);
        options.unshift({ id: current, name: blueprint ? nameWithout(blueprint.displayName, name) : `${current} (Unknown)` });
        isReadOnly = true;
    }
    options.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'accent' }));
    return {
        selection,
        name,
        title: `${blueprints.name(selection.Path)} > ${blueprints.name(selection.Selection)}`,
        get feature() {
            return chosenFeature(selection);
        },
        set feature(value) {
            setSelectionFeature(game, unit, selection, value);
        },
        get featureName() {
            return blueprints.name(selection.Feature);
        },
        level: selectionLevel(selection),
        isCreation: isCreationSelection(selection),
        options,
        isReadOnly,
    };
}

/**
 * Every selection of the unit in save order: the "all choices" list.
 * @returns {SelectionEntry[]}
 */
export function listSelections(game, unit) {
    return rawSelections(game, unit).map(selection => selectionEntry(game, unit, selection));
}

/**
 * The character creation selections (homeworld, occupation, archetype,
 * attributes, …): the cards with an option list.
 * @returns {SelectionEntry[]}
 */
export function creationSelections(game, unit) {
    return listSelections(game, unit).filter(entry => entry.isCreation);
}

/**
 * Rows of the "all choices" list.
 * @returns {{ name: string, feature: string, level: number }[]}
 */
export function allChoices(game, unit) {
    return listSelections(game, unit).map(entry => ({ name: entry.title, feature: entry.featureName, level: entry.level }));
}

/**
 * Changes what was chosen in a selection.
 *
 * For the starting archetype this returns the character to level 1 (keeping
 * the experience), removes everything the old archetype granted and grants the
 * new career path with its rank 1 features. For the other creation selections
 * it takes back what the old option granted, including nested selections (the
 * psyker discipline, the Forge World augment with its equipped item, …), rolls
 * the level back to before the first level-up choice that depended on the old
 * option, and grants what the new option does. Values that are not an option
 * of the selection are ignored, as are selections without known options.
 */
export function setSelectionFeature(game, unit, selection, featureId) {
    if (selection.Selection === ARCHETYPE_TIER1.selectionId) {
        changeStartingArchetype(game, unit, selection, featureId);
        return;
    }
    const option = findSelection(selection.Selection)?.options.find(candidate => candidate.id === featureId);
    if (option) selectOption(game, unit, selection, option);
}

function changeStartingArchetype(game, unit, selection, featureId) {
    if (selection.Feature === featureId) return;
    const type = findArchetype(ARCHETYPE_TIER1, featureId);
    if (!type) return;

    setLevel(game, unit, 1);
    const old = new Set(ARCHETYPE_TIER1.types.flatMap(candidate => [
        ...candidate.keystoneAbilityIds,
        ...candidate.automaticFeats.map(feat => feat.id),
        candidate.careerPathId,
        candidate.selectionId,
    ]));
    for (const feat of featFacts(game, unit).filter(fact => old.has(fact.Blueprint))) removeFeat(game, unit, feat);

    selection.Feature = type.selectionId;
    addSelectionRank(game, unit, selection);
    createFeat(game, unit, type.careerPathId);
    for (const id of type.keystoneAbilityIds) addPathRank(game, unit, id, type.careerPathId, type.careerPathId, 1);
    for (const grant of type.automaticFeats) {
        if (grant.level === 1 && !hasFeat(game, unit, grant.id)) createFeat(game, unit, grant.id);
    }
}

function selectOption(game, unit, selection, option) {
    if (selection.Feature === option.id) {
        // Re-selecting the stored augment repairs a save whose item is missing.
        if (selection.Selection === FORGE_WORLD.selection) applyOption(game, unit, option);
        return;
    }

    const previous = findSelection(selection.Selection)?.options.find(candidate => candidate.id === chosenFeature(selection));
    if (previous) removeOption(game, unit, selection, previous, option);

    selection.Feature = option.id;
    addSelectionRank(game, unit, selection);
    for (const id of option.feats) {
        if (!hasFeat(game, unit, id)) createFeat(game, unit, id);
    }

    const child = hasValue(option.subSelectionId) ? findSelection(option.subSelectionId) : undefined;
    if (child && !rawSelections(game, unit).some(candidate => candidate.Selection === option.subSelectionId)) {
        const array = selectionsArray(game, unit, true);
        const index = array.findIndex(item => game.partyDoc.deref(item) === selection);
        const nested = { Path: selection.Path ?? null, Level: 0, Selection: option.subSelectionId, Feature: '', Rank: 1 };
        array.splice(index + 1, 0, nested);
        selectOption(game, unit, nested, child.options[0]);
    }
    applyOption(game, unit, option);
}

/** Takes back what an option granted; `replacement` is the option chosen instead, if any. */
function removeOption(game, unit, selection, option, replacement = null) {
    rollbackDependentChoices(game, unit, option.id);

    if (hasValue(option.subSelectionId) && option.subSelectionId !== (replacement?.subSelectionId ?? null)) {
        const child = findSelection(option.subSelectionId);
        if (child) {
            for (const nested of rawSelections(game, unit).filter(candidate => candidate.Selection === option.subSelectionId)) {
                const nestedOption = child.options.find(candidate => candidate.id === chosenFeature(nested));
                if (nestedOption) removeOption(game, unit, nested, nestedOption);
                detachSelection(game, unit, nested);
            }
        }
    }
    if (option.id === FORGE_WORLD.homeworld) removeForgeWorldAugment(game, unit);
    revertOption(game, unit, option);
    removeSelectionRank(game, unit, selection, true);

    const kept = new Set(replacement?.feats ?? []);
    for (const id of new Set(option.feats)) {
        if (kept.has(id)) continue;
        if (rawSelections(game, unit).some(other => other !== selection && chosenFeature(other) === id)) continue;
        for (const feat of featFacts(game, unit, id)) {
            if (!hasSources(feat)) removeFeat(game, unit, feat);
        }
    }
}

function applyOption(game, unit, option) {
    if (option.effect === 'psyRating') {
        addPsyRating(game, unit);
    } else if (option.effect === 'deathSentence') {
        addAbility(game, unit, ARBITRATOR_DEATH_SENTENCE_ABILITY);
    } else if (option.effect === 'forgeWorldAugment') {
        equipForgeWorldAugment(game, unit, option.item, option.effectFeature);
    }
}

function revertOption(game, unit, option) {
    if (option.effect === 'psyRating') {
        removePsyRating(game, unit);
    } else if (option.effect === 'deathSentence') {
        const ability = game.facts(unit, FactType.Ability).find(fact => fact.Blueprint === ARBITRATOR_DEATH_SENTENCE_ABILITY);
        if (ability) detachFact(game, unit, ability);
    }
}

// ------------------------------------------------------ ranks and their sources

function isPathSource(source, path, level, selection) {
    if (!isObject(source)) return false;
    if (source.m_Blueprint !== path) return false;
    if (source.m_PathRank === undefined || source.m_PathRank === null || num(source.m_PathRank) !== level) return false;
    return selection === null || source.m_PathFeatureSource === selection || !hasValue(source.m_PathFeatureSource);
}

/** Grants the feature of a selection (or one more rank of it) and stores the rank in the selection. */
function addSelectionRank(game, unit, selection) {
    const parent = rawSelections(game, unit).find(candidate => {
        const feature = chosenFeature(candidate);
        return findSelection(candidate.Selection)?.options
            .some(option => option.id === feature && option.subSelectionId === selection.Selection) === true;
    });
    const source = (parent && chosenFeature(parent)) ?? selection.Path;
    selection.Rank = addPathRank(game, unit, selection.Feature, selection.Path, source, num(selection.Level));
}

/**
 * Grants a feature through a path: adds it at rank 1 or raises its rank, and
 * records the path, the granting selection and the path rank as its source.
 * @returns {number} the feature's rank afterwards
 */
function addPathRank(game, unit, blueprint, path, source, level) {
    let feat = featFacts(game, unit, blueprint)[0];
    if (feat) feat.Rank = featRank(game, feat) + 1;
    else feat = createFeat(game, unit, blueprint);
    const rank = featRank(game, feat);
    if (!Array.isArray(feat.m_Sources)) feat.m_Sources = [];
    feat.m_Sources.push({
        m_Blueprint: path ?? null,
        m_PathFeatureSource: source ?? null,
        m_PathRank: level,
        m_FeatureRank: rank,
    });
    return rank;
}

function removeSelectionRank(game, unit, selection, removeDuplicates = false) {
    const retained = rawSelections(game, unit).filter(other => other !== selection && chosenFeature(other) === selection.Feature);
    const rank = num(selection.Rank);
    removeRanks(game, unit, selection.Feature, selection.Path, num(selection.Level), null, retained.length, removeDuplicates, rank);
    for (const other of retained) {
        if (num(other.Rank) > rank) other.Rank = num(other.Rank) - 1;
    }
}

/**
 * Level-up choices can depend on a creation option (a talent that needs the
 * psyker occupation, say). Before such an option is taken away the level is
 * rolled back to just before the first choice it unlocked.
 */
function rollbackDependentChoices(game, unit, feature) {
    const unlocked = featFacts(game, unit).filter(feat =>
        (factSources(game, feat) ?? []).some(source => isObject(source) && source.m_PathFeatureSource === feature));
    const levels = rawSelections(game, unit)
        .filter(selection => !isCreationSelection(selection) && unlocked.some(feat =>
            feat.Blueprint === chosenFeature(selection)
            && factSources(game, feat).some(source => isPathSource(source, selection.Path, num(selection.Level), feature))))
        .map(selectionLevel);
    const first = levels.length > 0 ? Math.min(...levels) : 0;
    if (first > 1) setLevel(game, unit, first - 1);
}

/** Takes back what a career path granted at one of its ranks: the known automatic features and whatever names the path as source. */
function removePathRank(game, unit, path, level, automatic) {
    const sourced = featFacts(game, unit)
        .filter(feat => (factSources(game, feat) ?? []).some(source => isPathSource(source, path, level, path)))
        .map(feat => feat.Blueprint);
    for (const id of new Set([...automatic.filter(hasValue), ...sourced])) {
        removeRanks(game, unit, id, path, level, path, 0, false);
    }
}

/**
 * Removes one rank of a feature that was granted at `level` of `path`.
 * @param {string | null} selection only sources of this granting selection count (null: any)
 * @param {number} retained how many other selections still choose the feature
 * @param {boolean} removeDuplicates also clear copies of the feature that record no source
 * @param {number | null} featureRank prefer the source that granted this rank
 */
function removeRanks(game, unit, id, path, level, selection, retained, removeDuplicates, featureRank = null) {
    const doc = game.partyDoc;
    const feats = featFacts(game, unit, id);
    let changed = false;
    for (const feat of feats) {
        const sources = feat.m_Sources;
        if (!Array.isArray(sources)) continue;
        const items = doc.items(sources);
        const matching = items.map((_, index) => index).filter(index => isPathSource(items[index], path, level, selection));
        if (matching.length === 0) continue;
        const exact = featureRank === null ? undefined : matching.findLast(index => num(items[index].m_FeatureRank) === featureRank);
        const index = exact ?? matching[matching.length - 1];
        const rank = num(items[index].m_FeatureRank);
        sources.splice(index, 1);
        changed = true;
        for (const higher of doc.items(sources)) {
            if (isObject(higher) && num(higher.m_FeatureRank) > rank) higher.m_FeatureRank = num(higher.m_FeatureRank) - 1;
        }
        const featureRankNow = featRank(game, feat);
        if (featureRankNow > 1) feat.Rank = featureRankNow - 1;
        else if (sources.length === 0 && retained === 0) removeFeat(game, unit, feat);
    }

    if (changed && !removeDuplicates) return;
    // Features without recorded sources: written by the game before it tracked
    // them, or by an editor.
    for (const feat of feats) {
        if (hasSources(feat) || !ownsFact(game, unit, feat)) continue;
        const rank = featRank(game, feat);
        if (rank <= 1 && retained === 0) removeFeat(game, unit, feat);
        else if (!changed && rank > retained) feat.Rank = rank - 1;
        if (!removeDuplicates || retained > 0) break;
    }
}

// ------------------------------------------------------------------ downgrade

function downgradeOneLevel(game, unit, part) {
    const level = num(part.CharacterLevel);
    const oldSelections = rawSelections(game, unit)
        .filter(selection => !isCreationSelection(selection) && selectionLevel(selection) >= level)
        .reverse();
    const careerPaths = [];
    for (const tier of ARCHETYPE_TIERS) {
        for (const path of tier.types) {
            for (const feat of featFacts(game, unit, path.careerPathId)) careerPaths.push({ tier, path, feat });
        }
    }

    for (const selection of oldSelections) {
        removeSelectionRank(game, unit, selection);
        detachSelection(game, unit, selection);
    }

    for (const { tier, path, feat } of careerPaths) {
        const pathRank = featRank(game, feat);
        if (pathRank <= 0 || tier.level + pathRank - 1 !== level) continue;
        // Without the game's blueprint files the features a path grants by itself
        // come from the built-in tables.
        const automatic = pathRank === 1
            ? [...path.keystoneAbilityIds]
            : [...tier.automaticFeats, ...path.automaticFeats].filter(grant => grant.level === pathRank).map(grant => grant.id);
        removePathRank(game, unit, path.careerPathId, pathRank, automatic);
        if (pathRank === 1) {
            removeFeat(game, unit, feat);
            for (const marker of featFacts(game, unit, path.selectionId)) removeFeat(game, unit, marker);
        } else {
            feat.Rank = pathRank - 1;
        }
        if (path.downgrade === 'overseer') downgradeOverseer(game, unit, tier, path, level - 1);
    }

    part.CharacterLevel = level - 1;
}

/** An overseer who loses the career path also loses the pet and the features that command it. */
function downgradeOverseer(game, unit, tier, path, downgradeToLevel) {
    if (tier.level !== downgradeToLevel + 1) return;
    removePetOf(game, unit);
    const automatic = new Set(path.automaticFeats.map(feat => feat.id));
    for (const feat of featFacts(game, unit).filter(fact => automatic.has(fact.Blueprint))) removeFeat(game, unit, feat);
}

// ---------------------------------------------------------- Forge World augment

function bodyPart(game, unit) {
    if (game.unitType(unit) === UnitType.Starship) return undefined;
    return game.part(unit, PartType.Body);
}

function augmentSlots(game, unit, create = false) {
    const body = bodyPart(game, unit);
    if (!body) return undefined;
    let augments = game.partyDoc.get(body, 'Augments');
    if (!isObject(augments)) {
        if (!create) return undefined;
        augments = game.partyDoc.create();
        body.Augments = augments;
    }
    if (!Array.isArray(augments.m_Slots)) {
        if (!create) return undefined;
        augments.m_Slots = [];
    }
    return augments.m_Slots;
}

function forgeWorldSlotIndex(game, slots) {
    return slots ? slots.findIndex(item => game.partyDoc.deref(item)?.Key === FORGE_WORLD.slot) : -1;
}

function removeInstalledAugment(game, unit, slot) {
    const id = slot.m_ItemRef;
    if (!hasValue(id)) return;
    removeItemGrants(game, unit, id);
    const item = game.inventoryItems.find(candidate => candidate?.UniqueId === id);
    if (item) removeItem(game, item);
    slot.m_ItemRef = null;
}

/** Unequips and deletes the Forge World augment item with the features it applied, and removes its body slot. */
function removeForgeWorldAugment(game, unit) {
    const slots = augmentSlots(game, unit);
    const index = forgeWorldSlotIndex(game, slots);
    if (index < 0) return;
    const slot = game.partyDoc.get(game.partyDoc.deref(slots[index]), 'Value');
    if (isObject(slot)) removeInstalledAugment(game, unit, slot);
    slots.splice(index, 1);
}

/**
 * Puts a new, non-removable augment item into the unit's Forge World slot
 * (replacing a different one) and adds the features an equipped augment
 * applies, sourced to the item.
 */
function equipForgeWorldAugment(game, unit, itemBlueprint, effectFeature) {
    const doc = game.partyDoc;
    if (!hasInventory(game) || !bodyPart(game, unit)) return;
    const slots = augmentSlots(game, unit, true);
    let entry = doc.deref(slots[forgeWorldSlotIndex(game, slots)]);
    if (!entry) {
        entry = { Key: FORGE_WORLD.slot, Value: doc.create({ m_Active: true }) };
        slots.push(entry);
    }
    let slot = doc.get(entry, 'Value');
    if (!isObject(slot)) {
        slot = doc.create({ m_Active: true });
        entry.Value = slot;
    }
    const current = hasValue(slot.m_ItemRef)
        ? game.inventoryItems.find(item => item?.UniqueId === slot.m_ItemRef && num(item.m_InventorySlotIndex) < 0)
        : undefined;
    if (current && current.Blueprint === itemBlueprint) return;
    removeInstalledAugment(game, unit, slot);

    const item = createItem(game, itemBlueprint, 'BlueprintItemAugment');
    item.m_InventorySlotIndex = -1;
    item.m_WielderRef = unit.UniqueId;
    item.IsNonRemovable = true;
    slot.m_ItemRef = item.UniqueId;
    if (!Array.isArray(item.m_FactsAppliedToWielder)) item.m_FactsAppliedToWielder = [];
    for (const id of [FORGE_WORLD.equipped, FORGE_WORLD.metallicization, effectFeature]) {
        // Older editor builds wrote the selected effect as a standalone feature.
        for (const legacy of featFacts(game, unit, id).filter(feat => !hasSources(feat))) removeFeat(game, unit, legacy);
        // The item lists the features it applied by reference; whichever of the
        // two places comes first in the file ends up holding the definition.
        const feat = createFeat(game, unit, id);
        feat.m_Sources.push({ m_EntityRef: item.UniqueId });
        item.m_FactsAppliedToWielder.push(doc.ref(feat));
    }
}

// --------------------------------------------------------------------- repair

/**
 * Whether the unit is a character (not a pet) whose creation selections are
 * missing altogether and can be rebuilt with `repairSelections`.
 */
export function isSelectionsRepairable(game, unit) {
    const part = progressionPart(game, unit);
    if (!part) return false;
    const count = Array.isArray(part.m_Selections) ? part.m_Selections.length : 0;
    return count === 0 && game.isCharacter(unit) && game.unitType(unit) !== UnitType.Pet;
}

/**
 * Rebuilds the creation selections from the features the unit has: homeworld,
 * occupation, darkest hour, moment of triumph (with their nested selections),
 * the starting archetype and six attribute advancements. Where no feature
 * tells what was chosen a default option is used and its feature granted.
 * @returns {boolean} whether the selections were rebuilt
 */
export function repairSelections(game, unit) {
    if (!isSelectionsRepairable(game, unit)) return false;
    const array = selectionsArray(game, unit, true);
    const path = ORIGIN_PATHS[game.unitType(unit)] ?? null;
    let index = 0;
    const insert = (definition, optionIndex = 0, chosen = null) => {
        let option = chosen;
        if (!option) {
            const ids = new Set(definition.options.map(candidate => candidate.id));
            const feat = featFacts(game, unit).find(fact => ids.has(fact.Blueprint));
            option = feat ? definition.options.find(candidate => candidate.id === feat.Blueprint) : definition.options[optionIndex];
        }
        const selection = { Path: path, Level: 0, Selection: definition.selectionId, Feature: option.id, Rank: 1 };
        array.splice(index++, 0, selection);
        if (!hasFeat(game, unit, option.id)) addSelectionRank(game, unit, selection);
        const nested = hasValue(option.subSelectionId) ? findSelection(option.subSelectionId) : undefined;
        if (nested) insert(nested);
    };

    insert(SELECTIONS.homeworld);
    insert(SELECTIONS.occupation, 4);
    insert(SELECTIONS.darkestHour);
    insert(SELECTIONS.momentOfTriumph);

    const careerIds = new Set(ARCHETYPE_TIER1.types.map(type => type.selectionId));
    const career = featFacts(game, unit).find(fact => careerIds.has(fact.Blueprint));
    array.splice(index++, 0, {
        Path: path,
        Level: 0,
        Selection: ARCHETYPE_TIER1.selectionId,
        Feature: career ? career.Blueprint : ARCHETYPE_TIER1.types[0].selectionId,
        Rank: 1,
    });

    const attributes = [0, 0, 1, 1, 2, 2].map(i => ALL_ATTRIBUTES[i]);
    let next = 0;
    for (const feat of featFacts(game, unit)) {
        const attribute = ALL_ATTRIBUTES.find(candidate => candidate.id === feat.Blueprint);
        if (!attribute) continue;
        for (let rank = featRank(game, feat); rank > 0 && next < attributes.length; rank--) attributes[next++] = attribute;
    }
    const attributeSelections = [
        SELECTIONS.attribute1, SELECTIONS.attribute2, SELECTIONS.attribute3,
        SELECTIONS.attribute4, SELECTIONS.attribute5, SELECTIONS.attribute6,
    ];
    attributeSelections.forEach((definition, i) => insert(definition, 0, attributes[i]));
    return true;
}
