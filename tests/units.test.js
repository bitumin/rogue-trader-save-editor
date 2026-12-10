import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stringify } from '../public/src/core/lossless-json.js';
import { Blueprints } from '../public/src/data/blueprints.js';
import * as appearance from '../public/src/game/appearance.js';
import { biographyFields } from '../public/src/game/biography.js';
import { equipment, findEquipped, hasBody } from '../public/src/game/equipment.js';
import { FactType, Game, PartType, UnitType } from '../public/src/game/game.js';
import * as stats from '../public/src/game/stats.js';
import * as units from '../public/src/game/units.js';
import { SaveDocument } from '../public/src/save/save-document.js';
import { findSaves, readSaveBlob } from './helpers.js';

const saves = findSaves();
const skip = saves.length === 0 ? 'no Rogue Trader saves found (set RT_SAVE_DIR)' : false;
const limit = Number(process.env.RT_SAVE_LIMIT ?? 6);

const blueprintsPath = fileURLToPath(new URL('../public/data/blueprints.json', import.meta.url));
const blueprints = existsSync(blueprintsPath) ? new Blueprints(JSON.parse(readFileSync(blueprintsPath, 'utf8'))) : new Blueprints();

async function open(path) {
    return new Game(await SaveDocument.open(readSaveBlob(path)), blueprints);
}

/** The first save (newest first) with a unit matching the predicate, freshly opened. */
async function openWith(predicate) {
    for (const path of saves) {
        const game = await open(path);
        const unit = game.roster.find(candidate => predicate(game, candidate));
        if (unit) return { game, unit, path };
    }
    return undefined;
}

/** Builds the edited save, reopens the result and checks nothing dangles. */
async function rebuild(game) {
    const { blob, dangling } = await game.save.build();
    assert.deepEqual(dangling, []);
    const reopened = new Game(await SaveDocument.open(blob), blueprints);
    for (const doc of reopened.save.docs) assert.deepEqual(doc.normalize(), [], doc.name);
    return reopened;
}

/** The JSON text of every entity except the given ones, by UniqueId. */
function snapshot(game, ...except) {
    const skipped = new Set(except.map(unit => unit.UniqueId));
    return new Map(game.units.filter(unit => !skipped.has(unit.UniqueId)).map(unit => [unit.UniqueId, stringify(unit)]));
}

/** Asserts that only the given units of party.json differ from the original save. */
function assertOthersUnchanged(reopened, before, original) {
    assert.equal(reopened.headerDoc.serialize(), original.headerDoc.originalText);
    assert.equal(reopened.playerDoc.serialize(), original.playerDoc.originalText);
    for (const unit of reopened.units) {
        if (before.has(unit.UniqueId)) assert.equal(stringify(unit), before.get(unit.UniqueId), `unit ${unit.UniqueId} changed`);
    }
}

/** The unit's parts as JSON text by `$type`, to check that an edit stayed inside one part. */
function partsSnapshot(game, unit) {
    return new Map(game.parts(unit).map(part => [part.$type, stringify(part)]));
}

function assertPartsUnchanged(game, unit, before, ...except) {
    for (const part of game.parts(unit)) {
        if (except.includes(part.$type)) continue;
        assert.equal(stringify(part), before.get(part.$type), `${part.$type} changed`);
    }
}

/** Key order is not significant to the game, so compare with sorted keys. */
function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === 'object' && value.constructor === Object) {
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
    }
    return value;
}

function walkFields(fields) {
    for (const field of fields) {
        if (field.get) field.get();
        if (field.fields) walkFields(field.fields);
        if (field.kind === 'list') {
            for (const row of field.rows()) {
                assert.equal(typeof row.title, 'string');
                walkFields(row.fields);
            }
            if (field.add) assert.ok(Array.isArray(field.add.options()));
        }
    }
}

