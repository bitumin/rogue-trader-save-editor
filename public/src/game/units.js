// Unit-level features of the character roster: names, type, pet ownership,
// portrait, voice, companion state, the "main character" fix, starship type,
// overview warnings and deleting characters.
//
// Every function takes the Game and the raw unit object from party.json and
// reads the JSON on each call, so nothing here can go stale after an edit.

import { float, num } from '../core/lossless-json.js';
import { FactType, PartType, UnitType } from './game.js';

/** Values of `UnitPartCompanion.State`. */
export const CompanionState = Object.freeze({
    InParty: 'InParty',
    Remote: 'Remote',
    ExCompanion: 'ExCompanion',
});

/** Companion states with their labels, in display order. */
export const COMPANION_STATES = Object.freeze([
    Object.freeze({ value: CompanionState.InParty, label: 'In party' }),
    Object.freeze({ value: CompanionState.Remote, label: 'Remote' }),
    Object.freeze({ value: CompanionState.ExCompanion, label: 'Ex companion' }),
]);

const BLUEPRINT_SOLOMORNE = 'a699795d21f74159abb00f9a217fa97d';
const BLUEPRINT_SHIP_PORTRAIT = 'ebadc55b015a41c689a60b60b1c4d5c7'; // Imperial Frigate Sword
const CONTROLLABLE_GROUP_ID = '<directly-controllable-unit>';

// Units whose blueprint name is not the name players know them by.
const NAME_REROUTES = new Map([
    ['c3128c02ae674a8cabe2dfff081449ad', 'Glaito'], // Glaito_Cybermastiff_PetUnit
]);

// Unit blueprint -> portrait blueprint, for units without a portrait of their own.
const PORTRAIT_REROUTES = new Map([
    ['fffed8b281aa45fc9926d62d7aaf94c9', '64c01932603e419585d9bfa92b8ba367'], // Master_ArbitesCyberMastiff_PetUnit
    ['dbdd1762ef204564b5255af113609602', '9170af4bd2a7480bba619b444d1fb12c'], // Master_ServoskullSwarm_PetUnit
    ['65636e47aafd47399c479ebf49153985', '28676476a9e14601b2e17de5fa65f65f'], // Master_PsykerPsyberRaven_PetUnit
    ['7a9448a35ad449bcbcb9af8bed810134', '5164ccb798dd434a81ad05cabba43263'], // Master_CyberEagle_PetUnit
    ['df761ea549574f888876390dfd2292aa', ''], // Master_ExperimentalServitor_PetUnit
    ['c3128c02ae674a8cabe2dfff081449ad', '64c01932603e419585d9bfa92b8ba367'], // Glaito_Cybermastiff_PetUnit
    ['a699795d21f74159abb00f9a217fa97d', 'd78de329292a47e4a439ef463b826a52'], // SolomorneCompanion -> SolomorneAnthar
    ['51604d37ac0e499da70e2c4a4f086066', '295917ceecac418bbac0a508b12d8d2d'], // AbelardCompanion -> Abeliard_Portrait
]);

// The fact a pet's master carries, one blueprint per kind of pet.
const PET_OWNER_FACTS = new Set([
    '91469656b6fb406f9d9abd036b502b05', // Master_ArbitesCyberMastifGlaito_PetOwner
    '3f59ef1fcd024364b0e2bbdd3b29d4fe', // Master_ArbitesCyberMastiff_PetOwner
    '8112234fb07a40db998b3621f3bb5c9f', // Master_CyberEagle_PetOwner
    'ef6aa17f2c044943831909bb619a59dd', // Master_ExperimentalServitor_PetOwner
    'cd7617e9f2034aeaad3426a9a6b12a81', // Master_PsykerPsyberRaven_PetOwner
    'caf58f47004f4268a2eacc55e089f3e9', // Master_ServoskullSwarm_PetOwner
]);

const isUpper = ch => ch !== ch.toLowerCase() && ch === ch.toUpperCase();
const isLower = ch => ch !== ch.toUpperCase() && ch === ch.toLowerCase();
const isDigit = ch => ch >= '0' && ch <= '9';
const isLetter = ch => ch.toLowerCase() !== ch.toUpperCase();
const hasValue = value => typeof value === 'string' && value !== '';

