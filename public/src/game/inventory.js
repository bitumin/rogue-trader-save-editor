// The shared "Party" inventory: the items stored in the main character's
// PartInventory. It holds every item of the party; the ones with a wielder are
// equipped on a unit and are not listed.
//
// Ported from W40KRTGameSharedInventoryModel.cs, W40KRTGameItemEntry.cs,
// W40KRTGameInventoryItemWriter.cs, W40KRTItemType.cs and the desktop editor's
// InventoryView.razor / InventoryAddItem.razor.

import { num } from '../core/lossless-json.js';
import { newGuid } from './game.js';

/** Name of the inventory section, as shown by the desktop editor. */
export const INVENTORY_NAME = 'Party';

const item = (typeRef, ...blueprintTypes) => Object.freeze({ typeRef, blueprintTypes: Object.freeze(blueprintTypes) });

/**
 * The item entity classes the game stores (`$type` of an inventory item) and the
 * blueprint classes each one is used for.
 * @type {Readonly<Record<string, { typeRef: string, blueprintTypes: readonly string[] }>>}
 */
export const ItemType = Object.freeze({
    StarshipPlasmaDrives: item('Warhammer.SpaceCombat.StarshipLogic.Equipment.ItemEntityPlasmaDrives, Code',
        'BlueprintItemPlasmaDrives'),
    StarshipVoidShieldGenerator: item('Warhammer.SpaceCombat.StarshipLogic.Equipment.ItemEntityVoidShieldGenerator, Code',
        'BlueprintItemVoidShieldGenerator'),
    StarshipAugerArray: item('Warhammer.SpaceCombat.StarshipLogic.StarshipItemEntity`1[[Warhammer.SpaceCombat.Blueprints.BlueprintStarshipItem, Code]], Code',
        'BlueprintItemAugerArray', 'BlueprintItemArmorPlating', 'BlueprintItemLifeSustainer'),
    StarshipWeapon: item('Warhammer.SpaceCombat.StarshipLogic.Weapon.ItemEntityStarshipWeapon, Code',
        'BlueprintStarshipWeapon'),
    StarshipAmmo: item('Warhammer.SpaceCombat.StarshipLogic.Weapon.ItemEntityStarshipAmmo, Code',
        'BlueprintStarshipAmmo'),
    Mechadendrite: item('Kingmaker.Items.ItemEntityMechadendrite, Code',
        'BlueprintItemMechadendrite'),
    Weapon: item('Kingmaker.Items.ItemEntityWeapon, Code',
        'BlueprintItemWeapon'),
    Shield: item('Kingmaker.Items.ItemEntityShield, Code',
        'BlueprintItemShield'),
    Armor: item('Kingmaker.Items.ItemEntityArmor, Code',
        'BlueprintItemArmor'),
    Usable: item('Kingmaker.Items.ItemEntityUsable, Code',
        'BlueprintItemEquipmentUsable'),
    Simple: item('Kingmaker.Items.ItemEntitySimple, Code',
        'BlueprintItemEquipmentFeet', 'BlueprintItemEquipmentGloves', 'BlueprintItemEquipmentHead',
        'BlueprintItemEquipmentNeck', 'BlueprintItemEquipmentRing', 'BlueprintItemEquipmentShoulders',
        'BlueprintItemResourceMiner', 'BlueprintItemNote', 'BlueprintItemKey', 'BlueprintItem',
        'BlueprintItemEquipmentPetProtocol', 'BlueprintItemAugment'),
});

const ITEM_TYPES = Object.values(ItemType);

/** Display names of the item blueprint classes, as the desktop editor labels them. */
const TYPE_LABELS = Object.freeze({
    BlueprintItem: 'Other',
    BlueprintItemArmor: 'Armor',
    BlueprintItemArmorPlating: 'Armor Plating',
    BlueprintItemArsenal: 'Arsenal',
    BlueprintItemAugment: 'Augment',
    BlueprintItemAugerArray: 'Auger Array',
    BlueprintItemEquipmentFeet: 'Feet',
    BlueprintItemEquipmentGloves: 'Gloves',
    BlueprintItemEquipmentHead: 'Head',
    BlueprintItemEquipmentNeck: 'Neck',
    BlueprintItemEquipmentPetProtocol: 'Pet Protocol',
    BlueprintItemEquipmentRing: 'Ring',
    BlueprintItemEquipmentShoulders: 'Shoulders',
    BlueprintItemEquipmentUsable: 'Usable',
    BlueprintItemKey: 'Key',
    BlueprintItemLifeSustainer: 'Life Sustainer',
    BlueprintItemMechadendrite: 'Mechadendrite',
    BlueprintItemNote: 'Note',
    BlueprintItemPlasmaDrives: 'Plasma Drives',
    BlueprintItemResourceMiner: 'Resource Miner',
    BlueprintItemShield: 'Shield',
    BlueprintItemVoidShieldGenerator: 'Void Shield Generator',
    BlueprintItemWeapon: 'Weapon',
    BlueprintStarshipAmmo: 'Starship Ammo',
    BlueprintStarshipWeapon: 'Starship Weapon',
});

