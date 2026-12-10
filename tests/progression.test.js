import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { JsonDoc } from '../public/src/core/json-doc.js';
import { num, parse } from '../public/src/core/lossless-json.js';
import { Blueprints } from '../public/src/data/blueprints.js';
import {
    addFeat, availableFeats, exportAllFeats, exportFeat, featFacts, importFeats, listAbilities, listBuffs, listFeats,
    parseFeatCode, rankDownFeat, rankUpFeat, removeAbility, removeBuff, removeFeat,
} from '../public/src/game/facts.js';
import { FactType, Game, PartType, UnitType } from '../public/src/game/game.js';
import {
    allChoices, creationSelections, downgradeLevel, getExperience, getLevel, isSelectionsRepairable, listSelections,
    repairSelections, respecInfo, setExperience, setLevel, setSelectionFeature,
} from '../public/src/game/progression.js';
import {
    ALL_SELECTIONS, ARCHETYPE_TIER1, ARCHETYPE_TIERS, FORGE_WORLD, SELECTIONS, actualLevel, findArchetype,
} from '../public/src/game/rt-tables.js';
import { SaveDocument } from '../public/src/save/save-document.js';
import { findSaves, readSaveBlob } from './helpers.js';

const saves = findSaves();
const skip = saves.length === 0 ? 'no Rogue Trader saves found (set RT_SAVE_DIR)' : false;
const limit = Number(process.env.RT_SAVE_LIMIT ?? 6);
const ALLOW = '$allow-dups';

const blueprintsUrl = new URL('../public/data/blueprints.json', import.meta.url);
const blueprints = existsSync(blueprintsUrl) ? new Blueprints(JSON.parse(readFileSync(blueprintsUrl, 'utf8'))) : new Blueprints();

async function openGame(path) {
    return new Game(await SaveDocument.open(readSaveBlob(path)), blueprints);
}

/** Builds the save in memory, checks no reference dangles and opens the result again. */
async function rebuild(game) {
    const { blob, dangling } = await game.save.build();
    assert.deepEqual(dangling, []);
    const reopened = new Game(await SaveDocument.open(blob), blueprints);
    for (const doc of reopened.save.docs) assert.deepEqual(doc.normalize(), [], doc.name);
    return reopened;
}

const sameUnit = (game, unit) => game.unitById(unit.UniqueId);

/** A feature blueprint the unit does not have: from the index when loaded, else a known feature. */
function unownedFeature(game, unit) {
    const fromIndex = availableFeats(game, unit)[0]?.id;
    if (fromIndex) return fromIndex;
    const owned = new Set(featFacts(game, unit).map(fact => fact.Blueprint));
    return SELECTIONS.homeworld.options.flatMap(option => option.feats).find(id => !owned.has(id));
}

// ---------------------------------------------------------------- real saves

test('facts and selections of every roster unit can be listed', { skip }, async () => {
    let units = 0;
    for (const path of saves.slice(0, limit)) {
        const game = await openGame(path);
        for (const unit of game.roster) {
            units++;
            const feats = listFeats(game, unit);
            assert.equal(feats.length, game.facts(unit, FactType.Feature).length, path);
            for (const feat of feats) {
                assert.equal(typeof feat.displayName, 'string');
                assert.equal(typeof feat.isRanked, 'boolean');
                assert.ok(Number.isInteger(feat.rank) && feat.rank >= 0);
                assert.ok(Number.isInteger(feat.level) && feat.level >= 0);
                parseFeatCode(exportFeat(game, feat.fact));
            }
            assert.ok(Array.isArray(availableFeats(game, unit)));
            for (const ability of listAbilities(game, unit)) assert.equal(typeof ability.isActive, 'boolean');
            for (const buff of listBuffs(game, unit)) {
                assert.equal(typeof buff.isActive, 'boolean');
                assert.ok(buff.duration === null || typeof buff.duration === 'string');
                assert.ok(buff.durationInRounds === null || Number.isInteger(buff.durationInRounds));
            }
            const selections = listSelections(game, unit);
            assert.equal(allChoices(game, unit).length, selections.length);
            for (const selection of creationSelections(game, unit)) {
                assert.equal(selection.level, 0);
                assert.ok(selection.options.some(option => option.id === selection.feature), `${path}: ${selection.name}`);
            }
            assert.ok(getLevel(game, unit) >= 0);
            assert.ok(getExperience(game, unit) >= 0);
            respecInfo(game, unit);
            assert.equal(isSelectionsRepairable(game, unit) && selections.length > 0, false);
        }
        assert.equal(game.save.hasChanges, false, `${path}: listing must not change the save`);
    }
    assert.ok(units > 0);
});