/**
 * Turns an identifier into words: "BallisticSkill" -> "Ballistic Skill",
 * "Armour_Fore" -> "Armour Fore", "Turret1" -> "Turret 1". Dice notation such
 * as "2d10" is kept together.
 * @param {string} value
 * @returns {string}
 */
export function asDisplayable(value) {
    if (typeof value !== 'string' || value === '') return value;
    let out = value[0].toUpperCase();
    for (let i = 1; i < value.length; i++) {
        const ch = value[i];
        const previous = value[i - 1];
        if (ch === '_') {
            out += ' ';
            continue;
        }
        if (ch === 'd' && isDigit(previous) && i + 1 < value.length && isDigit(value[i + 1])) {
            out += ch + value[i + 1];
            i++;
            continue;
        }
        const startsWord = (isUpper(ch) && i + 1 < value.length && isLower(value[i + 1])) || (isDigit(ch) && isLetter(previous));
        if (startsWord && !out.endsWith(' ')) out += ' ';
        out += ch;
    }
    return out;
}

// ---------------------------------------------------------------- type & names

/** The unit's type (see UnitType). */
export function unitType(game, unit) {
    return game.unitType(unit);
}

/** Readable unit type, e.g. "Companion". */
export function typeLabel(game, unit) {
    return asDisplayable(game.unitType(unit));
}

/** The name the unit has without a custom name: its blueprint's name, '' when unknown. */
export function defaultName(game, unit) {
    const blueprint = unit.Blueprint;
    return NAME_REROUTES.get(blueprint) ?? game.blueprints.get(blueprint)?.displayName ?? '';
}

/** The custom name stored in the unit's description part, or null. */
export function customName(game, unit) {
    return game.part(unit, PartType.Description)?.CustomName ?? null;
}

/** Whether the unit has a description part to store a custom name in. */
export function canRename(game, unit) {
    return game.part(unit, PartType.Description) !== undefined;
}

/**
 * Sets the custom name. An empty name (or null) clears it, so the unit shows
 * its default name again.
 * @param {string | null} name
 */
export function setCustomName(game, unit, name) {
    const description = game.part(unit, PartType.Description);
    if (!description) throw new Error('This unit cannot be renamed.');
    description.CustomName = hasValue(name) ? name : null;
}

/** The name shown in the roster: the custom name, else the default name. */
export function displayName(game, unit) {
    const custom = customName(game, unit);
    return hasValue(custom) ? custom : defaultName(game, unit);
}

// ------------------------------------------------------------------------ pets

/** The master of a pet (the unit its `MasterRef` names), or undefined. */
export function ownerOf(game, unit) {
    const masterId = unit.MasterRef;
    if (!hasValue(masterId)) return undefined;
    return game.units.find(candidate => candidate.UniqueId === masterId);
}

/** Every pet whose master is the given unit. @returns {object[]} */
export function petsOf(game, unit) {
    const id = unit.UniqueId;
    if (!hasValue(id)) return [];
    return game.units.filter(candidate => game.unitType(candidate) === UnitType.Pet && candidate.MasterRef === id);
}

// -------------------------------------------------------------------- portrait

/**
 * The portrait settings stored on the unit.
 * @returns {{ supported: boolean, canSet: boolean, blueprint: string | null, customId: string | null }}
 *   `blueprint` is a BlueprintPortrait id, `customId` the folder name of a custom portrait.
 */
export function portrait(game, unit) {
    const ui = game.part(unit, PartType.UISettings);
    if (!ui) return { supported: false, canSet: false, blueprint: null, customId: null };
    const custom = game.partyDoc.get(ui, 'm_CustomPortrait');
    return {
        supported: true,
        canSet: true,
        blueprint: hasValue(ui.m_Portrait) ? ui.m_Portrait : null,
        customId: hasValue(custom?.m_CustomPortraitId) ? custom.m_CustomPortraitId : null,
    };
}

/**
 * The key of the portrait image to show for the unit, or '' for the "unknown"
 * portrait. The key is a custom portrait id, a portrait blueprint id or (for
 * companions with a bundled picture) the unit's own blueprint id.
 * @param {(key: string) => boolean} [hasImage] whether the UI has an image for a key;
 *   only consulted for units that use their default portrait
 * @returns {string}
 */