/** Blueprint classes that can be added to the inventory, in the desktop editor's order. */
const ADDABLE_TYPES = Object.freeze([
    'BlueprintItemEquipmentFeet',
    'BlueprintItemEquipmentGloves',
    'BlueprintItemEquipmentHead',
    'BlueprintItemEquipmentNeck',
    'BlueprintItemEquipmentPetProtocol',
    'BlueprintItemAugment',
    'BlueprintItemEquipmentRing',
    'BlueprintItemEquipmentShoulders',
    'BlueprintItemEquipmentUsable',
    'BlueprintItemKey',
    'BlueprintItemNote',
    'BlueprintItem',
    'BlueprintItemArmor',
    'BlueprintItemWeapon',
    'BlueprintItemShield',
    'BlueprintItemArmorPlating',
    'BlueprintItemAugerArray',
    'BlueprintItemLifeSustainer',
    'BlueprintItemMechadendrite',
    'BlueprintItemPlasmaDrives',
    'BlueprintItemResourceMiner',
    'BlueprintItemVoidShieldGenerator',
    'BlueprintStarshipWeapon',
    'BlueprintStarshipAmmo',
]);

/**
 * Display name of a blueprint class ("BlueprintItemWeapon" → "Weapon"). Classes
 * outside the item table get a name derived from the class name.
 * @param {string | undefined} blueprintType
 */
