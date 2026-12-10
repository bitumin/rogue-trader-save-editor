#!/usr/bin/env node
// Builds data/blueprints.json from a Warhammer 40,000: Rogue Trader install.
//
// Dev-only tool, never loaded by the site. Node built-ins only.
//
//   node tools/extract-gamedata.mjs [gamePath] [--out <file>] [--no-localization] [--samples]
//
// gamePath is the macOS app bundle (default) or a Windows/Linux install root.
//
// Sources inside the install:
//   Bundles/cheatdata.json          every blueprint: Name, Guid, TypeFullName
//   <StreamingAssets>/Localization/enGB.json   string key -> English text
//   Bundles/blueprints-pack.bbp     binary blueprints (GUID table of contents + bodies)
//   Bundles/blueprint.assets        Unity bundle holding the shared string assets the
//                                   binary blueprints point at by index
//   <StreamingAssets>/Version.info  game version
//
// Output (consumed by src/data/blueprints.js):
//   {"version":1,"gameVersion":"...","types":[...],"entries":[[guid,typeIndex,name,displayName],...]}
//
// Display names: the readable name is derived from the internal name the same way
// the original editor did (BlueprintName.cs / StringExtensions.AsDisplayable). When
// the localized English name can be recovered from the binary blueprint pack it
// replaces the derived one. See "Localized names" below for how and how reliable.

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_GAME_PATH = '/Applications/Warhammer 40,000 Rogue Trader/WH40KRT.app';
const DEFAULT_OUT = join(REPO_ROOT, 'public', 'data', 'blueprints.json');

// ---------------------------------------------------------------------------
// Which blueprint types end up in the index, and how their names are resolved.
//
// derive:    'unit' | 'feature' | 'resource' | 'barks' | 'visualPreset' | undefined (plain)
//            mirrors the special cases of BlueprintName.Detect.
// localized: which layout rule recovers the English name from the binary blueprint
//            (see LocalizedNames.resolve); undefined = derived name only.
// ---------------------------------------------------------------------------
const FACT = { localized: 'triple' };
const ITEM = { localized: 'triple' };
/** @type {Record<string, { derive?: string, localized?: string }>} */
const KEPT_TYPES = {
    // Character build
    BlueprintFeature: { derive: 'feature', localized: 'triple' },
    BlueprintCareerPath: FACT,
    BlueprintAttributeAdvancement: FACT,
    BlueprintSkillAdvancement: FACT,
    BlueprintShipPostExpertise: FACT,
    BlueprintAbility: FACT,
    BlueprintActivatableAbility: FACT,
    BlueprintBuff: FACT,
    BlueprintSoulMark: FACT,
    BlueprintUnitFact: FACT,
    BlueprintMechanicEntityFact: {},
    BlueprintAbilityResource: { derive: 'resource' },
    BlueprintOriginPath: {},
    BlueprintProgression: {},
    BlueprintSelectionFeature: {},
    BlueprintSelectionShip: {},
    BlueprintSelectionDoll: {},
    BlueprintVoiceSelection: {},
    BlueprintPortraitSelection: {},
    BlueprintGenderSelection: {},
    BlueprintCharacterNameSelection: {},
    BlueprintRace: {},
    BlueprintRaceVisualPreset: { derive: 'visualPreset' },
    BlueprintAugmentSlot: {},
    // Units
    BlueprintUnit: { derive: 'unit', localized: 'unit' },
    BlueprintStarship: { localized: 'unit' },
    BlueprintPet: {},
    BlueprintPortrait: {},
    BlueprintUnitAsksList: { derive: 'barks', localized: 'voice' },
    BlueprintFaction: {},
    BlueprintCompanionStory: {},
    // Items
    BlueprintItem: ITEM,
    BlueprintItemWeapon: ITEM,
    BlueprintItemArmor: ITEM,
    BlueprintItemShield: ITEM,
    BlueprintItemEquipmentHead: ITEM,
    BlueprintItemEquipmentNeck: ITEM,
    BlueprintItemEquipmentRing: ITEM,
    BlueprintItemEquipmentGloves: ITEM,
    BlueprintItemEquipmentFeet: ITEM,
    BlueprintItemEquipmentShoulders: ITEM,
    BlueprintItemEquipmentUsable: ITEM,
    BlueprintItemEquipmentPetProtocol: ITEM,
    BlueprintItemAugment: ITEM,
    BlueprintItemMechadendrite: ITEM,
    BlueprintItemKey: ITEM,
    BlueprintItemNote: ITEM,
    BlueprintItemResourceMiner: ITEM,
    // Starship equipment
    BlueprintItemPlasmaDrives: ITEM,
    BlueprintItemVoidShieldGenerator: ITEM,
    BlueprintItemAugerArray: ITEM,
    BlueprintItemArmorPlating: ITEM,
    BlueprintItemLifeSustainer: ITEM,
    BlueprintItemArsenal: ITEM,
    BlueprintStarshipWeapon: ITEM,
    BlueprintStarshipAmmo: ITEM,
    BlueprintWeaponEnchantment: {},
    BlueprintEquipmentEnchantment: {},
    // Cargo, colonies, resources, reputation
    BlueprintCargo: ITEM,
    BlueprintResource: { derive: 'resource', localized: 'triple' },
    BlueprintColony: { localized: 'first' },
    BlueprintColonyProject: { localized: 'pair' },
    BlueprintColonyTrait: FACT,
    BlueprintVendorFaction: {},
    BlueprintSharedVendorTable: {},
    // Places
    BlueprintArea: { localized: 'first' },
    BlueprintAreaPart: { localized: 'first' },
    BlueprintPlanet: { localized: 'first' },
    BlueprintStarSystemMap: { localized: 'first' },
    BlueprintSectorMapPointStarSystem: { localized: 'first' },
    BlueprintAnomaly: {},
    // Story state
    BlueprintQuest: { localized: 'quest' },
    BlueprintQuestObjective: { localized: 'objective' },
    BlueprintQuestContract: { localized: 'quest' },
    // Only answers that shift a soul mark are kept (see the filter in main).
    BlueprintAnswer: { localized: 'text' },
    BlueprintCampaign: {},
    BlueprintDlc: { localized: 'title' },
    BlueprintDlcReward: {},
    BlueprintDlcRewardCampaignAdditionalContent: {},
};

