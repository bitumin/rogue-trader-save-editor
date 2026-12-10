import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { num } from '../public/src/core/lossless-json.js';
import { Blueprints } from '../public/src/data/blueprints.js';
import {
    addColony, availableColonies, colonies, coloniesState, COLONIES, consumableStatus, dynastyTabs, makeConsumableEligible,
} from '../public/src/game/dynasty.js';
import { Game, PartType } from '../public/src/game/game.js';
import {
    addableItemTypes, createItem, findEquipped, inventoryItems, isValidBlueprintId, itemEntry, ItemType, itemScore,
    removeItem, resolveItemType, sortInventory,
} from '../public/src/game/inventory.js';
import { Difficulty, difficultySettings, overviewFields } from '../public/src/game/party.js';
import {
    displayDayHourMinute, groupSaves, mainCharacterName, nextManualSaveName, prepareHeaderForSave, saveSummary,
} from '../public/src/game/save-info.js';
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

/** The first save (newest first) matching the predicate, or undefined. */
async function findGame(predicate) {
    for (const path of saves) {
        const game = await open(path);
        if (predicate(game)) return { game, path };
    }
    return undefined;
}

/** Calls every closure of a field tree once. @returns {number} how many descriptors were visited */
function walk(fields, path = '') {
    let count = 0;
    for (const field of fields) {
        const where = `${path}/${field.label ?? field.kind}`;
        count++;
        assert.equal(typeof field.kind, 'string', where);
        try {
            if (typeof field.get === 'function') {
                const value = field.get();
                if (field.kind === 'integer') assert.ok(Number.isInteger(value), `${where}: ${value}`);
                if (field.kind === 'boolean') assert.equal(typeof value, 'boolean', where);
                if (field.kind === 'text' || field.kind === 'time' || field.kind === 'options') assert.equal(typeof value, 'string', where);
            }
            if (field.kind === 'options') assert.ok(field.options.length > 0, where);
            if (field.kind === 'action') {
                assert.equal(typeof field.run, 'function', where);
                if (field.enabled) assert.equal(typeof field.enabled(), 'boolean', where);
            }
            if (field.kind === 'group') count += walk(field.fields, where);
            if (field.kind === 'list') {
                if (field.add) assert.ok(Array.isArray(field.add.options()), where);
                for (const row of field.rows()) {
                    assert.equal(typeof row.title, 'string', where);
                    count += walk(row.fields, `${where}[${row.title}]`);
                }
            }
        }
        catch (error) {
            error.message = `${where}: ${error.message}`;
            throw error;
        }
    }
    return count;
}

const findField = (fields, label) => {
    for (const field of fields) {
        if (field.label === label && field.kind !== 'group') return field;
        if (field.kind === 'group') {
            const found = findField(field.fields, label);
            if (found) return found;
        }
    }
    return undefined;
};
const findGroup = (fields, label) => fields.find(field => field.kind === 'group' && field.label === label);

test('overview and dynasty field trees can be read for real saves', { skip }, async () => {
    const withColonies = saves.slice(limit).find(path => path.endsWith('ForImport_1.zks'));
    for (const path of [...saves.slice(0, limit), ...(withColonies ? [withColonies] : [])]) {
        const game = await open(path);
        const overview = overviewFields(game);
        assert.deepEqual(overview.map(field => field.label), [
            'Campaign time', 'Playtime (In Game Time in Rogue Trader)', 'Party resources', 'Reputations', 'DLC Rewards', 'Difficulty',
        ]);
        assert.ok(walk(overview) > 40, path);
        const tabs = dynastyTabs(game);
        if (coloniesState(game)) assert.deepEqual(tabs.map(tab => tab.id), ['resources', 'colonies']);
        else assert.deepEqual(tabs, []);
        for (const tab of tabs) walk(tab.fields, tab.label);
        for (const entry of inventoryItems(game)) {
            assert.equal(typeof entry.name, 'string');
            assert.ok(Number.isInteger(entry.count) && Number.isInteger(entry.charges) && Number.isInteger(entry.index));
            assert.ok(!entry.item.m_WielderRef);
        }
        // Reading must not change anything.
        assert.equal(game.save.hasChanges, false, path);
    }
});