test('adding a feat and removing it again restores party.json byte for byte', { skip }, async () => {
    const game = await openGame(saves[0]);
    const unit = game.mainCharacter;
    const blueprint = unownedFeature(game, unit);
    const before = listFeats(game, unit).length;

    const fact = addFeat(game, unit, blueprint);
    assert.equal(listFeats(game, unit).length, before + 1);
    assert.deepEqual(Object.keys(fact), [
        '$id', '$type', 'm_Context', 'm_Components', 'm_Sources', 'Rank', 'Param', 'IgnorePrerequisites',
        'DisabledBecauseOfPrerequisites', 'Blueprint', 'UniqueId', 'IsActive',
    ]);
    assert.deepEqual(Object.keys(fact.m_Context), ['m_OwnerRef', 'm_CasterRef', 'm_Ranks', 'm_SharedValues', 'AssociatedBlueprint']);
    assert.match(fact.UniqueId, /^[0-9a-f]{32}$/);
    assert.equal(rankUpFeat(game, fact), 2);
    assert.equal(rankDownFeat(game, fact), 1);
    assert.equal(rankDownFeat(game, fact), 1);

    const reopened = await rebuild(game);
    const persisted = featFacts(reopened, reopened.mainCharacter, blueprint);
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].UniqueId, fact.UniqueId);
    assert.equal(persisted[0].m_Context.m_OwnerRef, unit.UniqueId);

    assert.equal(removeFeat(game, unit, fact), true);
    assert.equal(removeFeat(game, unit, fact), false);
    assert.equal(game.partyDoc.serialize(), game.partyDoc.originalText);
});

test('a feat code exported from a unit imports into the same unit under $allow-dups', { skip }, async () => {
    const game = await openGame(saves[0]);
    const unit = game.mainCharacter;
    const source = listFeats(game, unit).find(feat => feat.rank > 1) ?? listFeats(game, unit)[0];
    const code = exportFeat(game, source.fact);
    const exported = parse(Buffer.from(code, 'base64').toString('utf8'));
    assert.equal(exported.Blueprint, source.id);
    assert.equal(exported.UniqueId, undefined);
    assert.equal(exported.m_Context.m_OwnerRef, undefined);
    assert.ok(!JSON.stringify(exported).includes('"$id"'));

    const count = featFacts(game, unit, source.id).length;
    const denied = importFeats(game, unit, `# ${source.displayName}\n${code}`);
    assert.deepEqual([denied.added.length, denied.skipped.length, denied.failed.length, denied.error], [0, 1, 0, null]);

    const result = importFeats(game, unit, `# a comment\r\n$ALLOW-DUPS\r\n"${code}"\r\n$unknown\r\nnot a code\r\n$deny-dups\r\n${code}\r\n`);
    assert.equal(result.added.length, 1);
    assert.deepEqual(result.failed, ['not a code']);
    assert.equal(result.skipped.length, 1);
    assert.equal(result.remaining, 'not a code');
    assert.match(result.error, /^One line could not be imported/);

    const [imported] = result.added;
    assert.equal(featFacts(game, unit, source.id).length, count + 1);
    assert.equal(imported.Blueprint, source.id);
    assert.equal(num(imported.Rank), source.rank);
    assert.equal(imported.$type, FactType.Feature);
    assert.equal(imported.m_Context.m_OwnerRef, unit.UniqueId);
    assert.equal(imported.m_Context.m_CasterRef, unit.UniqueId);
    assert.equal(imported.m_Context.AssociatedBlueprint, source.id);
    assert.equal(imported.IsActive, true);
    assert.notEqual(imported.UniqueId, source.uniqueId);
    assert.deepEqual(parse(Buffer.from(exportFeat(game, imported), 'base64').toString('utf8')).m_Components, exported.m_Components);

    const all = exportAllFeats(game, unit);
    assert.equal(all.split('\n').filter(line => line.startsWith('# ')).length, listFeats(game, unit).length);

    const reopened = await rebuild(game);
    const persisted = featFacts(reopened, reopened.mainCharacter, source.id);
    assert.equal(persisted.length, count + 1);
    assert.ok(persisted.some(fact => fact.UniqueId === imported.UniqueId));

    // Round trip of the export-all text into another character of the save.
    const other = game.roster.find(candidate => candidate !== unit && game.isCharacter(candidate));
    if (other) {
        const mine = listFeats(game, other).length;
        const round = importFeats(game, other, `${ALLOW}\n${all}`);
        assert.equal(round.failed.length, 0);
        assert.equal(listFeats(game, other).length, mine + round.added.length);
        assert.ok(round.added.every(fact => fact.m_Context.m_OwnerRef === other.UniqueId));
        await rebuild(game);
    }
});