test('asDisplayable splits identifiers into words', () => {
    assert.equal(units.asDisplayable('BallisticSkill'), 'Ballistic Skill');
    assert.equal(units.asDisplayable('AttackOfOpportunityCount'), 'Attack Of Opportunity Count');
    assert.equal(units.asDisplayable('Armour_Fore'), 'Armour Fore');
    assert.equal(units.asDisplayable('Turret1'), 'Turret 1');
    assert.equal(units.asDisplayable('ExCompanion'), 'Ex Companion');
    assert.equal(units.asDisplayable('damage2d10'), 'Damage 2d10');
    assert.equal(stats.statName('WarhammerBallisticSkill'), 'Ballistic Skill');
    assert.equal(stats.statName('SkillAthletics'), 'Athletics');
    assert.equal(stats.statName('SaveFortitude'), 'Fortitude');
    assert.equal(stats.statName('HitPoints'), 'Hit Points');
});

test('blueprint driven options and default portraits follow the blueprint index', { skip }, async () => {
    const save = await SaveDocument.open(readSaveBlob(saves[0]));
    const probe = new Game(save);
    const ship = probe.roster.find(unit => probe.unitType(unit) === UnitType.Starship);
    const companion = probe.roster.find(unit => probe.unitType(unit) === UnitType.Companion && !units.portrait(probe, unit).blueprint
        && !units.portrait(probe, unit).customId) ?? probe.mainCharacter;
    const game = new Game(save, new Blueprints({
        types: ['BlueprintStarship', 'BlueprintUnitAsksList', 'BlueprintPortrait', 'BlueprintUnit', 'BlueprintAnswer', 'BlueprintColonyProject', 'BlueprintSoulMark'],
        entries: [
            ['a'.repeat(32), 0, 'Sword_Player_Starship', 'Sword Frigate'],
            ['b'.repeat(32), 0, 'Enemy_Starship', 'Enemy'],
            ...(ship ? [[ship.Blueprint, 0, 'Current_Ship', 'Current Ship']] : []),
            ['c'.repeat(32), 1, 'Zeta_Asks', 'Zeta'],
            ['d'.repeat(32), 1, 'Alpha_Asks', 'Alpha'],
            ['e'.repeat(32), 2, 'Testy_Portrait', 'Testy portrait'],
            ['f'.repeat(32), 3, 'TestyUnit', 'Testy'],
            ['1'.repeat(32), 4, 'Answer_0001', 'An answer'],
            ['2'.repeat(32), 5, 'Colony_SoulMark_Project', 'A soul mark project'],
            ['3'.repeat(32), 5, 'Colony_Other_Project', 'Another project'],
            ['4'.repeat(32), 6, 'SoulMark_New', 'New soul mark'],
        ],
    }));

    assert.deepEqual(units.voiceOptions(game).map(option => option.label), ['Default', 'Alpha', 'Zeta']);
    if (ship) {
        assert.deepEqual(units.starshipTypeOptions(game, ship).map(option => option.label), ['Current Ship', 'Sword Frigate']);
        assert.equal(units.portraitKey(game, ship), 'ebadc55b015a41c689a60b60b1c4d5c7');
        assert.equal(units.portraitKey(game, ship, key => key === ship.Blueprint), ship.Blueprint);
    }

    const blueprint = companion.Blueprint;
    companion.Blueprint = 'f'.repeat(32);
    assert.equal(units.defaultName(game, companion), 'Testy');
    if (!units.portrait(game, companion).blueprint && !units.portrait(game, companion).customId) {
        assert.equal(units.portraitKey(game, companion), 'e'.repeat(32));
    }
    companion.Blueprint = 'c3128c02ae674a8cabe2dfff081449ad';
    assert.equal(units.defaultName(game, companion), 'Glaito');
    companion.Blueprint = blueprint;

    const fields = biographyFields(game, game.mainCharacter);
    assert.deepEqual(fields.at(-1).fields[0].add.options(), [{ value: '4'.repeat(32), label: 'New soul mark' }]);
    const sources = fields.find(field => field.kind === 'group' && field.label !== 'Soul Mark');
    if (sources) {
        assert.deepEqual(sources.fields[0].add.options().map(option => option.label), ['A soul mark project', 'An answer']);
    }
    assert.equal(game.save.hasChanges, false);
});

