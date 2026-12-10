// Blueprint index: maps the GUIDs stored in a save to names and types.
//
// The data comes from `data/blueprints.json`, a slim extract of the game's own
// blueprint list produced by `tools/extract-gamedata.mjs`. Format:
//
//   {
//     "version": 1,
//     "types": ["BlueprintFeature", "BlueprintItemWeapon", ...],
//     "entries": [[guid, typeIndex, name, displayName], ...]
//   }
//
// `name` is the internal blueprint name (e.g. "ChainSword_Common"), `displayName`
// the readable one. A type is the game's blueprint class name without namespace.

/**
 * @typedef {object} Blueprint
 * @property {string} id 32 character lowercase GUID
 * @property {string} type blueprint class name, e.g. "BlueprintFeature"
 * @property {string} name internal name
 * @property {string} displayName readable name
 */

/** Stats items can be sorted by, highest first. */
export const ITEM_SORTS = [
    { id: 'damage', label: 'Damage' },
    { id: 'penetration', label: 'Penetration' },
    { id: 'range', label: 'Range' },
    { id: 'rateOfFire', label: 'Rate of fire' },
    { id: 'ammo', label: 'Ammo' },
    { id: 'armour', label: 'Armour' },
    { id: 'deflection', label: 'Deflection' },
    { id: 'block', label: 'Block chance' },
];

export class Blueprints {
    /** @param {{ types: string[], entries: Array<[string, number, string, string?]> }} [data] */
    constructor(data = { types: [], entries: [] }) {
        /** @type {Map<string, Blueprint>} */
        this.byId = new Map();
        /** @type {Map<string, Blueprint[]>} */
        this.byType = new Map(data.types.map(type => [type, []]));
        /** @type {Map<string, string>} */
        this.descriptions = new Map();
        /** @type {Map<string, Array<string | number>>} */
        this.itemStats = new Map();
        for (const [id, typeIndex, name, displayName] of data.entries) {
            const type = data.types[typeIndex];
            const blueprint = { id, type, name, displayName: displayName || name };
            this.byId.set(id, blueprint);
            this.byType.get(type).push(blueprint);
        }
    }