test('abilities and buffs toggle and remove', { skip }, async () => {
    const game = await openGame(saves[0]);
    const unit = game.roster.find(candidate => listAbilities(game, candidate).length > 0);
    assert.ok(unit, 'a unit with abilities');
    const abilities = listAbilities(game, unit);
    const [ability] = abilities;
    ability.isActive = !ability.isActive;
    const toggled = ability.isActive;
    assert.equal(removeAbility(game, unit, abilities[abilities.length - 1].fact), true);

    const buffUnit = game.roster.find(candidate => listBuffs(game, candidate).length > 0);
    let buffCount = 0;
    let removedBuff;
    if (buffUnit) {
        const buffs = listBuffs(game, buffUnit);
        buffCount = buffs.length;
        removedBuff = buffs[0].fact.UniqueId;
        if (buffs[1]) buffs[1].isActive = false;
        const timed = buffs.find(buff => buff.durationInRounds !== null);
        if (timed && timed !== buffs[0]) {
            timed.durationInRounds = 9;
            assert.equal(timed.durationInRounds, 9);
        }
        assert.throws(() => { buffs[0].duration = 'soon'; }, RangeError);
        assert.equal(removeBuff(game, buffUnit, buffs[0].fact), true);
    }

    const reopened = await rebuild(game);
    const after = listAbilities(reopened, sameUnit(reopened, unit));
    assert.equal(after.length, abilities.length - 1);
    if (abilities.length > 1) assert.equal(after.find(entry => entry.fact.UniqueId === ability.fact.UniqueId).isActive, toggled);
    if (buffUnit) {
        const buffsAfter = listBuffs(reopened, sameUnit(reopened, buffUnit));
        assert.equal(buffsAfter.length, buffCount - 1);
        assert.ok(!buffsAfter.some(buff => buff.fact.UniqueId === removedBuff));
    }
});

test('experience and respec info are written', { skip }, async () => {
    const game = await openGame(saves[0]);
    const unit = game.mainCharacter;
    setExperience(game, unit, getExperience(game, unit) + 100);
    const expected = getExperience(game, unit);
    assert.throws(() => setExperience(game, unit, -1), RangeError);
    const respec = respecInfo(game, unit);
    if (respec) {
        respec.count = respec.count + 2;
        respec.extra = !respec.extra;
    }
    const level = getLevel(game, unit);
    assert.equal(setLevel(game, unit, level + 1), level, 'the level cannot be raised');
    assert.equal(setLevel(game, unit, 0), level);

    const reopened = await rebuild(game);
    const again = reopened.mainCharacter;
    assert.equal(getExperience(reopened, again), expected);
    assert.equal(getLevel(reopened, again), level);
    if (respec) {
        assert.equal(respecInfo(reopened, again).count, respec.count);
        assert.equal(respecInfo(reopened, again).extra, respec.extra);
    }
});

/** Sum of the ranks of all features: shrinks whenever a feature or a rank is taken away. */
const rankSum = (game, unit) => featFacts(game, unit).reduce((sum, fact) => sum + Math.max(1, num(fact.Rank)), 0);

function careerPath(game, unit) {
    for (const tier of [...ARCHETYPE_TIERS].reverse()) {
        for (const type of tier.types) {
            const feat = featFacts(game, unit, type.careerPathId)[0];
            if (feat) return { tier, type, feat };
        }
    }
    return undefined;
}