test('the difficulty group lists the options in the desktop order', { skip }, async () => {
    const game = await open(saves[0]);
    const difficulty = findGroup(overviewFields(game), 'Difficulty');
    assert.equal(difficulty.collapsible, true);
    assert.deepEqual(difficulty.fields.filter(field => field.kind === 'heading').map(field => field.label),
        ['Progression', 'Combat', 'Party', 'Injuries', 'Party starship', 'Enemy']);
    const values = label => findField(difficulty.fields, label).options.map(option => option.value);
    assert.deepEqual(values('Preset'), ['Story', 'Casual', 'Normal', 'Daring', 'Core', 'Hard', 'Unfair', 'Custom']);
    assert.deepEqual(values('Capacity'), ['Standard', 'Enlarged', 'Reduced']);
    assert.deepEqual(values('Hard CC max rounds'), ['OneRound', 'TwoRounds', 'ThreeRounds', 'Unlimited']);
    assert.deepEqual(values('Space combat difficulty'), [...Difficulty.SpaceCombat]);
    const settings = difficultySettings(game);
    for (const field of difficulty.fields.filter(candidate => candidate.kind === 'options')) {
        assert.ok(field.options.some(option => option.value === field.get()), `${field.label}: ${field.get()}`);
    }
    assert.equal(difficulty.fields.filter(field => field.kind !== 'heading').length, 24);
    assert.equal(findField(difficulty.fields, 'Dodge mod (%)').get(), num(settings.EnemyDodgePercentModifier));
});

test('overview edits write the JSON paths the desktop editor writes', { skip }, async () => {
    const game = await open(saves[0]);
    const { player, header } = game;
    const fields = overviewFields(game);

    findField(fields, 'Scrap').set(4321);
    assert.equal(player.Scrap.m_Value, 4321);
    findField(fields, 'Profit Factor').set('77');
    assert.equal(player.ProfitFactor.InitialValue, 77);
    findField(fields, 'Nav Insights').set(12);
    assert.equal(game.playerDoc.get(player, 'WarpTravelState').NavigatorResource, 12);
    findField(fields, 'Respecs').set(3);
    assert.equal(player.RespecsUsed, 3);

    const reputations = findGroup(fields, 'Reputations').fields;
    const stored = player.FractionsReputation.filter(entry => entry.Key.toLowerCase() !== 'none');
    assert.deepEqual(reputations.map(field => field.label), stored.map(entry => (entry.Key === 'ShipVendor' ? 'Imperial Navy' : entry.Key)));
    const navy = findField(reputations, 'Imperial Navy');
    if (navy) {
        navy.set(555);
        assert.equal(player.FractionsReputation.find(entry => entry.Key === 'ShipVendor').Value, 555);
    }
    reputations[0].set(111);
    assert.equal(stored[0].Value, 111);

    const settings = difficultySettings(game);
    findField(fields, 'Preset').set('Unfair');
    assert.equal(settings.GameDifficulty, 'Unfair');
    findField(fields, 'Skill test mod (%)').set(-15);
    assert.equal(settings.SkillCheckModifier, -15);
    findField(fields, 'Only one save').set(true);
    assert.equal(settings.OnlyOneSave, true);
    assert.throws(() => findField(fields, 'Scrap').set('abc'), RangeError);

    // Playtime goes to the player and to the header; ticks below a millisecond are dropped.
    const playtime = findField(fields, 'Playtime (In Game Time in Rogue Trader)');
    assert.equal(playtime.get(), player.RealTime);
    const realTimeBefore = player.RealTime;
    playtime.set(playtime.get());
    assert.equal(player.RealTime, realTimeBefore, 'setting the same value must not rewrite it');
    playtime.set('2.03:04:05.1234567');
    assert.equal(player.RealTime, '2.03:04:05.1230000');
    assert.equal(header.GameTotalTime, '2.03:04:05.1230000');
    playtime.set('00:59:00');
    assert.equal(player.RealTime, '00:59:00');

    const campaign = findField(fields, 'Campaign time');
    campaign.set('12.30:00:00');
    assert.equal(player.GameTime, '13.06:00:00');
    assert.equal(header.GameTotalTime, '00:59:00');

    const { blob, dangling, changed } = await game.save.build();
    assert.deepEqual(dangling, []);
    assert.ok(changed.includes('header.json') && changed.includes('player.json') && !changed.includes('party.json'));
    const reopened = new Game(await SaveDocument.open(blob), blueprints);
    assert.equal(reopened.player.Scrap.m_Value, 4321);
    assert.equal(reopened.player.RespecsUsed, 3);
    assert.equal(difficultySettings(reopened).GameDifficulty, 'Unfair');
    assert.equal(reopened.player.RealTime, '00:59:00');
    assert.equal(reopened.header.GameTotalTime, '00:59:00');
    assert.equal(reopened.player.GameTime, '13.06:00:00');
});