    static async load(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not load the blueprint index (${response.status}).`);
        return new Blueprints(await response.json());
    }

    /**
     * Loads the effect descriptions (`data/descriptions.json`, `{ entries: { guid: text } }`).
     * They are optional: without them `description()` returns ''.
     */
    async loadDescriptions(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not load the descriptions (${response.status}).`);
        this.descriptions = new Map(Object.entries((await response.json()).entries ?? {}));
    }

    /**
     * Loads the base item stats (`data/item-stats.json`, see `tools/extract-gamedata.mjs`).
     * They are optional: without them `stats()` returns no entries.
     */
    async loadItemStats(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not load the item stats (${response.status}).`);
        this.itemStats = new Map(Object.entries((await response.json()).entries ?? {}));
    }

    /**
     * Base stats of a weapon, armour or shield as written in its blueprint, before any
     * bonus from the wielder, as label and value pairs; empty when there are none.
     * @returns {Array<{ label: string, value: string }>}
     */
    stats(id) {
        const raw = typeof id === 'string' ? this.itemStats.get(id) : undefined;
        if (!raw) return [];
        const out = [];
        const add = (label, value) => out.push({ label, value: String(value) });
        if (raw[0] === 'w') {
            const [, twoHanded, damage, maxDamage, penetration, dodgePenetration, hitChance, recoil, range, ammo, rateOfFire] = raw;
            if (damage !== 0 || maxDamage !== 0) add('Damage', damage === maxDamage ? damage : `${damage}-${maxDamage}`);
            if (penetration !== 0) add('Penetration', `${penetration}%`);
            if (range > 0) add('Range', range === 1 ? 'Melee' : range);
            if (rateOfFire > 0) add('Rate of fire', rateOfFire);
            if (ammo > 0) add('Ammo', ammo);
            if (recoil !== 0) add('Recoil', recoil);
            if (hitChance !== 0) add('Hit chance', `${hitChance > 0 ? '+' : ''}${hitChance}%`);
            if (dodgePenetration !== 0) add('Dodge reduction', `${dodgePenetration}%`);
            add('Hands', twoHanded ? 'Two' : 'One');
        }
        else if (raw[0] === 'a') {
            const [, category, absorption, deflection] = raw;
            if (category) add('Class', category);
            add('Armour', `${absorption}%`);
            add('Deflection', deflection);
        }
        else if (raw[0] === 's') {
            add('Block chance', `${raw[1]}%`);
        }
        return out;
    }

    /**
     * One numeric stat of an item for sorting (see `ITEM_SORTS`), undefined when the
     * item does not have it. Damage is the maximum damage.
     */
    statValue(id, key) {
        const raw = typeof id === 'string' ? this.itemStats.get(id) : undefined;
        if (!raw) return undefined;
        if (raw[0] === 'w') {
            const index = { damage: 3, penetration: 4, range: 8, ammo: 9, rateOfFire: 10 }[key];
            return index === undefined || (key !== 'damage' && raw[index] <= 0) ? undefined : raw[index];
        }
        if (raw[0] === 'a') return { armour: raw[2], deflection: raw[3] }[key];
        if (raw[0] === 's') return key === 'block' ? raw[1] : undefined;
        return undefined;
    }

    /** The stats as one short line for dense lists, e.g. "14-20 dmg · 15% pen · rng 36 · RoF 1 · ammo 10 · 2H". */
    statsShort(id) {
        const raw = typeof id === 'string' ? this.itemStats.get(id) : undefined;
        if (!raw) return '';
        const out = [];
        if (raw[0] === 'w') {
            const [, twoHanded, damage, maxDamage, penetration, dodgePenetration, hitChance, recoil, range, ammo, rateOfFire] = raw;
            if (damage !== 0 || maxDamage !== 0) out.push(`${damage === maxDamage ? damage : `${damage}-${maxDamage}`} dmg`);
            if (penetration !== 0) out.push(`${penetration}% pen`);
            if (range > 0) out.push(range === 1 ? 'melee' : `rng ${range}`);
            if (rateOfFire > 0) out.push(`RoF ${rateOfFire}`);
            if (ammo > 0) out.push(`ammo ${ammo}`);
            if (recoil !== 0) out.push(`recoil ${recoil}`);
            if (hitChance !== 0) out.push(`${hitChance > 0 ? '+' : ''}${hitChance}% hit`);
            if (dodgePenetration !== 0) out.push(`${dodgePenetration}% dodge red.`);
            out.push(twoHanded ? '2H' : '1H');
        }
        else if (raw[0] === 'a') {
            if (raw[1]) out.push(raw[1]);
            out.push(`${raw[2]}% armour`, `defl. ${raw[3]}`);
        }
        else if (raw[0] === 's') {
            out.push(`${raw[1]}% block`);
        }
        return out.join(' · ');
    }

    /** The stats as one line of text, for searching and for pickers. */
    statsText(id) {
        return this.stats(id).map(stat => `${stat.label} ${stat.value}`).join(' · ');
    }

    /** Plain-text effect description of an item, feat, ability or buff; '' when there is none. */
    description(id) {
        return typeof id === 'string' ? this.descriptions.get(id) ?? '' : '';
    }

    get size() {
        return this.byId.size;
    }

    /** @returns {Blueprint | undefined} */
    get(id) {
        return typeof id === 'string' ? this.byId.get(id) : undefined;
    }

    has(id) {
        return this.byId.has(id);
    }

    /** Readable name for a blueprint id; falls back to the id itself. */
    name(id) {
        if (typeof id !== 'string' || id === '') return '';
        return this.byId.get(id)?.displayName ?? id;
    }

    /** Internal blueprint name, or '' when unknown. */
    originalName(id) {
        return this.byId.get(id)?.name ?? '';
    }

    typeOf(id) {
        return this.byId.get(id)?.type;
    }

    isType(id, ...types) {
        const type = this.typeOf(id);
        return type !== undefined && types.includes(type);
    }

    /** All blueprints of the given types, sorted by display name. @returns {Blueprint[]} */
    ofType(...types) {
        const result = types.flatMap(type => this.byType.get(type) ?? []);
        return result.sort((a, b) => a.displayName.localeCompare(b.displayName));
    }
}