test('downgrading one level removes that level\'s selections and what they granted', { skip }, async () => {
    let checked = 0;
    for (const path of saves.slice(0, limit)) {
        const game = await openGame(path);
        const changed = [];
        for (const unit of game.roster.filter(candidate => game.isCharacter(candidate) && game.unitType(candidate) !== UnitType.Pet)) {
            const level = getLevel(game, unit);
            const before = listSelections(game, unit);
            const atLevel = before.filter(entry => !entry.isCreation && entry.level >= level);
            if (level <= 1 || atLevel.length === 0) continue;
            const ranks = rankSum(game, unit);
            const experience = getExperience(game, unit);
            const career = careerPath(game, unit);
            const careerRank = career ? num(career.feat.Rank) : 0;

            assert.equal(downgradeLevel(game, unit), true);
            assert.equal(getLevel(game, unit), level - 1, path);
            assert.equal(getExperience(game, unit), experience);
            const after = listSelections(game, unit);
            assert.equal(after.length, before.length - atLevel.length, path);
            assert.ok(after.every(entry => entry.isCreation || entry.level < level));
            assert.deepEqual(after.filter(entry => entry.isCreation).map(entry => entry.feature), before.filter(entry => entry.isCreation).map(entry => entry.feature));
            assert.ok(rankSum(game, unit) <= ranks - atLevel.length, `${path}: every lost selection costs a feature or a rank`);
            if (career && career.tier.level + careerRank - 1 === level) {
                const now = careerPath(game, unit);
                if (careerRank > 1) assert.equal(num(now.feat.Rank), careerRank - 1);
                else assert.notEqual(now?.type, career.type);
            }
            // No feature keeps a source that points at the removed level.
            for (const fact of featFacts(game, unit)) {
                for (const source of fact.m_Sources ?? []) {
                    if (source?.m_PathRank === undefined || typeof source.m_Blueprint !== 'string') continue;
                    assert.ok(actualLevel(source.m_Blueprint, num(source.m_PathRank)) < level, `${path}: ${fact.Blueprint}`);
                }
                const ranked = (fact.m_Sources ?? []).filter(source => source?.m_FeatureRank !== undefined);
                if (ranked.length > 0) assert.ok(ranked.every(source => num(source.m_FeatureRank) <= num(fact.Rank)), `${path}: ${fact.Blueprint}`);
            }
            changed.push({ id: unit.UniqueId, level: level - 1, selections: after.length, feats: featFacts(game, unit).length });
            checked++;
        }
        if (changed.length === 0) continue;
        const reopened = await rebuild(game);
        for (const expected of changed) {
            const unit = reopened.unitById(expected.id);
            assert.equal(getLevel(reopened, unit), expected.level);
            assert.equal(listSelections(reopened, unit).length, expected.selections);
            assert.equal(featFacts(reopened, unit).length, expected.feats);
        }
    }
    assert.ok(checked > 0, 'no character above level 1 in the saves');
});

test('lowering the level to 1 leaves only creation selections', { skip }, async () => {
    const game = await openGame(saves[0]);
    const unit = game.mainCharacter;
    if (getLevel(game, unit) <= 1) return;
    const career = careerPath(game, unit);
    assert.equal(setLevel(game, unit, 1), 1);
    assert.ok(listSelections(game, unit).every(entry => entry.isCreation));
    if (career && career.tier === ARCHETYPE_TIER1) assert.equal(num(career.feat.Rank), 1);
    const reopened = await rebuild(game);
    assert.equal(getLevel(reopened, reopened.mainCharacter), 1);
});

test('changing the starting archetype returns the character to level 1', { skip }, async () => {
    const game = await openGame(saves[0]);
    const unit = game.mainCharacter;
    const entry = creationSelections(game, unit).find(candidate => candidate.selection.Selection === ARCHETYPE_TIER1.selectionId);
    if (!entry) return;
    const old = findArchetype(ARCHETYPE_TIER1, entry.feature);
    const next = ARCHETYPE_TIER1.types.find(type => type !== old);
    const experience = getExperience(game, unit);
    entry.feature = next.selectionId;

    assert.equal(entry.feature, next.selectionId);
    assert.equal(getLevel(game, unit), 1);
    assert.equal(getExperience(game, unit), experience);
    assert.ok(listSelections(game, unit).every(candidate => candidate.isCreation));
    assert.equal(featFacts(game, unit, next.careerPathId).length, 1);
    assert.equal(featFacts(game, unit, next.selectionId).length, 1);
    for (const id of next.keystoneAbilityIds) assert.equal(featFacts(game, unit, id).length, 1);
    if (old) {
        for (const id of [old.careerPathId, old.selectionId, ...old.keystoneAbilityIds]) assert.equal(featFacts(game, unit, id).length, 0);
    }
    const reopened = await rebuild(game);
    assert.equal(featFacts(reopened, reopened.mainCharacter, next.careerPathId).length, 1);
    assert.equal(getLevel(reopened, reopened.mainCharacter), 1);
});

test('changing a creation selection swaps the granted features', { skip }, async () => {
    const game = await openGame(saves[0]);
    const unit = game.mainCharacter;
    const entry = creationSelections(game, unit).find(candidate => candidate.name === 'Darkest Hour');
    if (!entry || entry.isReadOnly) return;
    const old = entry.feature;
    const next = entry.options.find(option => option.id !== old).id;
    entry.feature = next;
    assert.equal(entry.selection.Feature, next);
    assert.equal(featFacts(game, unit, next).length, 1);
    assert.equal(featFacts(game, unit, old).length, 0);
    const granted = featFacts(game, unit, next)[0];
    assert.deepEqual(Object.keys(granted.m_Sources.at(-1)), ['m_Blueprint', 'm_PathFeatureSource', 'm_PathRank', 'm_FeatureRank']);
    assert.equal(granted.m_Sources.at(-1).m_Blueprint, entry.selection.Path);

    const reopened = await rebuild(game);
    assert.equal(featFacts(reopened, reopened.mainCharacter, next).length, 1);
    assert.equal(creationSelections(reopened, reopened.mainCharacter).find(candidate => candidate.name === 'Darkest Hour').feature, next);
});