test('removing a DLC reward also clears it from the claimed rewards', { skip }, async t => {
    const found = await findGame(game => game.headerDoc.items(game.header.m_DlcRewards)
        .some(reward => game.player.ClaimedDlcRewards?.includes(reward.guid)));
    if (!found) return t.skip('no save with a claimed DLC reward');
    const { game } = found;
    const guid = game.player.ClaimedDlcRewards[0];
    const dlc = findField(findGroup(overviewFields(game), 'DLC Rewards').fields, 'DLC Rewards');
    assert.equal(dlc.add, undefined, 'rewards can only be removed');
    const before = dlc.rows().length;
    const index = game.header.m_DlcRewards.findIndex(reward => game.headerDoc.deref(reward).guid === guid);
    dlc.rows()[index].remove();
    assert.equal(dlc.rows().length, before - 1);
    assert.ok(!game.header.m_DlcRewards.some(reward => game.headerDoc.deref(reward).guid === guid));
    assert.ok(!game.player.ClaimedDlcRewards.includes(guid));
    const { blob, dangling } = await game.save.build();
    assert.deepEqual(dangling, []);
    const reopened = await SaveDocument.open(blob);
    assert.equal(reopened.header.root.m_DlcRewards.length, before - 1);
});

test('adding and removing an item leaves party.json byte-identical', { skip }, async () => {
    for (const path of saves.slice(0, Math.min(limit, 3))) {
        const game = await open(path);
        const before = inventoryItems(game);
        if (before.length === 0) continue;
        const template = before[0].item;
        const raw = createItem(game, template.Blueprint, template.$type);
        assert.equal(inventoryItems(game).length, before.length + 1, path);
        assert.equal(game.partyDoc.hasChanges, true);
        assert.equal(removeItem(game, raw), true);
        assert.equal(removeItem(game, raw), false);
        assert.equal(inventoryItems(game).length, before.length);
        assert.equal(game.partyDoc.serialize(), game.partyDoc.originalText, path);

        // The entry's own remove does the same.
        const entry = itemEntry(game, createItem(game, template.Blueprint, 'Simple'));
        assert.equal(entry.remove(), true);
        assert.equal(game.partyDoc.serialize(), game.partyDoc.originalText, path);
    }
});