test('every roster unit can be read without changing the save', { skip }, async () => {
    for (const path of saves.slice(0, limit)) {
        const game = await open(path);
        assert.ok(game.roster.length > 0, path);
        for (const unit of game.roster) {
            const where = `${path} ${unit.UniqueId}`;
            const caps = units.capabilities(game, unit);
            assert.equal(caps.type, units.unitType(game, unit), where);
            assert.equal(typeof units.displayName(game, unit), 'string', where);
            assert.equal(typeof units.defaultName(game, unit), 'string', where);
            assert.ok(units.typeLabel(game, unit).length > 0, where);
            assert.equal(typeof units.portraitKey(game, unit), 'string', where);
            assert.equal(units.portrait(game, unit).supported, caps.hasPortrait, where);
            assert.equal(units.voice(game, unit).supported, caps.hasVoice, where);
            assert.equal(units.companion(game, unit).supported, caps.hasCompanionState, where);
            assert.equal(units.canDelete(game, unit), caps.canDelete, where);
            assert.ok(Array.isArray(units.overviewMessages(game, unit)), where);
            if (caps.type === UnitType.Pet) assert.ok(units.ownerOf(game, unit) || caps.canDelete, where);
            if (caps.type === UnitType.Starship) assert.ok(Array.isArray(units.starshipTypeOptions(game, unit)), where);

            assert.equal(stats.hasStats(game, unit), caps.hasStats, where);
            const groups = stats.statGroups(game, unit);
            if (caps.hasStats) assert.ok(groups.length > 0, where);
            for (const group of groups) {
                for (const entry of group.stats) {
                    assert.ok(Number.isInteger(entry.value), `${where} ${entry.key}`);
                    assert.ok(entry.name.length > 0, `${where} ${entry.key}`);
                }
            }

            assert.equal(hasBody(game, unit), caps.hasBody, where);
            const gear = equipment(game, unit);
            assert.equal(gear !== undefined, caps.hasBody, where);
            if (gear) {
                assert.equal(gear.slots.length, 12, where);
                const all = [...gear.slots, ...gear.augments, ...gear.quickSlots, ...gear.weaponSets.flatMap(set => [set.primary, set.secondary])];
                for (const slot of all) {
                    assert.equal(typeof slot.label, 'string', where);
                    if (slot.item) {
                        assert.equal(slot.item.uniqueId, slot.itemRef, where);
                        assert.equal(typeof slot.item.locked, 'boolean', where);
                        assert.ok(Number.isInteger(slot.item.charges), where);
                    }
                    else if (slot.itemRef === null) {
                        assert.equal(slot.label, '-', where);
                    }
                }
            }

            assert.equal(appearance.hasAppearance(game, unit), caps.hasAppearance, where);
            if (appearance.doll(game, unit)) {
                assert.ok(appearance.genderOptions(game, unit).length >= 2, where);
                assert.ok(Array.isArray(appearance.equipmentEntityIds(game, unit)), where);
                assert.ok(Array.isArray(appearance.rampIndices(game, unit, 'primary')), where);
                assert.ok(Array.isArray(appearance.rampIndices(game, unit, 'secondary')), where);
                assert.ok(Number.isInteger(appearance.clothesColors(game, unit).primary), where);
                assert.ok(appearance.isValidAppearanceCode(appearance.exportAppearanceCode(game, unit)), where);
            }

            const fields = biographyFields(game, unit);
            assert.equal(fields.length > 0, caps.hasBiography, where);
            walkFields(fields);
        }
        assert.ok(game.units.includes(game.mainCharacter), path);
        assert.equal(game.save.hasChanges, false, path);
    }
});