test('a Forge World augment is an equipped item that follows the selection', { skip }, async () => {
    const game = await openGame(saves[0]);
    const unit = game.mainCharacter;
    if (!unit || !game.part(unit, PartType.Body)) return;
    const augmentItems = current => current.inventoryItems.filter(item => item?.m_WielderRef === unit.UniqueId
        && FORGE_WORLD.options.some(option => option.item === item.Blueprint));
    const homeworld = creationSelections(game, unit).find(candidate => candidate.name === 'Homeworld');
    if (!homeworld || homeworld.isReadOnly) return;
    const originalHomeworld = homeworld.feature;

    if (originalHomeworld !== FORGE_WORLD.homeworld) homeworld.feature = FORGE_WORLD.homeworld;
    let augment = creationSelections(game, unit).find(candidate => candidate.name === 'Forge World');
    assert.ok(augment, 'the Forge World selection exists');
    const first = FORGE_WORLD.options.find(option => option.grant === augment.feature);
    const second = FORGE_WORLD.options.find(option => option !== first);
    augment.feature = second.grant;

    let items = augmentItems(game);
    assert.equal(items.length, 1);
    const [item] = items;
    assert.equal(item.Blueprint, second.item);
    assert.equal(num(item.m_InventorySlotIndex), -1);
    assert.equal(item.IsNonRemovable, true);
    assert.equal(item.m_FactsAppliedToWielder.length, 3);
    for (const id of [FORGE_WORLD.equipped, FORGE_WORLD.metallicization, second.effect]) {
        const [feat, ...rest] = featFacts(game, unit, id);
        assert.ok(feat && rest.length === 0, id);
        assert.deepEqual(feat.m_Sources, [{ m_EntityRef: item.UniqueId }]);
    }
    assert.equal(featFacts(game, unit, first.effect).length, 0);
    assert.equal(featFacts(game, unit, second.grant).length, 1);
    assert.equal(featFacts(game, unit, first.grant).length, 0);

    let reopened = await rebuild(game);
    let again = reopened.mainCharacter;
    const slots = reopened.partyDoc.get(reopened.part(again, PartType.Body), 'Augments').m_Slots.map(slot => reopened.partyDoc.deref(slot));
    const slot = slots.find(candidate => candidate.Key === FORGE_WORLD.slot);
    assert.equal(reopened.partyDoc.get(slot, 'Value').m_ItemRef, item.UniqueId);
    assert.equal(reopened.inventoryItems.filter(candidate => candidate.UniqueId === item.UniqueId).length, 1);
    assert.equal(featFacts(reopened, again, second.effect).length, 1);

    // Leaving the Forge World takes the item, its slot and its features away.
    const other = SELECTIONS.homeworld.options.find(option => option.id !== FORGE_WORLD.homeworld && option.subSelectionId === null);
    setSelectionFeature(game, unit, homeworld.selection, other.id);
    assert.equal(augmentItems(game).length, 0);
    assert.ok(!creationSelections(game, unit).some(candidate => candidate.name === 'Forge World'));
    for (const id of [FORGE_WORLD.equipped, FORGE_WORLD.metallicization, second.effect, second.grant, FORGE_WORLD.homeworld]) {
        assert.equal(featFacts(game, unit, id).length, 0, id);
    }
    reopened = await rebuild(game);
    again = reopened.mainCharacter;
    const augments = reopened.partyDoc.get(reopened.part(again, PartType.Body), 'Augments');
    assert.ok(!(augments?.m_Slots ?? []).some(candidate => reopened.partyDoc.deref(candidate).Key === FORGE_WORLD.slot));
    assert.equal(creationSelections(reopened, again).find(candidate => candidate.name === 'Homeworld').feature, other.id);
});

// ------------------------------------------------------- synthetic documents
// Ports of the desktop editor's RogueTraderProgressionTests: small hand-made
// documents where every cascade can be followed.

const ORIGIN = '45181a40472441a8904a5282f83693f4';
const FEATURE = 'Kingmaker.UnitLogic.Feature, Code';
const ABILITY = 'Kingmaker.UnitLogic.Abilities.Ability, Code';

const choice = (path, level, id, blueprint, rank = 1) => ({ Path: path, Level: level, Selection: id, Feature: blueprint, Rank: rank });
const feature = (blueprint, id, sources = [], rank = 1) => ({ $type: FEATURE, Blueprint: blueprint, UniqueId: id, Rank: rank, m_Sources: sources });
const ability = (blueprint, id, ...sources) => ({ $type: ABILITY, Blueprint: blueprint, UniqueId: id, m_Sources: sources });
const grant = fact => ({ m_FactRef: { EntityId: 'captain', FactId: fact } });
const pathSource = (path, level, rank) => ({ m_Blueprint: path, m_PathFeatureSource: path, m_PathRank: level, m_FeatureRank: rank });