test('a new item is written with the desktop template and survives a save', { skip }, async t => {
    const game = await open(saves[0]);
    const doc = game.partyDoc;
    const all = game.inventoryItems;
    const maxSlot = Math.max(-1, ...all.map(existing => num(existing.m_InventorySlotIndex)));
    const maxId = doc.maxId;

    // One item per item class that occurs in the save, so each can be compared with a real one.
    const added = [];
    for (const type of Object.values(ItemType)) {
        const existing = all.find(candidate => candidate.$type === type.typeRef);
        if (!existing) continue;
        added.push({ raw: createItem(game, existing.Blueprint, type), existing, type });
    }
    assert.ok(added.length > 0);

    const first = added[0].raw;
    assert.deepEqual(Object.keys(first).filter(key => key !== 'Charges'), [
        '$type', 'Blueprint', 'OriginalBlueprint', 'm_IsInGame', 'm_Initiative', 'Abilities', 'IsIdentified', 'UniqueId',
        'Facts', 'MainFact', 'Parts', 'm_InventorySlotIndex', 'm_Count',
    ]);
    assert.equal(first.m_InventorySlotIndex, maxSlot + 1);
    assert.equal(added.at(-1).raw.m_InventorySlotIndex, maxSlot + added.length);
    const fact = first.Facts.m_Facts[0];
    assert.deepEqual(Object.keys(fact), ['$id', '$type', 'm_Components', 'Blueprint', 'UniqueId', 'IsActive']);
    assert.equal(fact.$id, String(maxId + 1));
    assert.deepEqual(first.MainFact, { $ref: fact.$id });
    assert.match(first.UniqueId, /^[0-9a-f]{32}$/);
    assert.notEqual(first.UniqueId, fact.UniqueId);
    for (const { raw, type } of added) {
        assert.equal(raw.$type, type.typeRef);
        assert.equal('Charges' in raw, type === ItemType.Usable);
        assert.equal(raw.m_Count, 1);
    }

    const { blob, dangling, changed } = await game.save.build();
    assert.deepEqual(dangling, []);
    assert.ok(changed.includes('party.json'));
    const reopened = new Game(await SaveDocument.open(blob), blueprints);
    assert.deepEqual(reopened.partyDoc.normalize(), []);
    for (const { raw, existing } of added) {
        const stored = reopened.inventoryItems.find(candidate => candidate.UniqueId === raw.UniqueId);
        assert.ok(stored, 'the new item is in the rebuilt save');
        assert.equal(reopened.partyDoc.deref(stored.MainFact), stored.Facts.m_Facts[0]);
        assert.ok(inventoryItems(reopened).some(entry => entry.uniqueId === raw.UniqueId));

        // The desktop template is a subset of what the game writes, in another
        // order (Json.NET does not care about property order beyond $id/$type).
        const expected = Object.keys(reopened.inventoryItems.find(candidate => candidate.UniqueId === existing.UniqueId));
        const actual = Object.keys(stored);
        const missing = expected.filter(key => !actual.includes(key));
        const extra = actual.filter(key => !expected.includes(key));
        const common = expected.filter(key => actual.includes(key));
        const sameOrder = common.join() === actual.filter(key => expected.includes(key)).join();
        t.diagnostic(`${raw.$type}: missing [${missing.join(', ')}]; extra [${extra.join(', ')}]; shared keys in game order: ${sameOrder}`);
        assert.deepEqual(extra, [], 'the template has no property the game does not write');
        assert.equal(actual[0], '$type');
    }
});

test('item types, search and blueprint id validation', { skip }, async () => {
    assert.equal(isValidBlueprintId('3a849d3674644c0085d5099ccf6813df'), true);
    assert.equal(isValidBlueprintId('3A849D3674644C0085D5099CCF6813DF'), true);
    assert.equal(isValidBlueprintId('3a849d36-7464-4c00-85d5-099ccf6813df'), false);
    assert.equal(isValidBlueprintId('3a849d3674644c0085d5099ccf6813d'), false);
    assert.equal(isValidBlueprintId(''), false);
    assert.equal(isValidBlueprintId(null), false);
    assert.equal(resolveItemType('BlueprintItemAugment'), ItemType.Simple);
    assert.equal(resolveItemType('BlueprintItemArmorPlating'), ItemType.StarshipAugerArray);
    assert.equal(resolveItemType('Kingmaker.Items.ItemEntityUsable, Code'), ItemType.Usable);
    assert.equal(resolveItemType('BlueprintFeature'), undefined);
    const types = addableItemTypes();
    assert.equal(types.length, 24);
    assert.deepEqual(types[0], { type: 'BlueprintItemEquipmentFeet', label: 'Feet' });
    assert.deepEqual(types[11], { type: 'BlueprintItem', label: 'Other' });
    for (const { type } of types) assert.ok(resolveItemType(type), type);

    const game = await open(saves[0]);
    assert.throws(() => createItem(game, 'not a blueprint'), /32 hexadecimal/);
    if (!blueprints.has('00000000000000000000000000000000')) {
        assert.throws(() => createItem(game, '00000000000000000000000000000000'), /could not be found/);
    }
    assert.equal(game.partyDoc.hasChanges, false);

    const entries = inventoryItems(game);
    assert.deepEqual(sortInventory(entries, '').map(entry => entry.index), entries.map(entry => entry.index).sort((a, b) => a - b));
    const target = entries.at(-1);
    assert.equal(sortInventory(entries, target.blueprintId.toUpperCase())[0].blueprintId, target.blueprintId);
    assert.ok(itemScore(target, target.blueprintId) >= 300);
    assert.equal(itemScore(target, 'no such item anywhere'), 0);

    // Stack size and charges: whole numbers only; Rogue Trader has no minimum.
    assert.equal(target.setCount(7), null);
    assert.equal(target.item.m_Count, 7);
    assert.equal(typeof target.setCount('1.5'), 'string');
    assert.equal(typeof target.setCount(''), 'string');
    assert.equal(target.item.m_Count, 7);
    const usable = entries.find(entry => entry.isChargeable);
    if (usable) {
        assert.equal(usable.setCharges('4'), null);
        assert.equal(usable.item.Charges, 4);
    }

    const equipped = game.inventoryItems.find(raw => num(raw.m_InventorySlotIndex) < 0);
    if (equipped) assert.equal(findEquipped(game, equipped.UniqueId).item, equipped);
    assert.equal(findEquipped(game, target.uniqueId), null);
    assert.equal(findEquipped(game, ''), null);
    assert.equal(findEquipped(game, 42), null);
});