// ---------------------------------------------------------------------------
// Derived display names (port of the C# fallbacks)
// ---------------------------------------------------------------------------

const isUpper = c => c !== c.toLowerCase() && c === c.toUpperCase();
const isLower = c => c !== c.toUpperCase() && c === c.toLowerCase();
const isDigit = c => c >= '0' && c <= '9';
const isLetter = c => /\p{L}/u.test(c);

/**
 * Port of StringExtensions.AsDisplayable: "ChainSword_Common" -> "Chain Sword Common".
 * @param {string} value
 */
export function asDisplayable(value) {
    if (!value) return value;
    const len = value.length;
    let out = isUpper(value[0]) ? value[0] : value[0].toUpperCase();
    for (let i = 1; i < len; i++) {
        const c = value[i];
        const cp = value[i - 1];
        if (c === '_') {
            out += ' ';
            continue;
        }
        if (c === 'd' && isDigit(cp) && i + 1 < len) {
            const cd = value[i + 1];
            if (isDigit(cd)) {
                out += c + cd;
                i++;
                continue;
            }
        }
        if (isUpper(c) && i + 1 < len && isLower(value[i + 1])) {
            out += ' ';
        } else if (isDigit(c) && isLetter(cp)) {
            out += ' ';
        }
        out += c;
    }
    return out;
}

/** BlueprintName.Transform with suffixes only (the C# prefix path is never used). */
function stripSuffix(name, suffixes) {
    if (!name) return name;
    for (const suffix of suffixes) {
        if (name.toLowerCase().endsWith(suffix.toLowerCase())) {
            name = name.slice(0, name.length - suffix.length);
            break;
        }
    }
    return asDisplayable(name);
}

/**
 * Port of BlueprintName.Detect for Rogue Trader. (Rogue Trader blueprint types have
 * no item category in the original, so BlueprintItemName.Detect never ran for them;
 * items go through AsDisplayable like everything else.)
 * @param {string | undefined} rule
 * @param {string} name
 */
export function deriveDisplayName(rule, name) {
    let display;
    switch (rule) {
        case 'unit': display = stripSuffix(name, ['Army', 'Companion']); break;
        case 'feature': display = stripSuffix(name, ['Feature']); break;
        case 'resource': display = stripSuffix(name, ['Resource']); break;
        case 'barks': display = stripSuffix(name, ['Barks']); break;
        case 'visualPreset':
            display = asDisplayable(name).split(' ').filter(p => p !== '' && p !== 'Visual' && p !== 'Preset').join(' ');
            break;
        default: display = asDisplayable(name);
    }
    // Tidy up what the C# left to the UI: doubled/trailing spaces from "_ " and "__".
    display = (display ?? '').replace(/\s+/g, ' ').trim();
    return display || name;
}

/** "Kingmaker.Blueprints.Items.Weapons.BlueprintItemWeapon, Code, Version=..." -> "BlueprintItemWeapon" */
export function typeNameOf(typeFullName) {
    let full = typeFullName;
    const generic = full.indexOf('`');
    // Generic: "Ns.Outer`1[[Ns.Arg, Asm]], Asm" -> keep the outer class name, drop the arguments.
    if (generic >= 0) full = full.slice(0, generic);
    const comma = full.indexOf(',');
    if (comma >= 0) full = full.slice(0, comma);
    return full.slice(full.lastIndexOf('.') + 1).trim();
}

// ---------------------------------------------------------------------------
// Localized names
//
// blueprints-pack.bbp: uint32 count, then count x (16 byte GUID in .NET byte order,
// uint32 offset), then the blueprint bodies. A body is:
//   16 byte type id, string prototype GUID, int32 n + n overridden field names,
//   int32 component count, components..., the blueprint's own fields (base class
//   first), string name, string guid.
// There is no field table, so own fields cannot be addressed without the game's class
// layouts. What can be recognised is a localized string: a 7-bit length prefixed key
// ("" or a 36 character GUID that is a key of enGB.json) followed by an int32 index
// (-1 = none) into the BlueprintReferencedAssets list stored in blueprint.assets;
// a non-negative index points at a SharedStringAsset whose own key is in enGB.json.
// The rules below look for the layout around the display name of the types we keep:
//   triple:    name string, description string, icon reference (facts, items)
//   unit:      unit type reference, name asset index, gender, size
//   first:     leading plain string, then the name (types without components)
//   pair:      name and description as consecutive shared strings (colony projects)
//   quest:     description directly followed by the title
//   objective, title, voice, text: first string whose key is stored inline
// Anything that does not match, or whose text does not look like a name, keeps the
// derived name.
// ---------------------------------------------------------------------------