export function portraitKey(game, unit, hasImage = () => false) {
    const { customId, blueprint } = portrait(game, unit);
    if (customId) return customId;
    if (blueprint) return blueprint;

    const unitBlueprint = unit.Blueprint;
    if (!hasValue(unitBlueprint)) return '';
    if (hasImage(unitBlueprint)) return unitBlueprint;
    if (PORTRAIT_REROUTES.has(unitBlueprint)) return PORTRAIT_REROUTES.get(unitBlueprint);

    const name = game.blueprints.get(unitBlueprint)?.displayName ?? '';
    if (name !== '') {
        const portraitName = `${name}_Portrait`;
        const entry = game.blueprints.ofType('BlueprintPortrait').find(candidate => candidate.name === portraitName);
        if (entry) return entry.id;
    }
    // A ship portrait tells the starship apart from the companions.
    if (game.blueprints.typeOf(unitBlueprint) === 'BlueprintStarship') return BLUEPRINT_SHIP_PORTRAIT;
    return unitBlueprint;
}

/**
 * Changes the portrait.
 * @param {{ kind: 'blueprint', key: string } | { kind: 'custom', key: string } | { kind: 'default' }} choice
 *   `blueprint`: a BlueprintPortrait id; `custom`: a custom portrait id;
 *   `default`: the unit's own (companion) portrait.
 */
export function setPortrait(game, unit, choice) {
    const ui = game.part(unit, PartType.UISettings);
    if (!ui) throw new Error('This unit has no portrait settings.');
    const clearCustom = () => {
        if ('m_CustomPortrait' in ui) ui.m_CustomPortrait = null;
    };
    switch (choice.kind) {
        case 'default':
            ui.m_Portrait = null;
            clearCustom();
            break;
        case 'custom': {
            if (!hasValue(choice.key)) throw new Error('A custom portrait id is required.');
            ui.m_Portrait = null;
            let custom = game.partyDoc.get(ui, 'm_CustomPortrait');
            if (!custom) {
                custom = game.partyDoc.create();
                ui.m_CustomPortrait = custom;
            }
            custom.m_CustomPortraitId = choice.key;
            break;
        }
        case 'blueprint':
            if (!hasValue(choice.key)) throw new Error('A portrait blueprint id is required.');
            ui.m_Portrait = choice.key;
            clearCustom();
            break;
        default:
            throw new Error(`Unknown portrait kind '${choice.kind}'.`);
    }
}

// ----------------------------------------------------------------------- voice

/**
 * The unit's voice.
 * @returns {{ supported: boolean, value: string }} `value` is a BlueprintUnitAsksList id, '' for the default voice
 */
export function voice(game, unit) {
    const asks = game.part(unit, PartType.Asks);
    return { supported: asks !== undefined, value: asks?.CustomAsks ?? '' };
}

/** Sets the voice; '' (or null) restores the default voice. */
export function setVoice(game, unit, blueprintId) {
    const asks = game.part(unit, PartType.Asks);
    if (!asks) throw new Error('This unit has no voice settings.');
    asks.CustomAsks = hasValue(blueprintId) ? blueprintId : null;
}

/**
 * Voices to choose from: "Default" first, then every voice sorted by name.
 * @returns {import('./fields.js').Option[]}
 */
export function voiceOptions(game) {
    return [
        { value: '', label: 'Default' },
        ...game.blueprints.ofType('BlueprintUnitAsksList').map(blueprint => ({ value: blueprint.id, label: blueprint.displayName })),
    ];
}

// ------------------------------------------------------------- companion state

/**
 * The unit's companion state.
 * @returns {{
 *   supported: boolean, state: string | null, label: string,
 *   isInParty: boolean, isExCompanion: boolean,
 *   canAddToRetinue: boolean, canJoinParty: boolean,
 * }}
 *   `canAddToRetinue`: an ex companion that `addToRetinue` can bring back;
 *   `canJoinParty`: a remote companion that can take a party member's place
 *   (see `partyReplacementCandidates` and `replacePartyMemberWith`).
 *   The state itself is never edited directly.
 */
export function companion(game, unit) {
    const part = game.part(unit, PartType.Companion);
    const state = part?.State ?? null;
    const type = game.unitType(unit);
    const isInParty = state === CompanionState.InParty;
    const isExCompanion = state === CompanionState.ExCompanion;
    const actionable = part !== undefined && type !== UnitType.Player && type !== UnitType.Starship && !isInParty;
    return {
        supported: part !== undefined,
        state,
        label: COMPANION_STATES.find(option => option.value === state)?.label ?? state ?? '',
        isInParty,
        isExCompanion,
        canAddToRetinue: actionable && isExCompanion,
        canJoinParty: actionable && !isExCompanion,
    };
}