test('a colony can be added and removed', { skip }, async t => {
    const definition = COLONIES[0];
    const found = await findGame(game => Array.isArray(coloniesState(game)?.Colonies)
        && !colonies(game).some(({ colony }) => colony.Blueprint === definition.blueprintId));
    if (!found) return t.skip('no save with a colony list that lacks the built-in colony');
    const { game, path } = found;
    const doc = game.playerDoc;
    const countBefore = colonies(game).length;
    const maxId = doc.maxId;

    const list = dynastyTabs(game).find(tab => tab.id === 'colonies').fields[0];
    assert.deepEqual(list.add.options().map(option => option.value), [definition.blueprintId]);
    list.add.add(definition.blueprintId);
    assert.deepEqual(availableColonies(game), []);
    assert.equal(list.rows().length, countBefore + 1);

    const { entry, colony } = colonies(game).at(-1);
    assert.deepEqual(Object.keys(entry), ['$id', 'Area', 'Planet', 'Colony']);
    assert.equal(entry.$id, String(maxId + 1));
    assert.equal(colony.$id, String(maxId + 2 + definition.events.length));
    assert.deepEqual(Object.keys(colony), [
        '$id', 'Projects', 'Planet', 'Blueprint', 'Contentment', 'Efficiency', 'Security', 'AvailableProducedResources',
        'InitialResources', 'UsedProducedResources', 'ColonyTraits', 'm_CurrentEvent', 'AllEventsForColony',
        'm_NotStartedEvents', 'StartedEvents', 'StartedChronicles', 'Chronicles', 'LootToReceive', 'Consumables',
        'FinishedProjectsSinceLastVisit',
    ]);
    assert.deepEqual(colony.Contentment, { InitialValue: 0, MinValue: 0, MaxValue: 10 });
    assert.notEqual(colony.AvailableProducedResources, colony.InitialResources);
    assert.deepEqual(colony.InitialResources, [{ Key: definition.resources[0].blueprint, Value: 1 }]);
    assert.deepEqual(Object.keys(colony.LootToReceive), ['m_Items', 'm_Cargo', 'm_Colony']);
    assert.deepEqual(colony.LootToReceive.m_Colony, { $ref: colony.$id });
    assert.equal(colony.AllEventsForColony.length, definition.events.length);
    assert.deepEqual(Object.keys(colony.AllEventsForColony[1]), ['$id', 'm_ColonyEvent', 'Segments']);
    assert.equal(colony.m_NotStartedEvents.length, definition.events.length);

    // Every field of the new colony can be read and edited.
    const row = list.rows().at(-1);
    walk(row.fields, 'new colony');
    findField(row.fields, 'Complacency').set(4);
    assert.equal(colony.Contentment.InitialValue, 4);
    findField(row.fields, 'Foundation Time').set('3.00:00:00');
    assert.equal(colony.ColonyFoundationTime, '3.00:00:00');
    const initial = findField(findGroup(findGroup(row.fields, 'Resources').fields, 'Initial').fields, 'Initial');
    initial.rows()[0].fields[0].set(9);
    assert.equal(colony.InitialResources[0].Value, 9);
    assert.equal(colony.AvailableProducedResources[0].Value, 1);
    const projects = findField(findGroup(row.fields, 'Projects').fields, 'Projects');
    projects.add.add('0e0dbf4dd52545ad82f58eba241bb61b');
    assert.deepEqual(Object.keys(colony.Projects[0]), ['Blueprint', 'StartTime', 'IsFinished', 'UsedResourcesFromPool', 'ProducedResourcesWithoutModifiers', 'ResourceShortage']);
    assert.equal(projects.rows().length, 1);
    projects.rows()[0].fields[1].set(false);
    assert.equal(colony.Projects[0].IsFinished, false);
    projects.rows()[0].remove();
    assert.equal(colony.Projects.length, 0);

    const { blob, dangling } = await game.save.build();
    assert.deepEqual(dangling, [], path);
    const reopened = new Game(await SaveDocument.open(blob), blueprints);
    assert.deepEqual(reopened.playerDoc.normalize(), []);
    const stored = colonies(reopened).find(candidate => candidate.colony.Blueprint === definition.blueprintId);
    assert.ok(stored);
    assert.equal(colonies(reopened).length, countBefore + 1);
    const rdoc = reopened.playerDoc;
    assert.equal(rdoc.get(stored.colony, 'm_CurrentEvent').m_ColonyEvent.guid, definition.events[0].blueprint);
    assert.deepEqual(rdoc.items(stored.colony.AllEventsForColony).map(event => event.m_ColonyEvent.guid), definition.events.map(event => event.blueprint));
    assert.equal(rdoc.deref(stored.colony.m_NotStartedEvents[0]), rdoc.get(stored.colony, 'm_CurrentEvent'));
    assert.equal(rdoc.get(stored.colony.LootToReceive, 'm_Colony'), stored.colony);
    assert.equal(stored.colony.Contentment.InitialValue, 4);

    // Removing it again restores the original document.
    const fresh = await open(path);
    const freshList = dynastyTabs(fresh).find(tab => tab.id === 'colonies').fields[0];
    freshList.add.add(definition.blueprintId);
    assert.equal(fresh.playerDoc.hasChanges, true);
    freshList.rows().at(-1).remove();
    assert.equal(colonies(fresh).length, countBefore);
    assert.equal(fresh.playerDoc.serialize(), fresh.playerDoc.originalText);
    assert.throws(() => addColony(fresh, 'ffffffffffffffffffffffffffffffff'), /no colony definition/);
});

