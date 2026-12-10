import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Blueprints } from '../public/src/data/blueprints.js';
import {
    PORTRAIT_CATEGORIES, UNKNOWN_PORTRAIT_URL, hasPortrait, portraitCategories, portraitCategoryOf, portraitUrl,
} from '../public/src/data/portraits.js';
import { asDisplayable, cleanText, deriveDisplayName, typeNameOf } from '../tools/extract-gamedata.mjs';

const ROOT = new URL('../public/', import.meta.url);
const data = JSON.parse(readFileSync(new URL('data/blueprints.json', ROOT), 'utf8'));
const blueprints = new Blueprints(data);

const PLAYER_UNIT = '3a849d3674644c0085d5099ccf6813df';

test('blueprint index has the expected shape', () => {
    assert.equal(data.version, 1);
    assert.match(data.gameVersion, /^\d+\.\d+/);
    assert.ok(data.types.length > 20);
    assert.equal(new Set(data.types).size, data.types.length, 'type names are unique');
    assert.ok(data.entries.length > 10000);
    assert.equal(blueprints.size, data.entries.length, 'no duplicate GUIDs');
});

test('every blueprint entry is well formed', () => {
    for (const entry of data.entries) {
        const [guid, typeIndex, name, displayName] = entry;
        assert.equal(entry.length, 4);
        assert.match(guid, /^[0-9a-f]{32}$/);
        assert.ok(Number.isInteger(typeIndex) && typeIndex >= 0 && typeIndex < data.types.length, `type index of ${guid}`);
        assert.equal(typeof name, 'string');
        assert.ok(typeof displayName === 'string' && displayName.trim() !== '', `display name of ${guid}`);
        assert.doesNotMatch(displayName, /\{g\||\{\/g\}|[\n\r]/, `markup in display name of ${guid}`);
    }
});

test('every kept type has entries', () => {
    for (const type of data.types) {
        assert.ok(blueprints.ofType(type).length > 0, `${type} has no entries`);
    }
});

test('known blueprints resolve', () => {
    const player = blueprints.get(PLAYER_UNIT);
    assert.ok(player, 'player unit blueprint exists');
    assert.equal(player.type, 'BlueprintUnit');
    assert.equal(player.name, 'StartGame_Player_Unit');
    assert.equal(blueprints.originalName(PLAYER_UNIT), 'StartGame_Player_Unit');
    assert.ok(blueprints.isType(PLAYER_UNIT, 'BlueprintUnit'));

    // ChainSword_Item, a plain weapon
    assert.equal(blueprints.typeOf('d1fcb447486c4163b178e248f9ebc929'), 'BlueprintItemWeapon');
    // Colonies and their resources are few and stable
    assert.equal(blueprints.ofType('BlueprintColony').length, 6);
    assert.equal(blueprints.typeOf('38515cd3010244aa909141163d5ea75d'), 'BlueprintResource');

    assert.equal(blueprints.get('00000000000000000000000000000000'), undefined);
    assert.equal(blueprints.name('not-a-blueprint'), 'not-a-blueprint');
});

test('the types the editor lists are present', () => {
    const required = [
        'BlueprintFeature', 'BlueprintCareerPath', 'BlueprintAttributeAdvancement', 'BlueprintShipPostExpertise',
        'BlueprintAbility', 'BlueprintBuff', 'BlueprintSoulMark', 'BlueprintUnit', 'BlueprintStarship',
        'BlueprintPortrait', 'BlueprintUnitAsksList',
        'BlueprintItem', 'BlueprintItemWeapon', 'BlueprintItemArmor', 'BlueprintItemShield',
        'BlueprintItemEquipmentHead', 'BlueprintItemEquipmentNeck', 'BlueprintItemEquipmentRing',
        'BlueprintItemEquipmentGloves', 'BlueprintItemEquipmentFeet', 'BlueprintItemEquipmentShoulders',
        'BlueprintItemEquipmentUsable', 'BlueprintItemEquipmentPetProtocol', 'BlueprintItemAugment',
        'BlueprintItemKey', 'BlueprintItemNote', 'BlueprintItemMechadendrite', 'BlueprintItemResourceMiner',
        'BlueprintItemPlasmaDrives', 'BlueprintItemVoidShieldGenerator', 'BlueprintItemAugerArray',
        'BlueprintItemArmorPlating', 'BlueprintItemLifeSustainer', 'BlueprintStarshipWeapon', 'BlueprintStarshipAmmo',
        'BlueprintColony', 'BlueprintColonyProject', 'BlueprintResource', 'BlueprintPlanet', 'BlueprintArea',
        'BlueprintAreaPart', 'BlueprintStarSystemMap', 'BlueprintAnswer', 'BlueprintQuest', 'BlueprintQuestObjective',
    ];
    for (const type of required) {
        assert.ok(data.types.includes(type), `${type} missing`);
        assert.ok(blueprints.ofType(type).length > 0, `${type} empty`);
    }
    assert.ok(blueprints.ofType('BlueprintItemWeapon').length > 500);
    assert.ok(blueprints.ofType('BlueprintFeature').length > 3000);
});

test('ofType sorts by display name', () => {
    const names = blueprints.ofType('BlueprintSoulMark', 'BlueprintResource').map(b => b.displayName);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
});

test('derived display names follow the original editor', () => {
    // AsDisplayable turns "_" into a space and also breaks before the capital: two spaces.
    assert.equal(asDisplayable('ChainSword_Common'), 'Chain Sword  Common');
    assert.equal(asDisplayable('bolterT2'), 'BolterT 2');
    assert.equal(asDisplayable('Damage2d10Bonus'), 'Damage 2d10 Bonus');
    assert.equal(asDisplayable('DLC1Reward'), 'DLC 1 Reward');
    assert.equal(asDisplayable(''), '');
    assert.equal(deriveDisplayName('feature', 'SynthFeed_Feature'), 'Synth Feed');
    assert.equal(deriveDisplayName('unit', 'AbelardCompanion'), 'Abelard');
    assert.equal(deriveDisplayName('resource', 'PromethiumResource'), 'Promethium');
    assert.equal(deriveDisplayName('barks', 'RTMaleBold_Barks'), 'RT Male Bold');
    assert.equal(deriveDisplayName('visualPreset', 'Human_Standard_VisualPreset'), 'Human Standard');
    assert.equal(deriveDisplayName(undefined, 'ChainSword_Item'), 'Chain Sword Item');
});

test('type names drop namespace, assembly and generic arguments', () => {
    assert.equal(
        typeNameOf('Kingmaker.Blueprints.Items.Weapons.BlueprintItemWeapon, Code, Version=0.0.0.0, Culture=neutral, PublicKeyToken=null'),
        'BlueprintItemWeapon',
    );
    assert.equal(
        typeNameOf('Warhammer.SpaceCombat.StarshipLogic.StarshipItemEntity`1[[Warhammer.SpaceCombat.Blueprints.BlueprintStarshipItem, Code]], Code'),
        'StarshipItemEntity',
    );
    assert.equal(typeNameOf('BlueprintFeature'), 'BlueprintFeature');
});

test('localized text is stripped of markup', () => {
    assert.equal(cleanText('Deals {g|Encyclopedia:Damage}damage{/g} to <b>all</b>\n enemies'), 'Deals damage to all enemies');
});

test('portrait manifest matches the image files', () => {
    const categories = portraitCategories();
    assert.deepEqual(categories.map(c => c.id), ['main', 'ships', 'pets', 'others']);
    assert.deepEqual(categories.map(c => c.label), ['Main', 'Ships', 'Animals', 'Others']);
    assert.deepEqual(PORTRAIT_CATEGORIES.map(c => c.id), categories.map(c => c.id));
    const seen = new Set();
    for (const category of categories) {
        assert.ok(category.portraits.length > 0, `${category.id} is empty`);
        for (const { id, url } of category.portraits) {
            assert.match(id, /^[0-9a-f]{32}$/);
            assert.ok(!seen.has(id), `portrait ${id} listed twice`);
            seen.add(id);
            assert.ok(url.startsWith(`data/portraits/${category.id}/${id}.`), 'URL is relative to the site root');
            assert.equal(portraitUrl(id), url);
            assert.equal(portraitCategoryOf(id), category.id);
            assert.ok(existsSync(new URL(url, ROOT)), `${url} exists`);
            assert.equal(blueprints.typeOf(id), 'BlueprintPortrait', `${id} is a portrait blueprint`);
        }
    }
    assert.ok(existsSync(new URL(UNKNOWN_PORTRAIT_URL, ROOT)));
});

test('duplicate portraits resolve but are not selectable', () => {
    const duplicate = '0bdd8b30d15c4ef98161e892ea23e904';
    assert.equal(portraitCategoryOf(duplicate), 'duplicates');
    assert.ok(existsSync(new URL(portraitUrl(duplicate), ROOT)));
    assert.equal(portraitUrl(duplicate.toUpperCase()), portraitUrl(duplicate));
    assert.ok(!portraitCategories().some(c => c.portraits.some(p => p.id === duplicate)));
    assert.ok(hasPortrait(duplicate));
    assert.equal(portraitUrl('00000000000000000000000000000000'), undefined);
    assert.equal(portraitUrl(undefined), undefined);
    assert.equal(hasPortrait(null), false);
});
