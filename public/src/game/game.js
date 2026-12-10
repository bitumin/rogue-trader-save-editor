// Entry point of the Rogue Trader game model: an opened save plus the blueprint
// index. Feature modules in this folder take a Game (and usually a unit) and read
// or write the save's JSON directly.
//
// Conventions shared by every module here:
//  - "unit" means the raw JSON object of one entity in party.json `m_EntityData`.
//  - Objects may be stored as `{"$ref":"N"}`; always go through `doc.get`,
//    `doc.deref` or `doc.items` when following a property or array item.
//  - Nothing outside the fields a feature owns is ever rewritten.

import { Blueprints } from '../data/blueprints.js';

export const UnitType = Object.freeze({
    Player: 'Player',
    Mercenary: 'Mercenary',
    Companion: 'Companion',
    Pet: 'Pet',
    Starship: 'Starship',
    Other: 'Other',
});

const TYPE_UNIT = 'Kingmaker.EntitySystem.Entities.UnitEntity, Code';
const TYPE_STARSHIP = 'Kingmaker.EntitySystem.Entities.StarshipEntity, Code';
const BLUEPRINT_PLAYER = '3a849d3674644c0085d5099ccf6813df';
const BLUEPRINT_MERCENARY = 'baaff53a675a84f4983f1e2113b24552';

/** `$type` values of the unit parts the editor works with. */
export const PartType = Object.freeze({
    Description: 'Kingmaker.UnitLogic.Parts.PartUnitDescription, Code',
    Progression: 'Kingmaker.UnitLogic.PartUnitProgression, Code',
    Body: 'Kingmaker.Items.PartUnitBody, Code',
    ViewSettings: 'Kingmaker.UnitLogic.Parts.PartUnitViewSettings, Code',
    Asks: 'Kingmaker.UnitLogic.Parts.PartUnitAsks, Code',
    UISettings: 'Kingmaker.UI.Models.UnitSettings.PartUnitUISettings, Code',
    Companion: 'Kingmaker.UnitLogic.Parts.UnitPartCompanion, Code',
    Stats: 'Kingmaker.UnitLogic.Parts.PartStatsContainer, Code',
    Inventory: 'Kingmaker.UnitLogic.Parts.PartInventory, Code',
    CombatGroup: 'Kingmaker.UnitLogic.Groups.PartCombatGroup, Code',
    Health: 'Kingmaker.UnitLogic.Parts.PartHealth, Code',
    State: 'Kingmaker.UnitLogic.PartUnitState, Code',
    PetOwner: 'Kingmaker.UnitLogic.Parts.UnitPartPetOwner, Code',
    NotMoveTrigger: 'Kingmaker.UnitLogic.Parts.UnitPartNotMoveTrigger, Code',
    FollowedByUnits: 'Kingmaker.UnitLogic.Parts.UnitPartFollowedByUnits, Code',
});

/** `$type` values of the facts stored in a unit's `Facts.m_Facts`. */
export const FactType = Object.freeze({
    Feature: 'Kingmaker.UnitLogic.Feature, Code',
    Ability: 'Kingmaker.UnitLogic.Abilities.Ability, Code',
    Buff: 'Kingmaker.UnitLogic.Buffs.Buff, Code',
    SoulMark: 'Kingmaker.UnitLogic.SoulMark, Code',
    UnitFact: 'Kingmaker.UnitLogic.UnitFact, Code',
});

/** A new 32 character lowercase GUID, the format the game uses for unique ids. */
export function newGuid() {
    return crypto.randomUUID().replaceAll('-', '');
}

export class Game {
    /**
     * @param {import('../save/save-document.js').SaveDocument} save
     * @param {Blueprints} [blueprints]
     */
    constructor(save, blueprints = new Blueprints()) {
        this.save = save;
        this.blueprints = blueprints;
        this.headerDoc = save.header;
        this.playerDoc = save.player;
        this.partyDoc = save.party;
    }