/** LZ4 block decompression. */
function lz4Decompress(src, uncompressedSize) {
    const dst = Buffer.allocUnsafe(uncompressedSize);
    let s = 0;
    let d = 0;
    while (s < src.length) {
        const token = src[s++];
        let literals = token >> 4;
        if (literals === 15) {
            let b;
            do { b = src[s++]; literals += b; } while (b === 255);
        }
        src.copy(dst, d, s, s + literals);
        s += literals;
        d += literals;
        if (s >= src.length) break;
        const offset = src[s] | (src[s + 1] << 8);
        s += 2;
        let length = token & 15;
        if (length === 15) {
            let b;
            do { b = src[s++]; length += b; } while (b === 255);
        }
        length += 4;
        let m = d - offset;
        if (offset >= length) {
            dst.copy(dst, d, m, m + length);
            d += length;
        } else {
            for (let i = 0; i < length; i++) dst[d++] = dst[m++];
        }
    }
    if (d !== uncompressedSize) throw new Error(`LZ4: expected ${uncompressedSize} bytes, got ${d}`);
    return dst;
}

function decompressBlock(data, uncompressedSize, flags) {
    const compression = flags & 0x3f;
    if (compression === 0) return data;
    if (compression === 2 || compression === 3) return lz4Decompress(data, uncompressedSize);
    throw new Error(`Unsupported Unity bundle compression ${compression}`);
}

/**
 * Reads the first file (the serialized asset file) out of a UnityFS bundle.
 * @param {string} path
 * @returns {Buffer}
 */
function readUnityBundleMainFile(path) {
    const fd = openSync(path, 'r');
    try {
        const head = Buffer.alloc(1024);
        readSync(fd, head, 0, head.length, 0);
        let p = 0;
        const cstr = () => {
            const end = head.indexOf(0, p);
            const text = head.toString('latin1', p, end);
            p = end + 1;
            return text;
        };
        if (cstr() !== 'UnityFS') throw new Error('not a UnityFS bundle');
        const version = head.readUInt32BE(p); p += 4;
        cstr();
        cstr();
        p += 8; // total size
        const compressedInfoSize = head.readUInt32BE(p);
        const uncompressedInfoSize = head.readUInt32BE(p + 4);
        const flags = head.readUInt32BE(p + 8);
        p += 12;
        if (version >= 7) p = (p + 15) & ~15;
        if (flags & 0x80) throw new Error('bundle with block info at the end is not supported');
        const rawInfo = Buffer.alloc(compressedInfoSize);
        readSync(fd, rawInfo, 0, compressedInfoSize, p);
        p += compressedInfoSize;
        if (flags & 0x200) p = (p + 15) & ~15;
        const info = decompressBlock(rawInfo, uncompressedInfoSize, flags);

        let q = 16; // hash
        const blockCount = info.readInt32BE(q); q += 4;
        const blocks = [];
        let uncompressedOffset = 0;
        let fileOffset = p;
        for (let i = 0; i < blockCount; i++) {
            const uncompressedSize = info.readUInt32BE(q);
            const compressedSize = info.readUInt32BE(q + 4);
            const blockFlags = info.readUInt16BE(q + 8);
            q += 10;
            blocks.push({ uncompressedSize, compressedSize, blockFlags, uncompressedOffset, fileOffset });
            uncompressedOffset += uncompressedSize;
            fileOffset += compressedSize;
        }
        const nodeCount = info.readInt32BE(q); q += 4;
        if (nodeCount < 1) throw new Error('bundle has no files');
        const offset = Number(info.readBigInt64BE(q));
        const size = Number(info.readBigInt64BE(q + 8));

        const out = Buffer.allocUnsafe(size);
        for (const block of blocks) {
            const blockEnd = block.uncompressedOffset + block.uncompressedSize;
            if (blockEnd <= offset || block.uncompressedOffset >= offset + size) continue;
            const raw = Buffer.allocUnsafe(block.compressedSize);
            readSync(fd, raw, 0, block.compressedSize, block.fileOffset);
            const data = decompressBlock(raw, block.uncompressedSize, block.blockFlags);
            const from = Math.max(offset, block.uncompressedOffset);
            const to = Math.min(offset + size, blockEnd);
            data.copy(out, from - offset, from - block.uncompressedOffset, to - block.uncompressedOffset);
        }
        return out;
    } finally {
        closeSync(fd);
    }
}

/**
 * Parses the Unity serialized file of blueprint.assets and returns, for every entry
 * of the BlueprintReferencedAssets list (the indices used by blueprints-pack.bbp),
 * the localization key when the entry is a SharedStringAsset, else undefined.
 * @param {Buffer} file
 * @returns {(string | undefined)[]}
 */