test('equipped items resolve through the shared inventory', { skip }, async () => {
    const found = await openWith((game, unit) => equipment(game, unit)?.slots.some(slot => slot.item));
    assert.ok(found, 'no save with an equipped item');
    const { game, unit } = found;
    const slot = equipment(game, unit).slots.find(candidate => candidate.item);
    const before = slot.item.locked;
    slot.item.locked = !before;
    slot.item.charges = 7;

    const reopened = await rebuild(game);
    const item = findEquipped(reopened, slot.itemRef);
    assert.equal(item.locked, !before);
    assert.equal(item.charges, 7);
    assert.equal(equipment(reopened, reopened.unitById(unit.UniqueId)).slots.find(s => s.name === slot.name).label, slot.label);
});

test('an appearance code round-trips through export and import', { skip }, async () => {
    const found = await openWith((game, unit) => appearance.doll(game, unit));
    assert.ok(found, 'no save with a character that has appearance data');
    const { game, unit, path } = found;
    const original = await open(path);
    const others = snapshot(game, unit);
    const partsBefore = partsSnapshot(game, unit);

    const doll = appearance.doll(game, unit);
    const before = canonical(JSON.parse(stringify(doll)));
    const code = appearance.exportAppearanceCode(game, unit);

    // The desktop editor's format: base64 of compact JSON without reference ids.
    const decoded = JSON.parse(Buffer.from(code, 'base64').toString('utf8'));
    assert.equal('$id' in decoded, false);
    assert.equal(decoded.Gender, doll.Gender);
    assert.deepEqual(decoded.EquipmentEntityIds, doll.EquipmentEntityIds);
    assert.equal(appearance.isValidAppearanceCode(code), true);
    assert.equal(appearance.isValidAppearanceCode(` "${code}" \n`), true);
    assert.equal(appearance.isValidAppearanceCode(''), false);
    assert.equal(appearance.isValidAppearanceCode('not base64!'), false);
    assert.equal(appearance.isValidAppearanceCode(Buffer.from('[1,2]').toString('base64')), false);
    assert.throws(() => appearance.importAppearanceCode(game, unit, 'not base64!'));

    appearance.importAppearanceCode(game, unit, code);
    assert.equal(appearance.doll(game, unit), doll, 'the doll keeps its identity');
    assert.deepEqual(canonical(JSON.parse(stringify(doll))), before);
    assert.equal(appearance.exportAppearanceCode(game, unit).length, code.length);

    const reopened = await rebuild(game);
    const same = reopened.unitById(unit.UniqueId);
    assert.deepEqual(canonical(JSON.parse(stringify(appearance.doll(reopened, same)))), before);
    assertPartsUnchanged(reopened, same, partsBefore, PartType.ViewSettings);
    assertOthersUnchanged(reopened, others, original);
});

test('appearance edits and an imported code persist', { skip }, async () => {
    const found = await openWith((game, unit) => appearance.doll(game, unit));
    assert.ok(found, 'no save with a character that has appearance data');
    const { game, unit } = found;
    const code = appearance.exportAppearanceCode(game, unit);
    const entity = 'abcdefabcdefabcdefabcdefabcdef12';

    const otherGender = appearance.gender(game, unit) === 'Male' ? 'Female' : 'Male';
    appearance.setGender(game, unit, otherGender);
    appearance.setRacePreset(game, unit, appearance.RACE_PRESETS[1].value);
    appearance.addEquipmentEntityId(game, unit, entity);
    appearance.addRampIndex(game, unit, 'primary', entity, 3);
    appearance.addRampIndex(game, unit, 'secondary', entity, 4);
    assert.equal(appearance.setRampIndex(game, unit, 'secondary', entity, 5), true);
    appearance.setClothesColor(game, unit, 'primary', 12);
    appearance.setClothesColor(game, unit, 'secondary', -1);
    assert.throws(() => appearance.addEquipmentEntityId(game, unit, 'short'));
    assert.throws(() => appearance.setClothesColor(game, unit, 'primary', -2));

    let reopened = await rebuild(game);
    let same = reopened.unitById(unit.UniqueId);
    assert.equal(appearance.gender(reopened, same), otherGender);
    assert.equal(reopened.part(same, PartType.Description).CustomGender, otherGender);
    assert.equal(appearance.racePreset(reopened, same), appearance.RACE_PRESETS[1].value);
    assert.equal(appearance.equipmentEntityIds(reopened, same).at(-1), entity);
    assert.deepEqual(appearance.rampIndices(reopened, same, 'primary').at(-1), { key: entity, value: 3 });
    assert.deepEqual(appearance.rampIndices(reopened, same, 'secondary').at(-1), { key: entity, value: 5 });
    assert.deepEqual(appearance.clothesColors(reopened, same), { primary: 12, secondary: -1 });
    assert.deepEqual(Object.keys(appearance.doll(reopened, same).EntityRampIdices.at(-1)), ['Key', 'Value']);

    // Importing the code taken before the edits brings the old look back.
    assert.equal(appearance.removeEquipmentEntityId(reopened, same, entity), true);
    assert.equal(appearance.removeRampIndex(reopened, same, 'primary', entity), true);
    assert.equal(appearance.removeRampIndex(reopened, same, 'primary', entity), false);
    appearance.importAppearanceCode(reopened, same, code);
    reopened = await rebuild(reopened);
    same = reopened.unitById(unit.UniqueId);
    assert.equal(appearance.exportAppearanceCode(reopened, same).length, code.length);
    assert.deepEqual(
        canonical(JSON.parse(Buffer.from(appearance.exportAppearanceCode(reopened, same), 'base64').toString('utf8'))),
        canonical(JSON.parse(Buffer.from(code, 'base64').toString('utf8'))),
    );
    assert.equal(reopened.part(same, PartType.Description).CustomGender, appearance.gender(reopened, same));
});