    /** Root object of header.json. */
    get header() {
        return this.headerDoc.root;
    }

    /** Root object of player.json. */
    get player() {
        return this.playerDoc.root;
    }

    /** Root object of party.json. */
    get party() {
        return this.partyDoc.root;
    }

    /** Every entity in party.json, with references followed. @returns {object[]} */
    get units() {
        return this.partyDoc.items(this.party.m_EntityData);
    }

    get mainCharacterId() {
        return this.player.MainCharacter;
    }

    set mainCharacterId(uniqueId) {
        this.player.MainCharacter = uniqueId;
    }

    get mainCharacter() {
        const id = this.mainCharacterId;
        return this.units.find(unit => unit.UniqueId === id);
    }

    unitById(uniqueId) {
        return this.units.find(unit => unit.UniqueId === uniqueId);
    }

    /** @returns {keyof typeof UnitType} */
    unitType(unit) {
        if (unit.$type === TYPE_UNIT) {
            if (unit.Blueprint === BLUEPRINT_PLAYER) return UnitType.Player;
            if (unit.Blueprint === BLUEPRINT_MERCENARY) return UnitType.Mercenary;
            if (typeof unit.MasterRef === 'string' && unit.MasterRef !== '') return UnitType.Pet;
            return UnitType.Companion;
        }
        if (unit.$type === TYPE_STARSHIP) return UnitType.Starship;
        return UnitType.Other;
    }

    /** Player, mercenaries, companions and pets. */
    isCharacter(unit) {
        const type = this.unitType(unit);
        return type !== UnitType.Starship && type !== UnitType.Other;
    }

    /** Units shown in the character roster: characters and starships. */
    get roster() {
        return this.units.filter(unit => this.unitType(unit) !== UnitType.Other && this.part(unit, PartType.Description));
    }

    /** The unit's parts (`Parts.Container`), with references followed. @returns {object[]} */
    parts(unit) {
        const container = this.partyDoc.get(unit, 'Parts');
        return this.partyDoc.items(container?.Container);
    }

    /** The first part with the given `$type`, or undefined. */
    part(unit, type) {
        return this.parts(unit).find(part => part.$type === type);
    }

    /** The raw `Facts.m_Facts` array (items may be references), created if missing. */
    factsArray(unit) {
        const container = this.partyDoc.get(unit, 'Facts');
        if (!container) return [];
        if (!Array.isArray(container.m_Facts)) container.m_Facts = [];
        return container.m_Facts;
    }

    /** The unit's facts with references followed, optionally filtered by `$type`. */
    facts(unit, type) {
        const facts = this.partyDoc.items(this.factsArray(unit));
        return type ? facts.filter(fact => fact?.$type === type) : facts;
    }

    /**
     * The party's shared inventory: the main character's PartInventory
     * `CollectionConverter` object (`{ m_Items: [...] }`), or undefined.
     * It holds every item, including the ones equipped on any unit.
     */
    get inventoryCollection() {
        const main = this.mainCharacter;
        const part = main && this.part(main, PartType.Inventory);
        return part ? this.partyDoc.get(part, 'CollectionConverter') : undefined;
    }

    /** The raw `m_Items` array of the shared inventory (items may be references). */
    get inventoryItemsArray() {
        const collection = this.inventoryCollection;
        if (!collection) return [];
        if (!Array.isArray(collection.m_Items)) collection.m_Items = [];
        return collection.m_Items;
    }

    /** Every inventory item with references followed, equipped ones included. */
    get inventoryItems() {
        return this.partyDoc.items(this.inventoryItemsArray);
    }

    /** Removes facts (by object identity) from the unit. @returns {number} how many were removed */
    removeFacts(unit, predicate) {
        const array = this.factsArray(unit);
        let removed = 0;
        for (let i = array.length - 1; i >= 0; i--) {
            if (predicate(this.partyDoc.deref(array[i]))) {
                array.splice(i, 1);
                removed++;
            }
        }
        return removed;
    }
}