function readReferencedAssetKeys(file) {
    const version = file.readUInt32BE(8);
    if (version < 22) throw new Error(`unsupported serialized file version ${version}`);
    const dataOffset = Number(file.readBigInt64BE(32));
    if (file[40] !== 0) throw new Error('big endian serialized files are not supported');
    let p = 48;
    const cstr = () => {
        const end = file.indexOf(0, p);
        const text = file.toString('latin1', p, end);
        p = end + 1;
        return text;
    };
    const i32 = () => { const v = file.readInt32LE(p); p += 4; return v; };
    cstr(); // unity version
    i32(); // platform
    const hasTypeTree = file[p++] !== 0;
    if (!hasTypeTree) throw new Error('bundle has no type trees');

    // Types: find the two MonoBehaviour layouts we need by their field names.
    const typeCount = i32();
    let sharedStringType = -1;
    let referencedAssetsType = -1;
    for (let t = 0; t < typeCount; t++) {
        const classId = i32();
        p += 1; // stripped
        const scriptTypeIndex = file.readInt16LE(p); p += 2;
        if (classId === 114 || classId < 0 || scriptTypeIndex >= 0 && classId === 114) p += 16; // script id
        p += 16; // type hash
        const nodeCount = i32();
        const stringSize = i32();
        const nodesStart = p;
        const strings = file.subarray(p + nodeCount * 32, p + nodeCount * 32 + stringSize);
        p += nodeCount * 32 + stringSize;
        const text = offset => {
            if (offset & 0x80000000) return '';
            return strings.toString('latin1', offset, strings.indexOf(0, offset));
        };
        const fields = [];
        for (let n = 0; n < nodeCount; n++) {
            const node = nodesStart + n * 32;
            fields.push(`${file[node + 2]}:${text(file.readUInt32LE(node + 4))} ${text(file.readUInt32LE(node + 8))}`);
        }
        if (classId === 114) {
            const own = fields.filter(f => f.startsWith('1:')).slice(4); // after the MonoBehaviour base fields
            if (own.length === 1 && own[0] === '1:LocalizedString String') sharedStringType = t;
            if (own.length === 1 && own[0] === '1:Entry m_Entries') referencedAssetsType = t;
        }
        const dependencies = i32();
        p += dependencies * 4;
    }
    if (sharedStringType < 0 || referencedAssetsType < 0) {
        throw new Error('SharedStringAsset / BlueprintReferencedAssets layouts not found');
    }

    const alignedString = at => {
        const length = file.readInt32LE(at);
        return [file.toString('utf8', at + 4, at + 4 + length), (at + 4 + length + 3) & ~3];
    };
    // MonoBehaviour base: m_GameObject (12), m_Enabled (1, aligned to 4), m_Script (12), m_Name.
    const BASE = 28;

    const objectCount = i32();
    /** @type {Map<bigint, string>} */
    const sharedKeys = new Map();
    let referenced = -1;
    for (let i = 0; i < objectCount; i++) {
        p = (p + 3) & ~3;
        const pathId = file.readBigInt64LE(p);
        const start = Number(file.readBigInt64LE(p + 8)) + dataOffset;
        const typeId = file.readInt32LE(p + 20);
        p += 24;
        if (typeId === sharedStringType) {
            const [, afterName] = alignedString(start + BASE);
            const [key] = alignedString(afterName);
            sharedKeys.set(pathId, key);
        } else if (typeId === referencedAssetsType) {
            referenced = start;
        }
    }
    if (referenced < 0) throw new Error('BlueprintReferencedAssets object not found');

    let [, at] = alignedString(referenced + BASE);
    const entryCount = file.readInt32LE(at); at += 4;
    const keys = new Array(entryCount);
    for (let i = 0; i < entryCount; i++) {
        [, at] = alignedString(at); // AssetId
        at += 8; // FileId
        const fileId = file.readInt32LE(at);
        const pathId = file.readBigInt64LE(at + 4);
        at += 12;
        keys[i] = fileId === 0 ? sharedKeys.get(pathId) : undefined;
    }
    return keys;
}

/** Removes glossary/formatting markup from a localized string. */
export function cleanText(text) {
    return text
        .replace(/\{\/?[a-z]+(\|[^}]*)?\}/gi, '') // {g|Encyclopedia:X}text{/g}, {n}..{/n}, {uip|..}
        .replace(/<\/?[a-z][^>]*>/gi, '') // <b>, <i>, <color=...>, <indent=5%>
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * A zero byte followed by a small int32 one byte off ("00 | 00 05 00 00") reads as an empty
 * key plus asset index 0x0500. Indices with a zero low byte are therefore only trusted when
 * something else confirms them.
 */
const misalignedLooking = index => index >= 0 && (index & 0xff) === 0;