test('a rename persists and can be cleared', { skip }, async () => {
    const original = await open(saves[0]);
    const game = await open(saves[0]);
    const unit = game.roster.find(candidate => units.canRename(game, candidate) && game.unitType(candidate) === UnitType.Companion)
        ?? game.mainCharacter;
    const others = snapshot(game, unit);
    const partsBefore = partsSnapshot(game, unit);
    const fallback = units.defaultName(game, unit);

    units.setCustomName(game, unit, 'Test Name é世');
    assert.equal(units.displayName(game, unit), 'Test Name é世');

    let reopened = await rebuild(game);
    let same = reopened.unitById(unit.UniqueId);
    assert.equal(units.customName(reopened, same), 'Test Name é世');
    assert.equal(units.displayName(reopened, same), 'Test Name é世');
    assertPartsUnchanged(reopened, same, partsBefore, PartType.Description);
    assertOthersUnchanged(reopened, others, original);

    units.setCustomName(reopened, same, '');
    reopened = await rebuild(reopened);
    same = reopened.unitById(unit.UniqueId);
    assert.equal(units.customName(reopened, same), null);
    assert.equal(units.displayName(reopened, same), fallback);
});

test('a portrait change persists for blueprint, custom and default portraits', { skip }, async () => {
    const original = await open(saves[0]);
    const game = await open(saves[0]);
    const unit = game.mainCharacter;
    const others = snapshot(game, unit);
    const partsBefore = partsSnapshot(game, unit);
    const blueprint = '5ad8c1fce02e49c59ba05510f4e13246';

    units.setPortrait(game, unit, { kind: 'blueprint', key: blueprint });
    let reopened = await rebuild(game);
    let same = reopened.unitById(unit.UniqueId);
    assert.deepEqual(units.portrait(reopened, same), { supported: true, canSet: true, blueprint, customId: null });
    assert.equal(units.portraitKey(reopened, same), blueprint);
    assertPartsUnchanged(reopened, same, partsBefore, PartType.UISettings);
    assertOthersUnchanged(reopened, others, original);

    units.setPortrait(reopened, same, { kind: 'custom', key: '0042' });
    reopened = await rebuild(reopened);
    same = reopened.unitById(unit.UniqueId);
    assert.deepEqual(units.portrait(reopened, same), { supported: true, canSet: true, blueprint: null, customId: '0042' });
    assert.equal(units.portraitKey(reopened, same), '0042');
    const custom = reopened.part(same, PartType.UISettings).m_CustomPortrait;
    assert.deepEqual(Object.keys(custom), ['$id', 'm_CustomPortraitId']);

    units.setPortrait(reopened, same, { kind: 'default' });
    reopened = await rebuild(reopened);
    same = reopened.unitById(unit.UniqueId);
    assert.deepEqual(units.portrait(reopened, same), { supported: true, canSet: true, blueprint: null, customId: null });
    const ui = reopened.part(same, PartType.UISettings);
    assert.equal(ui.m_Portrait, null);
    assert.equal(ui.m_CustomPortrait, null);
    assertPartsUnchanged(reopened, same, partsBefore, PartType.UISettings);
    assertOthersUnchanged(reopened, others, original);
});

