import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Blueprints } from '../public/src/data/blueprints.js';
import { itemStats } from '../tools/extract-gamedata.mjs';

const guid = hex => Buffer.concat([Buffer.from([0x20]), Buffer.from(hex.repeat(32), 'latin1')]);
const int = value => {
    const out = Buffer.alloc(4);
    out.writeInt32LE(value);
    return out;
};
const named = name => Buffer.concat([Buffer.from([name.length]), Buffer.from(name, 'latin1'), Buffer.from('f'.repeat(32), 'latin1')]);

test('weapon stats are read from the tail of the blueprint', () => {
    const values = [7, 9, 10, 0, 5, 15, 16, 24, 6];
    const body = Buffer.concat([
        Buffer.from('header padding'), Buffer.from([1]), ...values.map(int),
        int(1), guid('a'), int(2), Buffer.from([0]), int(0), named('Test_Item'),
    ]);
    assert.deepEqual(itemStats('BlueprintItemWeapon', body, 'Test_Item', () => undefined), ['w', 1, ...values]);
    assert.equal(itemStats('BlueprintItemWeapon', body, 'Other_Item', () => undefined), undefined);
});

test('armour stats include the class of the armour type', () => {
    const body = Buffer.concat([
        Buffer.from('header'), guid('b'), Buffer.from([1]), int(65), Buffer.from([1]), int(3),
        Buffer.from('visual parameters'), int(0), named('Armour_Item'),
    ]);
    const typeBody = Buffer.from('xx HeavyArmour_ArmorType yy');
    assert.deepEqual(itemStats('BlueprintItemArmor', body, 'Armour_Item', () => typeBody), ['a', 'Heavy', 65, 3]);
});

test('stats are labelled, searchable and sortable', () => {
    const blueprints = new Blueprints();
    blueprints.itemStats = new Map([['w', ['w', 0, 7, 9, 10, 0, 0, 0, 1, -1, 0]], ['a', ['a', 'Medium', 40, 2]]]);
    assert.equal(blueprints.statsText('w'), 'Damage 7-9 · Penetration 10% · Range Melee · Hands One');
    assert.equal(blueprints.statsText('a'), 'Class Medium · Armour 40% · Deflection 2');
    assert.equal(blueprints.statsShort('w'), '7-9 dmg · 10% pen · melee · 1H');
    assert.equal(blueprints.statsShort('a'), 'Medium · 40% armour · defl. 2');
    assert.equal(blueprints.statValue('w', 'damage'), 9);
    assert.equal(blueprints.statValue('w', 'ammo'), undefined);
    assert.equal(blueprints.statValue('a', 'armour'), 40);
    assert.deepEqual(blueprints.stats('missing'), []);
});

const statsPath = fileURLToPath(new URL('../public/data/item-stats.json', import.meta.url));
test('the generated stats are well formed', { skip: existsSync(statsPath) ? false : 'data/item-stats.json is missing' }, () => {
    const entries = Object.values(JSON.parse(readFileSync(statsPath, 'utf8')).entries);
    assert.ok(entries.length > 1000);
    for (const entry of entries) {
        assert.ok(['w', 'a', 's'].includes(entry[0]));
        assert.equal(entry.length, { w: 11, a: 4, s: 2 }[entry[0]]);
    }
});