test('dynasty resources and colony consumables', { skip }, async t => {
    const found = await findGame(game => colonies(game).some(({ colony }) => colony.Consumables?.length > 0));
    if (!found) return t.skip('no save with colony consumables');
    const { game } = found;
    const doc = game.playerDoc;
    const state = coloniesState(game);
    const [resources, places] = dynastyTabs(game);

    const productivity = resources.fields[0];
    assert.equal(productivity.get(), num(state.MinerProductivity.InitialValue));
    assert.equal(productivity.max, num(state.MinerProductivity.MaxValue));
    productivity.set(150);
    assert.equal(state.MinerProductivity.InitialValue, 150);

    const notFromColonies = findGroup(resources.fields, 'Not from colonies').fields[0];
    const pairs = state.ResourcesNotFromColonies.length;
    notFromColonies.rows()[0].fields[0].set(41);
    assert.equal(state.ResourcesNotFromColonies[0].Value, 41);
    notFromColonies.add.add('00000000000000000000000000000001');
    assert.deepEqual(state.ResourcesNotFromColonies.at(-1), { Key: '00000000000000000000000000000001', Value: 1 });
    notFromColonies.rows().at(-1).remove();
    assert.equal(state.ResourcesNotFromColonies.length, pairs);

    const miners = findGroup(resources.fields, 'Miners').fields[0];
    assert.equal(miners.add, undefined);
    assert.equal(miners.rows().length, state.Miners.length);
    if (state.Miners.length > 0) {
        assert.equal(miners.rows()[0].fields[0].set, undefined, 'miner counts are read-only');
        const count = state.Miners.length;
        miners.rows()[0].remove();
        assert.equal(state.Miners.length, count - 1);
    }

    // A stat's label carries its modifier total.
    const rows = places.fields[0].rows();
    const first = colonies(game)[0].colony;
    const total = doc.items(doc.get(first, 'Contentment').Modifiers).reduce((sum, modifier) => sum + num(modifier.Value), 0);
    assert.equal(rows[0].fields[2].label, total > 0 ? `Complacency +${Math.round(total)}` : 'Complacency');

    const { colony } = colonies(game).find(candidate => candidate.colony.Consumables?.length > 0);
    const consumable = doc.deref(colony.Consumables[0]);
    const before = consumable.LastRefill;
    const status = consumableStatus(game, colony, consumable);
    t.diagnostic(`consumable ${consumable.Item}: last refill ${before}, unclaimed ${status.unclaimed}, eligible ${status.canMakeEligible}, ready ${status.readyTime}`);
    assert.equal(typeof status.unclaimed, 'number');
    const changed = makeConsumableEligible(game, colony, consumable);
    assert.equal(changed, status.canMakeEligible);
    if (changed) {
        assert.equal(consumable.LastRefill, status.readyTime);
        assert.equal(consumableStatus(game, colony, consumable).canMakeEligible, false, 'a due reward cannot be made due again');
    }
    else {
        assert.equal(consumable.LastRefill, before);
    }

    // Deterministic check of the rule on a synthetic consumable in the same colony.
    game.player.GameTime = '20.00:00:00';
    const medkit = { Item: 'medkit', LastRefill: '19.00:00:00', SegmentsToRefill: 9, MaxCount: 5 };
    const capped = { Item: 'grenade', LastRefill: '19.00:00:00', SegmentsToRefill: 9, MaxCount: 2 };
    const fake = { Consumables: [medkit, capped], LootToReceive: { m_Items: { m_Items: [{ Blueprint: 'grenade', m_Count: 2 }] } } };
    assert.deepEqual(consumableStatus(game, fake, medkit), { unclaimed: 0, canMakeEligible: true, readyTime: '17.00:00:00' });
    assert.equal(consumableStatus(game, fake, capped).canMakeEligible, false);
    assert.equal(makeConsumableEligible(game, fake, capped), false);
    assert.equal(makeConsumableEligible(game, fake, medkit), true);
    assert.equal(medkit.LastRefill, '17.00:00:00');
    assert.equal(consumableStatus(game, fake, medkit).canMakeEligible, false);
    assert.equal(consumableStatus(game, { Consumables: [medkit] }, medkit).unclaimed, null);

    const { dangling } = await game.save.build();
    assert.deepEqual(dangling, []);
});