test('a voice change persists', { skip }, async () => {
    const game = await open(saves[0]);
    const unit = game.mainCharacter;
    assert.equal(units.voiceOptions(game)[0].value, '');
    units.setVoice(game, unit, '1e45a3920ee544cd89f6cc05d750e3bc');
    let reopened = await rebuild(game);
    assert.equal(units.voice(reopened, reopened.mainCharacter).value, '1e45a3920ee544cd89f6cc05d750e3bc');
    units.setVoice(reopened, reopened.mainCharacter, '');
    reopened = await rebuild(reopened);
    assert.equal(units.voice(reopened, reopened.mainCharacter).value, '');
    assert.equal(reopened.part(reopened.mainCharacter, PartType.Asks).CustomAsks, null);
});

test('a stat edit and the psy rating stat persist', { skip }, async () => {
    const original = await open(saves[0]);
    const game = await open(saves[0]);
    const unit = game.mainCharacter;
    const others = snapshot(game, unit);
    const partsBefore = partsSnapshot(game, unit);

    const names = stats.statGroups(game, unit).map(group => group.name);
    assert.ok(names.includes('Attributes') && names.includes('Skills'), names.join());
    const target = stats.statGroups(game, unit).find(group => group.name === 'Attributes').stats[0];
    const expected = target.value + 7;
    target.value = expected;
    assert.throws(() => {
        target.value = 1.5;
    });
    const hadPsyRating = stats.hasPsyRating(game, unit);
    if (hadPsyRating) assert.equal(stats.removePsyRating(game, unit), true);
    else assert.equal(stats.addPsyRating(game, unit), true);
    assert.equal(stats.addPsyRating(game, unit), !stats.hasPsyRating(game, unit));

    let reopened = await rebuild(game);
    let same = reopened.unitById(unit.UniqueId);
    assert.equal(stats.stat(reopened, same, target.key).value, expected);
    assert.equal(stats.hasPsyRating(reopened, same), true);
    assert.equal(stats.statGroups(reopened, same)[0].stats.some(entry => entry.key === 'PsyRating'), true);
    assertPartsUnchanged(reopened, same, partsBefore, PartType.Stats);
    assertOthersUnchanged(reopened, others, original);

    const psyRating = stats.stat(reopened, same, 'PsyRating');
    psyRating.value = 4;
    reopened = await rebuild(reopened);
    same = reopened.unitById(unit.UniqueId);
    assert.equal(stats.stat(reopened, same, 'PsyRating').value, 4);
    assert.equal(stats.removePsyRating(reopened, same), true);
    assert.equal(stats.removePsyRating(reopened, same), false);
    reopened = await rebuild(reopened);
    assert.equal(stats.hasPsyRating(reopened, reopened.unitById(unit.UniqueId)), false);
});