const COMPONENT_NAME = /\$[A-Za-z0-9_`]+\$[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

export class LocalizedNames {
    /**
     * @param {string} bundlesDir
     * @param {Record<string, { Text: string }>} strings enGB.json strings
     */
    constructor(bundlesDir, strings) {
        this.strings = strings;
        this.pack = readFileSync(join(bundlesDir, 'blueprints-pack.bbp'));
        this.assetKeys = readReferencedAssetKeys(readUnityBundleMainFile(join(bundlesDir, 'blueprint.assets')));

        const count = this.pack.readUInt32LE(0);
        /** @type {Map<string, number>} */
        this.offsets = new Map();
        const sorted = new Uint32Array(count);
        for (let i = 0; i < count; i++) {
            const at = 4 + i * 20;
            const h = this.pack.toString('hex', at, at + 16);
            // .NET Guid.ToByteArray(): first three groups little endian.
            const guid = h.slice(6, 8) + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2)
                + h.slice(10, 12) + h.slice(8, 10) + h.slice(14, 16) + h.slice(12, 14) + h.slice(16);
            const offset = this.pack.readUInt32LE(at + 16);
            this.offsets.set(guid, offset);
            sorted[i] = offset;
        }
        sorted.sort();
        /** @type {Map<number, number>} */
        this.ends = new Map();
        for (let i = 0; i < count; i++) this.ends.set(sorted[i], i + 1 < count ? sorted[i + 1] : this.pack.length);
    }

    /** @returns {Buffer | undefined} */
    body(guid) {
        const offset = this.offsets.get(guid);
        return offset === undefined ? undefined : this.pack.subarray(offset, this.ends.get(offset));
    }

    /** Shared string key for an asset index, undefined when the index is not a shared string. */
    sharedKey(index) {
        return index >= 0 && index < this.assetKeys.length ? this.assetKeys[index] : undefined;
    }

    /**
     * Tries to read a localized string at `at`.
     * @returns {{ key: string, next: number, index: number } | undefined} key '' = empty string;
     *   index = shared string asset index, -1 when the key is stored inline or the string is empty
     */
    localizedString(b, at) {
        if (at + 5 > b.length) return undefined;
        let keyed;
        let ref = at + 1;
        if (b[at] === 36) {
            if (at + 41 > b.length || b[at + 9] !== 45 || b[at + 14] !== 45 || b[at + 19] !== 45 || b[at + 24] !== 45) return undefined;
            keyed = b.toString('latin1', at + 1, at + 37);
            ref = at + 37;
        } else if (b[at] !== 0) {
            return undefined;
        }
        const index = b.readInt32LE(ref);
        if (index === -1) return { key: keyed ?? '', next: ref + 4, index };
        const shared = this.sharedKey(index);
        return shared === undefined ? undefined : { key: shared, next: ref + 4, index };
    }

    /** True when the int32 at `at` is -1 or the index of a non-string asset (icon). */
    assetReference(b, at) {
        if (at + 4 > b.length) return false;
        const index = b.readInt32LE(at);
        return index === -1 || index >= 0 && index < this.assetKeys.length && this.assetKeys[index] === undefined;
    }

    /** Parses the body header. @returns {{ components: number, headerEnd: number, fieldsStart: number }} */
    header(b) {
        let p = 16;
        const skipString = () => {
            let length = 0;
            let shift = 0;
            let byte;
            do { byte = b[p++]; length |= (byte & 0x7f) << shift; shift += 7; } while (byte & 0x80);
            p += length;
        };
        skipString(); // prototype guid
        const overrides = b.readInt32LE(p); p += 4;
        for (let i = 0; i < overrides; i++) skipString();
        const components = b.readInt32LE(p); p += 4;
        let fieldsStart = p;
        if (components > 0) {
            // Own fields follow the last component; components are named "$Type$<dashed guid>".
            const text = b.toString('latin1', p);
            COMPONENT_NAME.lastIndex = 0;
            let match;
            while ((match = COMPONENT_NAME.exec(text))) fieldsStart = p + match.index + match[0].length;
        }
        return { components, headerEnd: p, fieldsStart };
    }

    /** Text for a key when it reads like a name, else undefined. */
    nameText(key, maxLength = 80) {
        const raw = this.strings[key]?.Text;
        if (!raw) return undefined;
        const text = cleanText(raw);
        // Names are short single lines without glossary links or formatting.
        if (text === '' || text.length > maxLength || /[\n\r{<]/.test(raw.trim())) return undefined;
        return text;
    }

    /** name string, description string, icon reference. */
    triple(b) {
        const { fieldsStart } = this.header(b);
        for (let i = fieldsStart; i < b.length - 9; i++) {
            const name = this.localizedString(b, i);
            if (!name) continue;
            const description = this.localizedString(b, name.next);
            if (!description || !this.assetReference(b, description.next)) continue;
            if (misalignedLooking(name.index) && description.index !== name.index + 1) continue;
            // First structural match decides, also when the name is empty.
            return name.key === '' ? undefined : this.nameText(name.key);
        }
        return undefined;
    }

    /**
     * Raw description text of a fact or item (the second string of the `triple` layout),
     * undefined when the blueprint has none.
     * @param {string} guid
     */
    description(guid) {
        const b = this.body(guid);
        if (!b || b.length < 26) return undefined;
        try {
            const { fieldsStart } = this.header(b);
            for (let i = fieldsStart; i < b.length - 9; i++) {
                const name = this.localizedString(b, i);
                if (!name) continue;
                const description = this.localizedString(b, name.next);
                if (!description || !this.assetReference(b, description.next)) continue;
                if (misalignedLooking(name.index) && description.index !== name.index + 1) continue;
                return description.key === '' ? undefined : this.strings[description.key]?.Text || undefined;
            }
        } catch {
            // Truncated or unexpected body: no description.
        }
        return undefined;
    }

    /** unit type reference (guid string or empty), name asset index, gender (0/1), size (0..12). */
    unit(b) {
        const { fieldsStart } = this.header(b);
        const isHex = at => {
            for (let i = at; i < at + 32; i++) {
                const c = b[i];
                if (!(c >= 48 && c <= 57 || c >= 97 && c <= 102)) return false;
            }
            return true;
        };
        /** @returns {string | undefined} undefined = no match, '' = matched but unnamed/implausible */
        const nameAt = at => {
            if (at + 12 > b.length) return undefined;
            const index = b.readInt32LE(at);
            const key = this.sharedKey(index);
            const gender = b.readInt32LE(at + 4);
            const size = b.readInt32LE(at + 8);
            // Size 0 ("Fine") is not used by real units; excluding it avoids runs of zeros.
            if (key === undefined && index !== -1 || misalignedLooking(index) || gender < 0 || gender > 1 || size < 1 || size > 12) return undefined;
            return key === undefined ? '' : this.nameText(key, 60) ?? '';
        };
        // The name sits near the start of the own fields, so the first match wins.
        for (let i = fieldsStart; i < b.length - 13; i++) {
            let at;
            if (b[i] === 0) at = i + 1;
            else if (b[i] === 32 && i + 45 <= b.length && isHex(i + 1)) at = i + 33;
            else continue;
            const name = nameAt(at);
            if (name !== undefined) return name || undefined;
        }
        return undefined;
    }

    /** Leading string (usually empty), then the name; only for blueprints without components. */
    first(b) {
        const { components, headerEnd } = this.header(b);
        if (components !== 0) return undefined;
        const length = b[headerEnd];
        if (length & 0x80) return undefined;
        const name = this.localizedString(b, headerEnd + 1 + length);
        return name && name.key !== '' ? this.nameText(name.key) : undefined;
    }

    /** Name and description stored as consecutive shared strings (colony projects). */
    pair(b) {
        const { headerEnd } = this.header(b);
        for (let i = headerEnd; i < b.length - 10; i++) {
            if (b[i] !== 0) continue;
            const name = this.localizedString(b, i);
            if (!name || name.index < 0) continue;
            const description = this.localizedString(b, name.next);
            if (!description || description.index !== name.index + 1) continue;
            const text = this.nameText(name.key);
            if (text) return text;
        }
        return undefined;
    }

    /** Description directly followed by the title (quests, contracts). */
    quest(b) {
        const { components, headerEnd, fieldsStart } = this.header(b);
        for (let i = components === 0 ? headerEnd : fieldsStart; i < b.length - 10; i++) {
            const description = this.localizedString(b, i);
            if (!description || description.key === '') continue;
            const title = this.localizedString(b, description.next);
            if (!title || title.key === '') continue;
            const inline = description.index === -1 && title.index === -1;
            if (!inline && (description.index !== title.index + 1 || title.index < 256)) continue;
            if (this.strings[description.key] === undefined) continue;
            return this.nameText(title.key, 100);
        }
        return undefined;
    }

    /**
     * First localized string whose key is stored inline (unambiguous to recognise).
     * @param {Buffer} b
     * @param {{ maxLength?: number, cut?: number, tail?: number }} [options] cut: shorten longer
     *   text instead of rejecting it; tail: only look at the last `tail` bytes
     */
    inlineKey(b, { maxLength = 80, cut, tail } = {}) {
        const { headerEnd } = this.header(b);
        for (let i = tail ? Math.max(headerEnd, b.length - tail) : headerEnd; i < b.length - 41; i++) {
            if (b[i] !== 36) continue;
            const found = this.localizedString(b, i);
            if (!found || found.index !== -1) continue;
            const raw = this.strings[found.key]?.Text;
            if (raw === undefined) continue;
            if (cut === undefined) return this.nameText(found.key, maxLength);
            const text = cleanText(raw);
            if (text === '') return undefined;
            return text.length > cut ? `${text.slice(0, cut - 1).trimEnd()}\u2026` : text;
        }
        return undefined;
    }

    /**
     * Whether a BlueprintAnswer shifts a soul mark (only those can show up as the source of
     * an alignment change). The answer's fields end with: int32 direction, int32 value,
     * int32 0, one zero byte, description string; then the name and guid strings.
     * @returns {boolean | undefined} undefined when the layout is not recognised
     */
    answerShiftsSoulMark(guid) {
        const b = this.body(guid);
        if (!b || b.length < 80) return undefined;
        const guidAt = b.length - 33;
        if (b[guidAt] !== 32) return undefined;
        // The name string ends right before the guid; find its length prefix.
        let end = -1;
        for (let length = 1; length < 128 && guidAt - length - 1 > 25; length++) {
            if (b[guidAt - length - 1] === length) { end = guidAt - length - 1; break; }
        }
        if (end < 0) return undefined;
        let description = end - 5;
        const inline = end - 41;
        if (inline > 25 && b[inline] === 36 && b[inline + 9] === 45 && b[inline + 14] === 45) description = inline;
        else if (b[description] !== 0) return undefined;
        if (description - 13 < 25 || b[description - 1] !== 0 || b.readInt32LE(description - 5) !== 0) return undefined;
        const direction = b.readInt32LE(description - 13);
        const value = b.readInt32LE(description - 9);
        if (direction < 0 || direction > 8 || value < -1000 || value > 1000) return undefined;
        return direction !== 0 || value !== 0;
    }

    /**
     * @param {string} guid
     * @param {string | undefined} rule
     * @returns {string | undefined}
     */
    resolve(guid, rule) {
        if (!rule) return undefined;
        const b = this.body(guid);
        if (!b || b.length < 26) return undefined;
        try {
            if (rule === 'triple') return this.triple(b);
            if (rule === 'unit') return this.unit(b);
            if (rule === 'first') return this.first(b);
            if (rule === 'pair') return this.pair(b);
            if (rule === 'quest') return this.quest(b);
            if (rule === 'objective') return this.inlineKey(b, { cut: 100 });
            if (rule === 'title') return this.inlineKey(b);
            if (rule === 'voice') return this.inlineKey(b, { tail: 200 });
            if (rule === 'text') return this.inlineKey(b, { cut: 72 });
        } catch {
            // Truncated or unexpected body: keep the derived name.
        }
        return undefined;
    }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/** Locates the data folders of a macOS app bundle or a Windows/Linux install root. */
export function resolveGamePaths(gamePath) {
    const roots = [gamePath, join(gamePath, 'WH40KRT.app')];
    const streaming = [
        ['Contents', 'Resources', 'Data', 'StreamingAssets'],
        ['WH40KRT_Data', 'StreamingAssets'],
    ];
    for (const root of roots) {
        const bundles = join(root, 'Bundles');
        if (!existsSync(join(bundles, 'cheatdata.json'))) continue;
        for (const parts of streaming) {
            const streamingAssets = join(root, ...parts);
            if (existsSync(join(streamingAssets, 'Localization', 'enGB.json'))) {
                return { root, bundles, streamingAssets };
            }
        }
        return { root, bundles, streamingAssets: undefined };
    }
    throw new Error(`No Rogue Trader install found at "${gamePath}" (expected Bundles/cheatdata.json).`);
}

function readGameVersion(paths) {
    try {
        // "2026-Dec-08 10:39 <commit> 1.7.0.2265 release/..."
        const info = readFileSync(join(paths.streamingAssets, 'Version.info'), 'utf8');
        const version = info.split(/\s+/).find(part => /^\d+\.\d+(\.\d+)*$/.test(part));
        if (version) return version;
    } catch {
        // fall through
    }
    try {
        const plist = readFileSync(join(paths.root, 'Contents', 'Info.plist'), 'utf8');
        return /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1];
    } catch {
        return undefined;
    }
}

/**
 * A description as plain text. Glossary links keep their text, formatting tags go,
 * line breaks stay. Values the game computes at runtime become bracketed
 * placeholders: `{uip|Wounds|<guid>}` -> "[Wounds]", `{unit_stat|WarhammerWillpower|bonus}`
 * -> "[Willpower bonus]".
 * @param {string} text
 */
export function cleanDescription(text) {
    const words = value => value.replace(/^(Warhammer|Skill|Save)/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    return text
        .replace(/\{unit_stat\|([^|}]*)(?:\|([^}]*))?\}/gi, (_, stat, kind) => `[${words(stat)}${kind ? ` ${kind}` : ''}]`)
        .replace(/\{uip\|([^|}]*)[^}]*\}/gi, (_, name) => `[${words(name)}]`)
        .replace(/\{\/?[a-z_]+(\|[^}]*)?\}/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?[a-z][^>]*>/gi, '')
        .split(/\r?\n/)
        .map(line => line.replace(/\s+/g, ' ').trim())
        .filter(line => line !== '')
        .join('\n');
}

function parseArgs(argv) {
    const options = { gamePath: DEFAULT_GAME_PATH, out: DEFAULT_OUT, localization: true, samples: false };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--out') options.out = resolve(argv[++i]);
        else if (arg === '--no-localization') options.localization = false;
        else if (arg === '--samples') options.samples = true;
        else if (arg === '--help' || arg === '-h') options.help = true;
        else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
        else options.gamePath = resolve(arg);
    }
    return options;
}

// --- Item stats ---------------------------------------------------------------
// The serializer writes a blueprint's own fields last, in declaration order, then its
// name. For weapons that tail is: IsTwoHanded (1 byte), nine int32 (WarhammerDamage,
// WarhammerMaxDamage, WarhammerPenetration, DodgePenetration, AdditionalHitChance,
// WarhammerRecoil, WarhammerMaxDistance, WarhammerMaxAmmo, RateOfFire), m_Enchantments
// (int32 count + guids), m_DamageType (4), m_IsNatural (1), m_DamageStatBonusFactor (4).
// A guid reference is a length-prefixed string of 32 hex characters.

function isGuidAt(body, at) {
    if (at < 0 || body[at] !== 0x20 || at + 33 > body.length) return false;
    for (let i = at + 1; i < at + 33; i++) {
        const c = body[i];
        if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 102))) return false;
    }
    return true;
}

/** Offset of the trailing `[length]name` string of a blueprint body, or -1. */
function trailingNameAt(body, name) {
    const at = body.lastIndexOf(Buffer.from(name, 'latin1'));
    return at > 0 && body[at - 1] === name.length ? at - 1 : -1;
}

/** Start (the int32 count) of a guid array that ends at `end`, or -1. */
function guidArrayBefore(body, end) {
    for (let count = 0; count < 40; count++) {
        const start = end - 33 * count - 4;
        if (start < 0) break;
        if (body.readInt32LE(start) !== count) continue;
        let valid = true;
        for (let i = 0; i < count && valid; i++) valid = isGuidAt(body, start + 4 + 33 * i);
        if (valid) return start;
    }
    return -1;
}

/**
 * Base numeric stats of an item blueprint as a compact array, undefined when the body
 * does not look as expected:
 *   weapon  ['w', twoHanded(0|1), damage, maxDamage, penetration, dodgePenetration, hitChance, recoil, range, ammo, rateOfFire]
 *   armour  ['a', category, absorption, deflection]
 *   shield  ['s', blockChance]
 * @param {(guid: string) => Buffer | undefined} bodyOf used to read the armour type
 */
export function itemStats(type, body, name, bodyOf) {
    if (!body) return undefined;
    const end = trailingNameAt(body, name);
    if (end < 0) return undefined;
    if (type === 'BlueprintItemWeapon') {
        const tail = end - 9;
        const enchantments = guidArrayBefore(body, tail);
        if (enchantments < 37) return undefined;
        const at = enchantments - 36;
        if (body[at - 1] > 1 || body[tail + 4] > 1) return undefined;
        const values = Array.from({ length: 9 }, (_, i) => body.readInt32LE(at + 4 * i));
        if (values.some(value => value < -1000 || value > 100000)) return undefined;
        return ['w', body[at - 1], ...values];
    }
    if (type === 'BlueprintItemArmor') {
        const enchantments = guidArrayBefore(body, end);
        if (enchantments < 0) return undefined;
        // m_Type is the last blueprint reference before the visual parameters.
        for (let at = enchantments - 43; at >= 0; at--) {
            if (!isGuidAt(body, at)) continue;
            const values = at + 33;
            if (body[values] > 1 || body[values + 5] > 1) return undefined;
            const absorption = body.readInt32LE(values + 1);
            const deflection = body.readInt32LE(values + 6);
            if (absorption < 0 || absorption > 1000 || deflection < 0 || deflection > 1000) return undefined;
            const typeBody = bodyOf(body.toString('latin1', at + 1, at + 33));
            const category = typeBody ? /(Light|Medium|Heavy|Power)Armour_ArmorType/.exec(typeBody.toString('latin1'))?.[1] ?? '' : '';
            return ['a', category, absorption, deflection];
        }
        return undefined;
    }
    if (type === 'BlueprintItemShield') {
        const enchantments = guidArrayBefore(body, end);
        if (enchantments < 38 || body[enchantments - 1] > 1 || !isGuidAt(body, enchantments - 34)) return undefined;
        const blockChance = body.readInt32LE(enchantments - 38);
        return blockChance >= 0 && blockChance <= 100 ? ['s', blockChance] : undefined;
    }
    return undefined;
}


function main() {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
        console.log('Usage: node tools/extract-gamedata.mjs [gamePath] [--out <file>] [--no-localization] [--samples]');
        return;
    }
    const paths = resolveGamePaths(options.gamePath);
    console.log(`Game: ${paths.root}`);
    const gameVersion = paths.streamingAssets ? readGameVersion(paths) : undefined;
    console.log(`Version: ${gameVersion ?? 'unknown'}`);

    /** @type {{ Name: string, Guid: string, TypeFullName: string }[]} */
    const all = JSON.parse(readFileSync(join(paths.bundles, 'cheatdata.json'), 'utf8')).Entries;
    console.log(`cheatdata.json: ${all.length} blueprints`);

    /** @type {LocalizedNames | undefined} */
    let localized;
    if (options.localization) {
        try {
            if (!paths.streamingAssets) throw new Error('Localization/enGB.json not found');
            const strings = JSON.parse(readFileSync(join(paths.streamingAssets, 'Localization', 'enGB.json'), 'utf8')).strings;
            localized = new LocalizedNames(paths.bundles, strings);
            const shared = localized.assetKeys.filter(key => key !== undefined).length;
            console.log(`Localization: ${Object.keys(strings).length} strings, ${localized.offsets.size} packed blueprints, ${shared} shared strings`);
        } catch (error) {
            console.warn(`Localized names unavailable (${error.message}); using derived names only.`); if (process.env.DEBUG) console.warn(error.stack);
        }
    }

    const types = Object.keys(KEPT_TYPES);
    const typeIndex = new Map(types.map((type, index) => [type, index]));
    const stats = types.map(() => ({ count: 0, localized: 0 }));
    /** @type {[string, number, string, string][]} */
    const entries = [];
    const seen = new Set();
    for (const { Name, Guid, TypeFullName } of all) {
        const index = typeIndex.get(typeNameOf(TypeFullName));
        if (index === undefined) continue;
        const guid = Guid.toLowerCase();
        if (!/^[0-9a-f]{32}$/.test(guid) || seen.has(guid)) continue;
        seen.add(guid);
        const rules = KEPT_TYPES[types[index]];
        // ~22k dialogue answers; only the ones that shift a soul mark can be referenced by
        // the alignment history. Without the blueprint pack we cannot tell, so keep all.
        if (types[index] === 'BlueprintAnswer' && localized?.answerShiftsSoulMark(guid) === false) continue;
        const derived = deriveDisplayName(rules.derive, Name);
        const real = localized?.resolve(guid, rules.localized);
        stats[index].count++;
        if (real) stats[index].localized++;
        entries.push([guid, index, Name, real ?? derived]);
    }
    entries.sort((a, b) => a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || (a[0] < b[0] ? -1 : 1));

    console.log('\nType                                         count  localized');
    types.forEach((type, index) => {
        console.log(`${type.padEnd(44)} ${String(stats[index].count).padStart(5)}  ${String(stats[index].localized).padStart(9)}`);
    });
    const localizedTotal = stats.reduce((sum, s) => sum + s.localized, 0);
    console.log(`${'Total'.padEnd(44)} ${String(entries.length).padStart(5)}  ${String(localizedTotal).padStart(9)}`);

    // Effect descriptions of facts and items, as plain text keyed by guid.
    if (localized) {
        const described = [];
        for (const [guid, index] of entries) {
            if (KEPT_TYPES[types[index]].localized !== 'triple') continue;
            const raw = localized.description(guid);
            const text = raw ? cleanDescription(raw) : '';
            if (text !== '') described.push(`${JSON.stringify(guid)}:${JSON.stringify(text)}`);
        }
        const out = join(dirname(options.out), 'descriptions.json');
        const body = `{"version":1,"gameVersion":${JSON.stringify(gameVersion ?? null)},"entries":{\n${described.join(',\n')}\n}}\n`;
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, body);
        console.log(`\nWrote ${out}: ${described.length} descriptions, ${(Buffer.byteLength(body) / 1024 / 1024).toFixed(2)} MB`);

        // Base stats of weapons, armour and shields, keyed by guid.
        const itemLines = [];
        for (const [guid, index, name] of entries) {
            const values = itemStats(types[index], localized.body(guid), name, id => localized.body(id));
            if (values) itemLines.push(`${JSON.stringify(guid)}:${JSON.stringify(values)}`);
        }
        const statsOut = join(dirname(options.out), 'item-stats.json');
        writeFileSync(statsOut, `{"version":1,"gameVersion":${JSON.stringify(gameVersion ?? null)},"entries":{\n${itemLines.join(',\n')}\n}}\n`);
        console.log(`Wrote ${statsOut}: stats of ${itemLines.length} items`);
    }

    if (options.samples) {
        console.log('\nSamples (name -> displayName):');
        types.forEach((type, index) => {
            const ofType = entries.filter(entry => entry[1] === index);
            const step = Math.max(1, Math.floor(ofType.length / 6));
            const picks = ofType.filter((_, i) => i % step === Math.floor(step / 2)).slice(0, 6);
            console.log(`  ${type}: ${picks.map(entry => `${entry[2]} -> ${entry[3]}`).join(' | ')}`);
        });
    }

    // One entry per line: small, and diffs stay readable between game versions.
    const lines = entries.map(entry => JSON.stringify(entry));
    const json = `{"version":1,"gameVersion":${JSON.stringify(gameVersion ?? null)},"types":${JSON.stringify(types)},"entries":[\n${lines.join(',\n')}\n]}\n`;
    mkdirSync(dirname(options.out), { recursive: true });
    writeFileSync(options.out, json);
    const bytes = Buffer.byteLength(json);
    console.log(`\nWrote ${options.out}: ${entries.length} entries, ${(bytes / 1024 / 1024).toFixed(2)} MB (${bytes} bytes)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main();
    } catch (error) {
        console.error(error.message);
        process.exit(1);
    }
}