test('save summaries and header updates on save', { skip }, async () => {
    const game = await open(saves[0]);
    const header = game.header;
    const summary = saveSummary(header, blueprints);
    assert.equal(summary.name, header.Name);
    assert.equal(summary.playerCharacterName, header.PlayerCharacterName);
    assert.equal(summary.gameId, header.GameId);
    assert.equal(summary.type, header.Type);
    assert.match(summary.gameTime, /^\d+d \d+h \d+min$/);
    assert.match(summary.realTime, /^\d+d \d+h \d+min$/);
    assert.ok(Number.isFinite(summary.systemSaveTimeMs));
    assert.equal(summary.areaName, blueprints.name(header.Area));

    // Saving an untouched save back to its own file changes nothing.
    const name = mainCharacterName(game);
    assert.equal(name, game.part(game.mainCharacter, PartType.Description).CustomName);
    prepareHeaderForSave(game);
    assert.equal(game.headerDoc.hasChanges, false);

    // Rename the main character and move the clock: new name, new GameId, synced time.
    const gameId = header.GameId;
    const gameTime = game.player.GameTime;
    game.part(game.mainCharacter, PartType.Description).CustomName = `${name} the Second`;
    game.player.GameTime = '5.01:02:03.5000000';
    let undo = prepareHeaderForSave(game);
    assert.equal(header.PlayerCharacterName, `${name} the Second`);
    assert.match(header.GameId, /^[0-9a-f]{32}$/);
    assert.notEqual(header.GameId, gameId);
    assert.equal(header.GameSaveTime, '5.01:02:03.5000000');
    undo();
    assert.equal(game.headerDoc.serialize(), game.headerDoc.originalText);

    // A change of letter case only is not a rename.
    game.part(game.mainCharacter, PartType.Description).CustomName = name.toUpperCase();
    game.player.GameTime = gameTime;
    prepareHeaderForSave(game);
    assert.equal(game.headerDoc.hasChanges, false);
    assert.equal(header.GameId, gameId);
    // The opened name can also be supplied by the caller.
    undo = prepareHeaderForSave(game, { openedCharacterName: 'Somebody Else' });
    assert.equal(header.PlayerCharacterName, name.toUpperCase());
    undo();

    // Save as a new file: a manual save named after the file.
    undo = prepareHeaderForSave(game, { fileName: 'Before the fight.zks' });
    assert.equal(header.Type, 'Manual');
    assert.equal(header.QuickSaveNumber, 0);
    assert.equal(header.Name, 'Before the fight');
    undo();
    undo = prepareHeaderForSave(game, { fileName: 'Manual_18_Before_the_fight.zks', name: 'Before the fight' });
    assert.equal(header.Name, 'Before the fight');
    undo();
    // Save over another save: keep that save's identity in the load screen.
    undo = prepareHeaderForSave(game, { targetHeader: { Type: 'Quick', Name: 'Quicksave2', QuickSaveNumber: 3 }, fileName: 'ignored.zks' });
    assert.deepEqual([header.Type, header.Name, header.QuickSaveNumber], ['Quick', 'Quicksave2', 3]);
    undo();
    assert.equal(game.headerDoc.serialize(), game.headerDoc.originalText);

    const summaries = [];
    for (const path of saves.slice(0, limit)) summaries.push({ path, summary: saveSummary((await open(path)).header, blueprints) });
    const groups = groupSaves(summaries);
    assert.equal(groups.reduce((sum, group) => sum + group.saves.length, 0), summaries.filter(save => save.summary.gameId).length);
    for (const group of groups) {
        assert.ok(group.saves.every(save => save.summary.gameId === group.gameId));
        assert.equal(group.saves[0].summary.systemSaveTimeMs, Math.max(...group.saves.map(save => save.summary.systemSaveTimeMs)));
    }
});