/** Companions and mercenaries currently in the party: the members another unit can replace. @returns {object[]} */
export function partyReplacementCandidates(game) {
    return game.units.filter(unit => {
        const type = game.unitType(unit);
        return (type === UnitType.Companion || type === UnitType.Mercenary) && companion(game, unit).isInParty;
    });
}

function setCompanionState(game, unit, state) {
    const part = game.part(unit, PartType.Companion);
    if (!part) throw new Error('This unit has no companion state.');
    part.State = state;
}

/**
 * Swaps a party member for another unit: `replacement` joins the party at the
 * member's position and `member` becomes remote.
 */
export function replacePartyMemberWith(game, member, replacement) {
    if (!game.part(member, PartType.Companion) || !game.part(replacement, PartType.Companion)) {
        throw new Error('Both units need a companion state to be swapped.');
    }
    setCompanionState(game, replacement, CompanionState.InParty);
    setCompanionState(game, member, CompanionState.Remote);

    const source = game.partyDoc.get(member, 'm_Position');
    const target = game.partyDoc.get(replacement, 'm_Position');
    if (source && target) {
        for (const axis of ['x', 'y', 'z']) target[axis] = float(num(source[axis]));
    }

    member.m_IsInGame = false;
    replacement.m_IsInGame = true;
}

/** Brings an ex companion back as a remote member of the retinue. */
export function addToRetinue(game, unit) {
    setCompanionState(game, unit, CompanionState.Remote);
    const combatGroup = game.part(unit, PartType.CombatGroup);
    if (combatGroup && combatGroup.m_Id !== CONTROLLABLE_GROUP_ID) combatGroup.m_Id = CONTROLLABLE_GROUP_ID;
}

// -------------------------------------------------------------- main character

/** True for a player unit that player.json does not name as the main character (a broken save). */
export function isPlayerButNotMainCharacter(game, unit) {
    if (game.unitType(unit) !== UnitType.Player) return false;
    if (!hasValue(unit.UniqueId)) return false;
    return game.mainCharacterId !== unit.UniqueId;
}

/** Makes the unit the main character (the fix for `isPlayerButNotMainCharacter`). */
export function setAsMainCharacter(game, unit) {
    game.mainCharacterId = unit.UniqueId;
}

// -------------------------------------------------------------------- starship

/**
 * Hull types the player's starship can be changed to. The current blueprint is
 * listed first when it is not one of them.
 * @returns {import('./fields.js').Option[]}
 */
export function starshipTypeOptions(game, unit) {
    const options = game.blueprints.ofType('BlueprintStarship')
        .filter(blueprint => blueprint.name.toLowerCase().endsWith('player_starship'))
        .map(blueprint => ({ value: blueprint.id, label: blueprint.displayName }));
    const current = unit?.Blueprint;
    if (hasValue(current) && !options.some(option => option.value === current)) {
        options.unshift({ value: current, label: game.blueprints.name(current) });
    }
    return options;
}

/** The starship's blueprint id. */
export function starshipType(game, unit) {
    return unit.Blueprint;
}

/** Changes the starship's hull type (its blueprint). */
export function setStarshipType(game, unit, blueprintId) {
    if (game.unitType(unit) !== UnitType.Starship) throw new Error('Only a starship has a hull type.');
    if (!hasValue(blueprintId)) throw new Error('A starship blueprint id is required.');
    unit.Blueprint = blueprintId;
}

// -------------------------------------------------------------------- overview

/**
 * Warnings to show on the unit's overview.
 * @returns {{ level: 'info' | 'warning' | 'error', text: string }[]}
 */
export function overviewMessages(game, unit) {
    if (game.unitType(unit) !== UnitType.Companion) return [];
    if (unit.Blueprint === BLUEPRINT_SOLOMORNE) {
        return [{
            level: 'warning',
            text: 'Downlevel to 15 or below might break the game and cause you to be unable to progress certain quests',
        }];
    }
    return [{
        level: 'warning',
        text: "Downlevel a companion below it's starting level might not work 100%, there might be leftover feats and abilities",
    }];
}

