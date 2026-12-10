// What a unit has equipped: the PartUnitBody part names an item per slot by its
// UniqueId; the items themselves live in the party's shared inventory with a
// negative `m_InventorySlotIndex`.

import { num } from '../core/lossless-json.js';
import { PartType, UnitType } from './game.js';

const TYPE_USABLE = 'Kingmaker.Items.ItemEntityUsable, Code';
const FORGE_WORLD_SLOT = '1ec46a6594cf4377a1eaef6525df7b42';

// The named slots in display order: [label, property of the body part, blueprint type of fitting items].
const NAMED_SLOTS = [
    ['Head', 'Head', 'BlueprintItemEquipmentHead'],
    ['Neck', 'Neck', 'BlueprintItemEquipmentNeck'],
    ['Glasses', 'Glasses', 'BlueprintItemEquipmentGlasses'],
    ['Armor', 'Armor', 'BlueprintItemArmor'],
    ['Shoulders', 'Shoulders', 'BlueprintItemEquipmentShoulders'],
    ['Shirt', 'Shirt', 'BlueprintItemEquipmentShirt'],
    ['Ring #1', 'Ring1', 'BlueprintItemEquipmentRing'],
    ['Belt', 'Belt', 'BlueprintItemEquipmentBelt'],
    ['Ring #2', 'Ring2', 'BlueprintItemEquipmentRing'],
    ['Gloves', 'Gloves', 'BlueprintItemEquipmentGloves'],
    ['Wrist', 'Wrist', 'BlueprintItemEquipmentWrist'],
    ['Feet', 'Feet', 'BlueprintItemEquipmentFeet'],
];

/**
 * @typedef {object} EquippedItem
 * @property {object} raw the item's JSON object in the shared inventory
 * @property {string} uniqueId
 * @property {string} blueprint the item's blueprint id
 * @property {string} name readable name (the blueprint id when unknown)
 * @property {boolean} isChargeable usable items have charges
 * @property {number} charges assigning writes the charges to the save (integers only)
 * @property {boolean} locked `IsNonRemovable`; assigning toggles the lock
 */

/**
 * @typedef {object} EquipmentSlot
 * @property {string} name e.g. "Head", "Set #1 Primary", "Quickslot #2"
 * @property {string} itemType blueprint class of the items the slot takes, e.g. "BlueprintItemWeapon"
 * @property {boolean} readOnly augment slots only display their item
 * @property {string | null} itemRef UniqueId of the equipped item, null when empty
 * @property {EquippedItem | undefined} item the equipped item, when it is in the shared inventory
 * @property {string} label the item's name, "-" when empty, or a placeholder when the item is missing
 */

/**
 * @typedef {object} Equipment
 * @property {EquipmentSlot[]} slots the 12 named slots
 * @property {EquipmentSlot[]} augments
 * @property {{ index: number, active: boolean, primary: EquipmentSlot, secondary: EquipmentSlot }[]} weaponSets
 * @property {number | null} activeSetIndex index into `weaponSets`
 * @property {EquipmentSlot[]} quickSlots
 */

function body(game, unit) {
    if (game.unitType(unit) === UnitType.Starship) return undefined;
    return game.part(unit, PartType.Body);
}

/** Whether the unit has equipment slots (every unit with a body part except the starship). */
export function hasBody(game, unit) {
    return body(game, unit) !== undefined;
}

/**
 * Wraps an inventory item for display and editing.
 * @returns {EquippedItem}
 */
export function equippedItem(game, raw) {
    return {
        raw,
        uniqueId: raw.UniqueId,
        blueprint: raw.Blueprint,
        name: game.blueprints.name(raw.Blueprint),
        isChargeable: raw.$type === TYPE_USABLE,
        get charges() {
            return num(raw.Charges);
        },
        set charges(value) {
            if (!Number.isSafeInteger(value)) throw new RangeError('Charges must be a whole number.');
            raw.Charges = value;
        },
        get locked() {
            return raw.IsNonRemovable === true;
        },
        set locked(value) {
            raw.IsNonRemovable = Boolean(value);
        },
    };
}

/**
 * Finds an equipped item (negative inventory slot index) by its UniqueId.
 * @returns {EquippedItem | undefined}
 */
export function findEquipped(game, itemRef) {
    if (typeof itemRef !== 'string' || itemRef === '') return undefined;
    const raw = game.inventoryItems.find(item => item && item.UniqueId === itemRef && num(item.m_InventorySlotIndex) < 0);
    return raw ? equippedItem(game, raw) : undefined;
}

function slot(game, equipped, name, raw, itemType, readOnly = false) {
    const itemRef = typeof raw?.m_ItemRef === 'string' ? raw.m_ItemRef : null;
    const item = itemRef === null ? undefined : equipped.get(itemRef);
    let label = '-';
    if (item) label = item.name;
    else if (itemRef !== null) label = readOnly ? 'Item unavailable' : itemRef;
    return { name, itemType, readOnly, itemRef, item, label };
}

/**
 * The unit's equipment, or undefined when it has none (see `hasBody`).
 * @returns {Equipment | undefined}
 */
export function equipment(game, unit) {
    const part = body(game, unit);
    if (!part) return undefined;
    const doc = game.partyDoc;

    // One pass over the inventory instead of one search per slot.
    const equipped = new Map();
    for (const raw of game.inventoryItems) {
        if (!raw || num(raw.m_InventorySlotIndex) >= 0 || typeof raw.UniqueId !== 'string') continue;
        if (!equipped.has(raw.UniqueId)) equipped.set(raw.UniqueId, equippedItem(game, raw));
    }
    const make = (name, raw, itemType, readOnly) => slot(game, equipped, name, raw, itemType, readOnly);

    const slots = NAMED_SLOTS.map(([name, property, itemType]) => make(name, doc.get(part, property), itemType));

    const augments = [];
    for (const entry of doc.items(doc.get(part, 'Augments')?.m_Slots)) {
        const value = doc.get(entry, 'Value');
        if (!value) continue;
        const name = entry.Key === FORGE_WORLD_SLOT ? 'Forge World' : game.blueprints.name(entry.Key);
        augments.push(make(name, value, 'BlueprintItemAugment', true));
    }

    const sets = doc.items(part.m_HandsEquipmentSets);
    const current = part.m_CurrentHandsEquipmentSetIndex;
    const activeSetIndex = Number.isInteger(current) && current >= 0 && current < sets.length ? current : null;
    const weaponSets = sets.map((set, index) => ({
        index,
        active: index === activeSetIndex,
        primary: make(`Set #${index + 1} Primary`, doc.get(set, 'PrimaryHand'), 'BlueprintItemWeapon'),
        secondary: make(`Set #${index + 1} Secondary`, doc.get(set, 'SecondaryHand'), 'BlueprintItemShield'),
    }));

    const quickSlots = doc.items(part.m_QuickSlots)
        .map((raw, index) => make(`Quickslot #${index + 1}`, raw, 'BlueprintItemEquipmentUsable'));

    return { slots, augments, weaponSets, activeSetIndex, quickSlots };
}