test('manual save names follow the game convention', () => {
    const existing = ['Manual_4_Rykad.zks', 'Manual_17_Sotto_s_Tomb.zks', 'manual_3_x.zks', 'Manual_99.zks', 'Manual_x_y.zks', 'Quick_120.zks', 'Manual_50_a.zks.bck'];
    assert.equal(nextManualSaveName(existing, 'Before the fight'), 'Manual_18_Before_the_fight.zks');
    assert.equal(nextManualSaveName(existing, 'Before the fight.zks'), 'Manual_18_Before_the_fight.zks');
    assert.equal(nextManualSaveName(existing, 'v1.2 run'), 'Manual_18_v1_2_run.zks');
    assert.equal(nextManualSaveName(existing, 'Manual_7_Mine'), 'Manual_7_Mine.zks');
    assert.equal(nextManualSaveName(existing, 'Manual_4_Rykad.zks'), 'Manual_4_Rykad.zks');
    assert.equal(nextManualSaveName(existing, 'Quick_120.zks'), 'Quick_120.zks');
    assert.equal(nextManualSaveName([], 'First'), 'Manual_1_First.zks');
    assert.equal(displayDayHourMinute('2022.00:02:24.0559117'), '2022d 0h 2min');
    assert.equal(displayDayHourMinute('12:28:07.8500000'), '0d 12h 28min');
    assert.equal(displayDayHourMinute(undefined), '0d 0h 0min');
});