export function itemTypeLabel(blueprintType) {
    if (!blueprintType) return '';
    if (blueprintType in TYPE_LABELS) return TYPE_LABELS[blueprintType];
    return blueprintType
        .replace(/^Blueprint/, '')
        .replace(/^Item(Equipment)?(?=[A-Z])/, '')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

/**
 * Resolves the item entity class for a new item.
 * @param {string | { typeRef: string } | null | undefined} hint an ItemType entry,
 *   its key ("Simple"), a `$type` string or a blueprint class name
 * @returns {{ typeRef: string, blueprintTypes: readonly string[] } | undefined}
 */
export function resolveItemType(hint) {
    if (hint === null || hint === undefined || hint === '') return undefined;
    if (typeof hint === 'object') return ITEM_TYPES.find(type => type.typeRef === hint.typeRef);
    if (Object.hasOwn(ItemType, hint)) return ItemType[hint];
    return ITEM_TYPES.find(type => type.typeRef === hint || type.blueprintTypes.includes(hint));
}

/**
 * Whether text is a blueprint id the "add by blueprint" form accepts: 32
 * hexadecimal characters (a GUID in .NET's "N" format).
 */
export function isValidBlueprintId(text) {
    return typeof text === 'string' && /^[0-9a-fA-F]{32}$/.test(text.trim());
}

/**
 * @typedef {object} ItemEntry
 * @property {object} item the raw item object in party.json
 * @property {string} uniqueId
 * @property {string} blueprintId
 * @property {string} name readable name, or the blueprint id when unknown
 * @property {string} originalName internal blueprint name, '' when unknown
 * @property {string} type type label ("Weapon"), '' when the blueprint is unknown
 * @property {string} typeLabel `type`, or "Item" when it is empty
 * @property {string} description always '' for Rogue Trader
 * @property {number} index inventory slot index; negative for equipped items
 * @property {boolean} isStackable always true
 * @property {boolean} isChargeable true for usable items
 * @property {boolean} isLocked `IsNonRemovable`
 * @property {number} count stack size
 * @property {number} charges
 * @property {number | null} minimumCount smallest accepted stack size (none for Rogue Trader)
 * @property {number | null} minimumCharges smallest accepted charge count (none for Rogue Trader)
 * @property {(value: number | string) => (string | null)} setCount stores the stack size; returns null, or the warning to show when the value was rejected
 * @property {(value: number | string) => (string | null)} setCharges stores the charges; returns null, or the warning to show
 * @property {(locked: boolean) => void} setLocked
 * @property {() => boolean} remove removes the item from the inventory
 */

function wholeNumber(value) {
    if (value === '' || value === null || value === undefined) return undefined;
    const n = Number(value);
    return Number.isInteger(n) && Math.abs(n) <= 2147483647 ? n : undefined;
}

/**
 * Wraps a raw inventory item. All values are read from the item on access.
 * @param {import('./game.js').Game} game
 * @param {object} raw
 * @returns {ItemEntry}
 */
export function itemEntry(game, raw) {
    const blueprints = game.blueprints;
    return {
        item: raw,
        get uniqueId() {
            return raw.UniqueId ?? '';
        },
        get blueprintId() {
            return raw.Blueprint ?? '';
        },
        get name() {
            return blueprints.name(raw.Blueprint);
        },
        get originalName() {
            return blueprints.originalName(raw.Blueprint);
        },
        get type() {
            return itemTypeLabel(blueprints.typeOf(raw.Blueprint));
        },
        get typeLabel() {
            return this.type || 'Item';
        },
        description: '',
        get index() {
            return num(raw.m_InventorySlotIndex);
        },
        isStackable: true,
        get isChargeable() {
            return raw.$type === ItemType.Usable.typeRef;
        },
        get isLocked() {
            return raw.IsNonRemovable === true;
        },
        get count() {
            return num(raw.m_Count);
        },
        get charges() {
            return num(raw.Charges);
        },
        minimumCount: null,
        minimumCharges: null,
        setCount(value) {
            const count = wholeNumber(value);
            if (count === undefined) return 'Enter a whole number for the stack size.';
            if (this.minimumCount !== null && count < this.minimumCount) return `Enter a stack size of at least ${this.minimumCount}.`;
            raw.m_Count = count;
            return null;
        },
        setCharges(value) {
            const charges = wholeNumber(value);
            if (charges === undefined) return 'Enter a whole number for the charges.';
            if (this.minimumCharges !== null && charges < this.minimumCharges) return `Enter a charge count of at least ${this.minimumCharges}.`;
            raw.Charges = charges;
            return null;
        },
        setLocked(locked) {
            raw.IsNonRemovable = Boolean(locked);
        },
        remove() {
            return removeItem(game, raw);
        },
    };
}

const hasWielder = raw => typeof raw.m_WielderRef === 'string' && raw.m_WielderRef !== '';

/**
 * The unequipped items of the party inventory, in stored order.
 * @param {import('./game.js').Game} game
 * @returns {ItemEntry[]}
 */
export function inventoryItems(game) {
    return game.inventoryItems
        .filter(raw => raw && !hasWielder(raw))
        .map(raw => itemEntry(game, raw));
}

/** Whether the save has a party inventory at all (the main character's PartInventory). */
export function hasInventory(game) {
    return game.inventoryCollection !== undefined && game.inventoryCollection !== null;
}

/**
 * The equipped item with the given unique id (items with a negative slot index), or null.
 * @param {import('./game.js').Game} game
 * @param {unknown} uniqueId
 * @returns {ItemEntry | null}
 */
export function findEquipped(game, uniqueId) {
    if (typeof uniqueId !== 'string' || uniqueId === '') return null;
    const raw = game.inventoryItems.find(candidate => candidate && candidate.UniqueId === uniqueId && num(candidate.m_InventorySlotIndex) < 0);
    return raw ? itemEntry(game, raw) : null;
}

/**
 * Removes a raw item (by identity) from the party inventory, equipped or not.
 * @returns {boolean} whether it was found
 */
export function removeItem(game, raw) {
    const array = game.inventoryItemsArray;
    const index = array.findIndex(candidate => game.partyDoc.deref(candidate) === raw);
    if (index < 0) return false;
    array.splice(index, 1);
    return true;
}

/**
 * Relevance of an item for a search term: exact matches on blueprint id, name or
 * type score 200 each, partial matches 100 each. Case is ignored.
 * @param {ItemEntry} entry
 * @param {string | null | undefined} term
 */
export function itemScore(entry, term) {
    if (!term) return 0;
    const needle = term.toLowerCase();
    const matches = value => typeof value === 'string' && value.toLowerCase() === needle;
    const contains = value => typeof value === 'string' && value.toLowerCase().includes(needle);
    let score = 0;
    if (matches(entry.blueprintId)) score += 200;
    if (matches(entry.name)) score += 200;
    if (matches(entry.type)) score += 200;
    if (contains(entry.blueprintId)) score += 100;
    if (contains(entry.name)) score += 100;
    if (contains(entry.type)) score += 100;
    if (contains(entry.description)) score += 50;
    return score;
}

/**
 * Orders items for display: best search match first, then by inventory slot.
 * Nothing is filtered out, exactly like the desktop editor.
 * @param {ItemEntry[]} entries
 * @param {string | null | undefined} term
 * @returns {ItemEntry[]} a new array
 */
export function sortInventory(entries, term) {
    return entries
        .map((entry, position) => ({ entry, position, score: itemScore(entry, term), index: entry.index }))
        .sort((a, b) => b.score - a.score || a.index - b.index || a.position - b.position)
        .map(ranked => ranked.entry);
}

/**
 * The item categories of the "add item" dialog, in display order.
 * @returns {{ type: string, label: string }[]} `type` is a blueprint class name
 */
export function addableItemTypes() {
    return ADDABLE_TYPES.map(type => ({ type, label: itemTypeLabel(type) }));
}

/**
 * Blueprints that can be added, sorted by display name.
 * @param {import('./game.js').Game} game
 * @param {string} [type] a blueprint class name; all addable categories when omitted
 * @returns {import('../data/blueprints.js').Blueprint[]}
 */
export function addableItems(game, type) {
    return type ? game.blueprints.ofType(type) : game.blueprints.ofType(...ADDABLE_TYPES);
}

/**
 * Adds a new item to the party inventory, in the first free slot after the last
 * one, and returns the raw item object so callers can adjust it (for example to
 * equip an augment).
 * @param {import('./game.js').Game} game
 * @param {string} blueprintId 32 hexadecimal characters
 * @param {string | { typeRef: string }} [itemTypeHint] item class to use instead of
 *   the one derived from the blueprint index: an ItemType entry or key, a `$type`
 *   string or a blueprint class name. Required when the blueprint is not indexed.
 * @returns {object} the raw item
 */
export function createItem(game, blueprintId, itemTypeHint) {
    const blueprint = typeof blueprintId === 'string' ? blueprintId.trim() : '';
    if (!isValidBlueprintId(blueprint)) throw new Error('A blueprint id is 32 hexadecimal characters.');
    if (!hasInventory(game)) throw new Error('This save has no party inventory.');

    let type = resolveItemType(itemTypeHint);
    if (!type) {
        if (itemTypeHint) throw new Error(`'${itemTypeHint}' is not an item type.`);
        const blueprintType = game.blueprints.typeOf(blueprint);
        if (!blueprintType) throw new Error('Blueprint could not be found');
        type = resolveItemType(blueprintType);
        if (!type) throw new Error(`Blueprints of type ${blueprintType} cannot be added to the inventory.`);
    }

    const doc = game.partyDoc;
    const lastSlot = game.inventoryItems.reduce((max, existing) => Math.max(max, num(existing?.m_InventorySlotIndex)), -1);
    const mainFact = doc.create({
        $type: 'Kingmaker.Items.ItemFact, Code',
        m_Components: [],
        Blueprint: blueprint,
        UniqueId: newGuid(),
        IsActive: true,
    });
    // The property order is the desktop editor's. Items in this list carry no $id.
    const raw = {
        $type: type.typeRef,
        Blueprint: blueprint,
        OriginalBlueprint: blueprint,
        m_IsInGame: true,
        m_Initiative: {},
        Abilities: [],
        IsIdentified: true,
        UniqueId: newGuid(),
        Facts: { m_Facts: [mainFact] },
        MainFact: doc.ref(mainFact),
        Parts: { Container: [{ $type: 'Kingmaker.UnitLogic.PartMechanicFeatures, Code' }] },
        m_InventorySlotIndex: lastSlot + 1,
        m_Count: 1,
    };
    if (type === ItemType.Usable) raw.Charges = 1;
    game.inventoryItemsArray.push(raw);
    return raw;
}

/**
 * `createItem`, returning the list entry of the new item.
 * @returns {ItemEntry}
 */
export function addItem(game, blueprintId, itemTypeHint) {
    return itemEntry(game, createItem(game, blueprintId, itemTypeHint));
}