test('soul marks can be added, ranked and removed through the biography fields', { skip }, async () => {
    const game = await open(saves[0]);
    const unit = game.mainCharacter;
    const blueprint = 'f'.repeat(32);
    const count = game.facts(unit, FactType.SoulMark).length;

    const soulMarkList = () => biographyFields(game, unit).at(-1).fields[0];
    soulMarkList().add.add(blueprint);
    const fact = game.facts(unit, FactType.SoulMark).at(-1);
    assert.deepEqual(Object.keys(fact), [
        '$id', '$type', 'm_Context', 'm_Components', 'm_Sources', 'Rank', 'Param',
        'IgnorePrerequisites', 'DisabledBecauseOfPrerequisites', 'Blueprint', 'UniqueId', 'IsActive',
    ]);
    assert.equal(soulMarkList().rows().length, count + 1);

    const conviction = biographyFields(game, unit).find(field => field.kind === 'integer');
    if (conviction) {
        conviction.set(conviction.get() + 2);
    }
    const sources = biographyFields(game, unit).find(field => field.kind === 'group' && field.label !== 'Soul Mark')?.fields[0];
    let sourceCount = 0;
    if (sources) {
        sourceCount = sources.rows().length;
        sources.add.add('e'.repeat(32));
        const row = sources.rows().at(-1);
        row.fields[0].set(3);
        assert.equal(row.fields[0].get(), 3);
    }

    const reopened = await rebuild(game);
    const same = reopened.unitById(unit.UniqueId);
    const fields = biographyFields(reopened, same);
    const rows = fields.at(-1).fields[0].rows();
    assert.equal(rows.length, count + 1);
    if (conviction) assert.equal(fields.find(field => field.kind === 'integer').get(), conviction.get());
    if (sources) {
        const reopenedSources = fields.find(field => field.kind === 'group' && field.label !== 'Soul Mark').fields[0];
        assert.equal(reopenedSources.rows().length, sourceCount + 1);
        reopenedSources.rows().at(-1).remove();
        assert.equal(reopenedSources.rows().length, sourceCount);
    }
    rows.at(-1).remove();
    assert.equal(reopened.facts(same, FactType.SoulMark).length, count);
    await rebuild(reopened);
});

test('a remote companion can replace a party member and an ex companion can rejoin', { skip }, async () => {
    const found = await openWith((game, unit) => units.companion(game, unit).canJoinParty
        && units.partyReplacementCandidates(game).length > 0);
    if (found) {
        const { game, unit } = found;
        const member = units.partyReplacementCandidates(game)[0];
        const position = stringify(member.m_Position);
        units.replacePartyMemberWith(game, member, unit);
        const reopened = await rebuild(game);
        const joined = reopened.unitById(unit.UniqueId);
        const left = reopened.unitById(member.UniqueId);
        assert.equal(units.companion(reopened, joined).isInParty, true);
        assert.equal(units.companion(reopened, left).state, units.CompanionState.Remote);
        assert.equal(stringify(joined.m_Position), position);
        assert.equal(joined.m_IsInGame, true);
        assert.equal(left.m_IsInGame, false);
    }

    const ex = await openWith((game, unit) => units.companion(game, unit).canAddToRetinue);
    if (ex) {
        units.addToRetinue(ex.game, ex.unit);
        const reopened = await rebuild(ex.game);
        const same = reopened.unitById(ex.unit.UniqueId);
        assert.equal(units.companion(reopened, same).state, units.CompanionState.Remote);
        assert.equal(reopened.part(same, PartType.CombatGroup).m_Id, '<directly-controllable-unit>');
    }
});

test('the main character fix and the starship type write to the right place', { skip }, async () => {
    const game = await open(saves[0]);
    const player = game.mainCharacter;
    assert.equal(units.isPlayerButNotMainCharacter(game, player), false);
    game.mainCharacterId = 'someone-else';
    assert.equal(units.isPlayerButNotMainCharacter(game, player), true);
    units.setAsMainCharacter(game, player);
    assert.equal(units.isPlayerButNotMainCharacter(game, player), false);
    assert.equal(game.playerDoc.hasChanges, false);

    const ship = game.roster.find(unit => game.unitType(unit) === UnitType.Starship);
    if (!ship) return;
    assert.equal(units.starshipTypeOptions(game, ship).some(option => option.value === ship.Blueprint), true);
    units.setStarshipType(game, ship, 'd'.repeat(32));
    assert.throws(() => units.setStarshipType(game, player, 'd'.repeat(32)));
    const reopened = await rebuild(game);
    assert.equal(units.starshipType(reopened, reopened.unitById(ship.UniqueId)), 'd'.repeat(32));
});