function syntheticGame({ selections, facts, level, inventory = [], companion = false, parts = [] }) {
    const unit = id => ({
        UniqueId: id,
        Blueprint: 'captain-blueprint',
        $type: 'Kingmaker.EntitySystem.Entities.UnitEntity, Code',
        Facts: { m_Facts: [] },
        Parts: {
            Container: [
                { $type: PartType.Progression, Experience: 500 },
                ...(id === 'captain' ? [{ $type: PartType.Inventory, CollectionConverter: { m_Items: id === 'captain' ? inventory : [] } }] : []),
                { $type: PartType.Body, m_HandsEquipmentSets: [], m_QuickSlots: [] },
                { $type: PartType.Description },
                ...parts,
            ],
        },
    });
    const units = [unit('captain')];
    if (companion) units.push(unit('companion'));
    const target = units[units.length - 1];
    target.Facts.m_Facts = facts;
    target.Parts.Container[0].CharacterLevel = level;
    target.Parts.Container[0].m_Selections = selections;
    return fromParty(JSON.stringify({ m_EntityData: units }));
}

function fromParty(partyText) {
    const save = {
        header: new JsonDoc('header.json', '{"m_DlcRewards":[]}'),
        player: new JsonDoc('player.json', '{"MainCharacter":"captain","StarSystemsState":{}}'),
        party: new JsonDoc('party.json', partyText),
    };
    return new Game(save, blueprints);
}

function reopen(game) {
    assert.deepEqual(game.partyDoc.normalize(), []);
    const reopened = fromParty(game.partyDoc.serialize());
    assert.deepEqual(reopened.partyDoc.normalize(), []);
    return reopened;
}

const named = (game, unit, name) => listSelections(game, unit).filter(entry => entry.name === name);

test('changing starter choices rolls back their grants and keeps independent abilities', () => {
    const priest = 'd840a5dc947546e0b4ac939287191fd8';
    const psyker = '1518d1434ed646039215da3fdda6b096';
    const soldier = '567936698f674003bba05fa02e7130ae';
    const soldierPath = '06f4f78a9c1a472b85cd79a9a142153d';
    const soldierAscension = '7354c0ae9bf84c49adf82f95c05d4d5c';
    const operative = '81c325968f774360a61536404a57c2ec';
    const operativePath = '1529e5a0e7844bf3bb8d0cc0501264d4';
    const warHymnFeat = '33638b28fa5e49748f4a7a5eed5ec035';
    const warHymnAbility = 'c647c1c4a1a14c9cb31217ee439164ff';
    const game = syntheticGame({
        level: 2,
        selections: [
            choice(ORIGIN, 0, 'ff001e095e7240ac99b40ceb2bdadf0a', priest),
            choice(ORIGIN, 0, 'f889a299ac7746cfb9b59438fc79018e', soldier),
            choice(soldierPath, 2, 'choice-one', 'skill', 1),
            choice(soldierPath, 2, 'choice-two', 'skill', 2),
        ],
        facts: [
            feature(priest, 'priest'),
            feature(warHymnFeat, 'hymn-feat', [grant('priest')]),
            ability(warHymnAbility, 'hymn', grant('hymn-feat')),
            ability('shared', 'shared', grant('hymn-feat'), grant('other')),
            feature(soldier, 'soldier'),
            feature(soldierPath, 'path', [], 2),
            feature(soldierAscension, 'ascension', [grant('path')]),
            feature('skill', 'skill', [pathSource(soldierPath, 2, 1), pathSource(soldierPath, 2, 2)], 2),
        ],
    });
    const unit = game.mainCharacter;
    const occupation = () => named(game, unit, 'Occupation')[0];
    const blueprintsOf = type => game.facts(unit, type).map(fact => fact.Blueprint);

    occupation().feature = psyker;
    assert.ok(!blueprintsOf(FactType.Feature).includes(priest));
    assert.ok(!blueprintsOf(FactType.Feature).includes(warHymnFeat));
    assert.ok(!blueprintsOf(FactType.Ability).includes(warHymnAbility));
    assert.ok(blueprintsOf(FactType.Ability).includes('shared'));
    assert.equal(named(game, unit, 'Sanctioned Psyker').length, 1);
    occupation().feature = priest;
    assert.equal(named(game, unit, 'Sanctioned Psyker').length, 0);
    occupation().feature = psyker;
    assert.equal(named(game, unit, 'Sanctioned Psyker').length, 1);
    assert.equal(named(game, unit, 'Sanctioned Psyker')[0].selection.Path, ORIGIN);

    listSelections(game, unit).find(entry => entry.feature === soldier).feature = operative;
    assert.equal(getLevel(game, unit), 1);
    assert.equal(getExperience(game, unit), 500);
    for (const gone of [soldier, soldierPath, soldierAscension, 'skill']) assert.ok(!blueprintsOf(FactType.Feature).includes(gone), gone);
    assert.ok(blueprintsOf(FactType.Feature).includes(operativePath));
    assert.ok(listSelections(game, unit).every(entry => entry.level <= 1));

    const reopened = reopen(game);
    const facts = reopened.facts(reopened.mainCharacter);
    assert.equal(new Set(facts.map(fact => fact.UniqueId)).size, facts.length);
    assert.equal(facts.find(fact => fact.Blueprint === 'shared').m_Sources.length, 1);
});