// ---------------------------------------------------------------------- delete

/** Mercenaries and pets without a master can be deleted. */
export function canDelete(game, unit) {
    const type = game.unitType(unit);
    return type === UnitType.Mercenary || (type === UnitType.Pet && ownerOf(game, unit) === undefined);
}

function removeEntity(game, unit) {
    const entities = game.party.m_EntityData;
    if (!Array.isArray(entities)) return false;
    const index = entities.findIndex(item => game.partyDoc.deref(item) === unit);
    if (index < 0) return false;
    entities.splice(index, 1);
    return true;
}

/**
 * Deletes a character and, before it, every pet it owns.
 * @returns {object[]} the removed units (pets first)
 */
export function deleteCharacter(game, unit) {
    if (!canDelete(game, unit)) throw new Error('Only mercenaries and pets without a master can be deleted.');
    const removed = [];
    for (const target of [...petsOf(game, unit), unit]) {
        if (removeEntity(game, target)) removed.push(target);
    }
    return removed;
}

/**
 * Removes the pet of a unit together with everything on the master that
 * refers to it: the pet owner parts, the pet owner fact and the pet's custom
 * name. Used when a change (such as a new archetype) takes the pet away.
 * @returns {object | undefined} the removed pet, or undefined when the unit has none
 */
export function removePetOf(game, owner) {
    const id = owner.UniqueId;
    const pet = game.units.find(candidate => hasValue(candidate.MasterRef) && candidate.MasterRef === id);
    if (!pet || !removeEntity(game, pet)) return undefined;

    const container = game.partyDoc.get(owner, 'Parts')?.Container;
    if (Array.isArray(container)) {
        for (const type of [PartType.PetOwner, PartType.NotMoveTrigger, PartType.FollowedByUnits]) {
            const index = container.findIndex(item => game.partyDoc.deref(item)?.$type === type);
            if (index >= 0) container.splice(index, 1);
        }
    }

    const facts = game.factsArray(owner);
    const factIndex = facts.findIndex(item => {
        const fact = game.partyDoc.deref(item);
        return fact?.$type === FactType.UnitFact && PET_OWNER_FACTS.has(fact.Blueprint);
    });
    if (factIndex >= 0) facts.splice(factIndex, 1);

    const description = game.part(owner, PartType.Description);
    if (description) delete description.CustomPetName;
    return pet;
}

// ---------------------------------------------------------------- capabilities

/**
 * What the UI can show and do for a unit.
 * @returns {{
 *   type: string, isCharacter: boolean,
 *   canRename: boolean, hasPortrait: boolean, canSetPortrait: boolean, hasVoice: boolean,
 *   hasCompanionState: boolean, hasOwner: boolean, hasProgression: boolean,
 *   hasStats: boolean, hasBody: boolean, hasAppearance: boolean, hasAppearanceData: boolean, hasBiography: boolean,
 *   hasStarshipType: boolean, canDelete: boolean, canSetAsMainCharacter: boolean,
 * }}
 */
export function capabilities(game, unit) {
    const type = game.unitType(unit);
    const types = new Set(game.parts(unit).map(part => part?.$type));
    const isCharacter = game.isCharacter(unit);
    return {
        type,
        isCharacter,
        canRename: types.has(PartType.Description),
        hasPortrait: types.has(PartType.UISettings),
        canSetPortrait: types.has(PartType.UISettings),
        hasVoice: types.has(PartType.Asks),
        hasCompanionState: types.has(PartType.Companion),
        hasOwner: type === UnitType.Pet,
        hasProgression: types.has(PartType.Progression),
        hasStats: types.has(PartType.Stats),
        hasBody: type !== UnitType.Starship && types.has(PartType.Body),
        hasAppearance: type !== UnitType.Pet && types.has(PartType.ViewSettings),
        // Story companions and the starship have the part but no doll to edit.
        hasAppearanceData: type !== UnitType.Pet && Boolean(game.partyDoc.get(game.part(unit, PartType.ViewSettings), 'Doll')),
        hasBiography: isCharacter && type !== UnitType.Pet,
        hasStarshipType: type === UnitType.Starship,
        canDelete: canDelete(game, unit),
        canSetAsMainCharacter: isPlayerButNotMainCharacter(game, unit),
    };
}