test('a mercenary can be deleted', { skip }, async t => {
    const found = await openWith((game, unit) => game.unitType(unit) === UnitType.Mercenary);
    if (!found) return t.skip('no save with a mercenary');
    const { game, unit, path } = found;
    const original = await open(path);
    assert.equal(units.canDelete(game, unit), true);
    assert.equal(units.canDelete(game, game.mainCharacter), false);
    assert.throws(() => units.deleteCharacter(game, game.mainCharacter));
    const expected = game.units.map(candidate => candidate.UniqueId).filter(id => id !== unit.UniqueId);
    for (const pet of units.petsOf(game, unit)) expected.splice(expected.indexOf(pet.UniqueId), 1);

    const removed = units.deleteCharacter(game, unit);
    assert.equal(removed.at(-1), unit);

    const reopened = await rebuild(game);
    assert.deepEqual(reopened.units.map(candidate => candidate.UniqueId), expected);
    assert.equal(reopened.unitById(unit.UniqueId), undefined);
    assert.equal(reopened.headerDoc.serialize(), original.headerDoc.originalText);
    assert.equal(reopened.playerDoc.serialize(), original.playerDoc.originalText);
    for (const other of reopened.roster) {
        const before = original.unitById(other.UniqueId);
        assert.equal(units.displayName(reopened, other), units.displayName(original, before));
        assert.deepEqual(
            stats.statGroups(reopened, other).map(group => group.stats.map(entry => [entry.key, entry.value])),
            stats.statGroups(original, before).map(group => group.stats.map(entry => [entry.key, entry.value])),
        );
        assert.deepEqual(reopened.parts(other).map(part => part.$type), original.parts(before).map(part => part.$type));
    }
});

test('a pet is removed with its owner parts, and an orphaned pet can be deleted', { skip }, async t => {
    const isOwnedPet = (game, unit) => game.unitType(unit) === UnitType.Pet && units.ownerOf(game, unit);
    const found = await openWith(isOwnedPet);
    if (!found) return t.skip('no save with a pet');
    const { game, unit: pet, path } = found;
    const owner = units.ownerOf(game, pet);
    assert.deepEqual(units.petsOf(game, owner), [pet]);
    assert.equal(units.canDelete(game, pet), false, 'a pet with a master is not deletable');
    assert.throws(() => units.deleteCharacter(game, pet));
    const petTypes = [PartType.PetOwner, PartType.NotMoveTrigger, PartType.FollowedByUnits];
    const partTypes = game.parts(owner).map(part => part.$type).filter(type => !petTypes.includes(type));
    const factCount = game.facts(owner).length;
    const unitCount = game.units.length;

    assert.equal(units.removePetOf(game, owner), pet);
    assert.equal(units.removePetOf(game, owner), undefined);

    let reopened = await rebuild(game);
    const sameOwner = reopened.unitById(owner.UniqueId);
    assert.equal(reopened.unitById(pet.UniqueId), undefined);
    assert.equal(reopened.units.length, unitCount - 1);
    assert.deepEqual(reopened.parts(sameOwner).map(part => part.$type), partTypes);
    assert.equal(reopened.facts(sameOwner).length, factCount - 1);
    assert.equal('CustomPetName' in reopened.part(sameOwner, PartType.Description), false);
    assert.deepEqual(units.petsOf(reopened, sameOwner), []);

    // A pet whose master no longer exists is the one kind of pet the roster lets you delete.
    const second = await open(path);
    const orphan = second.roster.find(candidate => isOwnedPet(second, candidate));
    orphan.MasterRef = '0'.repeat(32);
    assert.equal(units.ownerOf(second, orphan), undefined);
    assert.equal(units.canDelete(second, orphan), true);
    assert.deepEqual(units.deleteCharacter(second, orphan), [orphan]);
    reopened = await rebuild(second);
    assert.equal(reopened.unitById(orphan.UniqueId), undefined);
    assert.equal(reopened.units.length, unitCount - 1);
});