for (const companion of [false, true]) {
    test(`a Forge World switch writes an equipped item and its effects and removes them on reversal (${companion ? 'companion' : 'main character'})`, () => {
        const fortress = 'b504a419af314de1ab85c86bc8b54907';
        const [analytics, locomotion] = FORGE_WORLD.options;
        const game = syntheticGame({
            level: 1,
            companion,
            selections: [choice(ORIGIN, 0, '10fefb03369d430e88b65aabaf68deac', fortress)],
            facts: [feature(fortress, 'fortress')],
        });
        const unit = game.units.at(-1);
        const has = (current, target, id) => featFacts(current, target, id).length > 0;

        listSelections(game, unit)[0].feature = FORGE_WORLD.homeworld;
        assert.ok(has(game, unit, analytics.effect));
        named(game, unit, 'Forge World')[0].feature = locomotion.grant;
        assert.ok(!has(game, unit, analytics.effect));
        assert.ok(has(game, unit, locomotion.effect));
        assert.equal(game.inventoryItems.length, 1);
        assert.equal(game.inventoryItems[0].m_WielderRef, unit.UniqueId);
        assert.deepEqual(Object.keys(game.inventoryItems[0]), [
            '$type', 'Blueprint', 'OriginalBlueprint', 'm_IsInGame', 'm_Initiative', 'Abilities', 'IsIdentified', 'UniqueId',
            'Facts', 'MainFact', 'Parts', 'm_InventorySlotIndex', 'm_Count', 'm_WielderRef', 'IsNonRemovable', 'm_FactsAppliedToWielder',
        ]);

        const reopened = reopen(game);
        const restored = reopened.units.at(-1);
        const augments = reopened.partyDoc.get(reopened.part(restored, PartType.Body), 'Augments');
        assert.equal(augments.m_Slots.length, 1);
        const slot = reopened.partyDoc.get(augments.m_Slots[0], 'Value');
        assert.equal(slot.m_Active, true);
        const item = reopened.inventoryItems.find(candidate => candidate.UniqueId === slot.m_ItemRef);
        assert.equal(item.Blueprint, locomotion.item);
        assert.ok(has(reopened, restored, locomotion.effect));
        // The definition sits where the file reaches it first; the other place refers to it.
        const inFacts = reopened.factsArray(restored).filter(entry => entry.$ref).length;
        assert.equal(inFacts, companion ? 3 : 0);
        assert.equal(item.m_FactsAppliedToWielder.filter(entry => entry.$ref).length, companion ? 0 : 3);

        named(reopened, restored, 'Homeworld')[0].feature = fortress;
        assert.ok(!has(reopened, restored, locomotion.effect));
        assert.ok(!has(reopened, restored, locomotion.grant));
        assert.equal(reopened.partyDoc.get(reopened.part(restored, PartType.Body), 'Augments').m_Slots.length, 0);
        assert.equal(reopened.inventoryItems.length, 0);
        assert.deepEqual(reopened.partyDoc.normalize(), []);
        reopen(reopened);
    });
}

test('a downgrade keeps shared objects whose first definition was inside a removed fact', () => {
    const path = '06f4f78a9c1a472b85cd79a9a142153d';
    const temporary = feature('temporary', 'temporary');
    temporary.Data = {
        Item: {
            $id: '20',
            Blueprint: 'retained-item',
            UniqueId: 'item',
            Abilities: [{ $id: '21', $type: ABILITY, Blueprint: 'retained-ability', UniqueId: 'ability' }],
        },
    };
    const game = syntheticGame({
        level: 2,
        selections: [choice(path, 2, 'choice', 'temporary')],
        facts: [feature(path, 'career', [], 2), temporary, { $ref: '21' }],
        inventory: [{ $ref: '20' }],
    });
    assert.equal(setLevel(game, game.mainCharacter, 1), 1);
    const reopened = reopen(game);
    assert.ok(listAbilities(reopened, reopened.mainCharacter).some(entry => entry.id === 'retained-ability'));
    assert.ok(reopened.inventoryItems.some(item => item.Blueprint === 'retained-item'));
    assert.ok(!featFacts(reopened, reopened.mainCharacter).some(fact => fact.Blueprint === 'temporary'));
});

test('removing a feat removes what it granted, and only that', () => {
    const game = syntheticGame({
        level: 1,
        selections: [],
        facts: [
            feature('parent', 'parent'),
            feature('child', 'child', [grant('parent')]),
            ability('grandchild', 'grandchild', grant('child')),
            ability('shared', 'shared', grant('child'), grant('elsewhere')),
            { $type: FactType.SoulMark, Blueprint: 'mark', UniqueId: 'mark', m_Sources: [grant('parent')] },
            feature('bystander', 'bystander', [{ m_FactRef: { EntityId: 'someone-else', FactId: 'parent' } }]),
        ],
    });
    const unit = game.mainCharacter;
    const parent = featFacts(game, unit, 'parent')[0];
    assert.equal(removeFeat(game, unit, parent), true);
    assert.deepEqual(game.facts(unit).map(fact => fact.Blueprint), ['shared', 'mark', 'bystander']);
    assert.equal(game.facts(unit)[0].m_Sources.length, 1);
});

test('missing creation selections can be repaired from the features', () => {
    const [, ballistic] = SELECTIONS.attribute1.options;
    const soldier = findArchetype(ARCHETYPE_TIER1, '567936698f674003bba05fa02e7130ae');
    const game = syntheticGame({
        level: 3,
        selections: [],
        facts: [
            feature(FORGE_WORLD.homeworld, 'forge'),
            feature(soldier.selectionId, 'soldier'),
            feature(ballistic.id, 'ballistic', [], 3),
        ],
    });
    const unit = game.mainCharacter;
    assert.equal(game.unitType(unit), UnitType.Companion);
    assert.equal(isSelectionsRepairable(game, unit), true);
    assert.equal(repairSelections(game, unit), true);
    assert.equal(isSelectionsRepairable(game, unit), false);
    assert.equal(repairSelections(game, unit), false);

    const selections = listSelections(game, unit);
    assert.deepEqual(selections.map(entry => entry.selection.Selection), [
        SELECTIONS.homeworld, SELECTIONS.forgeWorld, SELECTIONS.occupation, SELECTIONS.darkestHour, SELECTIONS.momentOfTriumph,
        ARCHETYPE_TIER1, SELECTIONS.attribute1, SELECTIONS.attribute2, SELECTIONS.attribute3, SELECTIONS.attribute4,
        SELECTIONS.attribute5, SELECTIONS.attribute6,
    ].map(definition => definition.selectionId));
    assert.ok(selections.every(entry => entry.isCreation && entry.selection.Path === '68eaf96bad9748739ca44fedc7b5c7c4'));
    assert.deepEqual(Object.keys(selections[0].selection), ['Path', 'Level', 'Selection', 'Feature', 'Rank']);
    assert.equal(selections[0].feature, FORGE_WORLD.homeworld);
    assert.equal(selections[2].feature, SELECTIONS.occupation.options[4].id);
    assert.equal(selections[5].feature, soldier.selectionId);
    // Three ranks of Ballistic Skill fill the first three; the rest keep the defaults (two of each attribute in order).
    const strength = SELECTIONS.attribute1.options[2];
    assert.deepEqual(selections.slice(6).map(entry => entry.feature), [
        ballistic.id, ballistic.id, ballistic.id, ballistic.id, strength.id, strength.id,
    ]);
    // Options the unit had no feature for were granted, with the origin path as their source.
    const occupation = featFacts(game, unit, selections[2].feature)[0];
    assert.deepEqual(occupation.m_Sources, [{
        m_Blueprint: '68eaf96bad9748739ca44fedc7b5c7c4',
        m_PathFeatureSource: '68eaf96bad9748739ca44fedc7b5c7c4',
        m_PathRank: 0,
        m_FeatureRank: 1,
    }]);
    reopen(game);
});

test('archetype tables resolve levels like the desktop editor', () => {
    assert.equal(actualLevel('68eaf96bad9748739ca44fedc7b5c7c4', 0), 0);
    assert.equal(actualLevel('06f4f78a9c1a472b85cd79a9a142153d', 6), 6);
    assert.equal(actualLevel('6f276e8a8e2c4a548504ae39d2a7f22a', 2), 17);
    assert.equal(actualLevel('bcefe9c41c7841c9a99b1dbac1793025', 3), 38);
    assert.equal(ALL_SELECTIONS.length, 14);
    assert.ok(Object.isFrozen(SELECTIONS.occupation.options[0].feats));
    assert.throws(() => { ARCHETYPE_TIER1.types[0].name = 'x'; }, TypeError);
});
