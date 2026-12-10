// The Dynasty page: colony resources, miners and colonies (player.json
// `ColoniesState`).
//
// Ported from W40KRTGameManagementModel.cs, W40KRTGameManagementPlaceModelEntry.cs,
// W40KRTGameManagementPlaceModelEntryWriter.cs, W40KRTGameManagementPlaceIntDataEntry.cs,
// W40KRTColonyConsumableModel.cs and GameDataListOfKeyValueOfInt.cs.

import { num } from '../core/lossless-json.js';
import { parseTimeSpan } from '../core/timespan.js';
import { action, boolean, group, integer, list, text } from './fields.js';
import { INT_MAX, intField, readTime, timeField, toInt } from './party.js';

/** Rogue Trader measures colony cooldowns in eight-hour campaign segments. */
const HOURS_PER_SEGMENT = 8;
const TICKS_PER_SECOND = 10_000_000n;
const TICKS_PER_HOUR = 3600n * TICKS_PER_SECOND;

/**
 * Colonies the editor can found: a colony's state cannot be derived from the
 * blueprint index, so each one is spelled out (same table as the desktop editor).
 */
export const COLONIES = Object.freeze([
    Object.freeze({
        blueprintId: '883a5e2be9384e9f941ec3abf65f5d73',
        areaId: 'd738b19f167343f6a975a8f3398571d3',
        planetId: 'bbc87ed0a043441589c8db7f8657a8df',
        resources: Object.freeze([
            Object.freeze({ blueprint: '7d5cb1d2264a40d8bff8350a8a09a464', count: 1 }),
        ]),
        events: Object.freeze([
            Object.freeze({ blueprint: '899737234f8a4895898ecd649cc197ed', segments: 1000 }),
            Object.freeze({ blueprint: 'e7552c4110ea4cd0b1edaf7f78413a7b', segments: 1250 }),
            Object.freeze({ blueprint: 'a32805098cc446c6964bbbefab263131', segments: 1500 }),
            Object.freeze({ blueprint: '097e2cd0274344819da1a46779560b36', segments: 2500 }),
            Object.freeze({ blueprint: 'b89c52fc70cc4862aa96c8ac0c3e407d', segments: 2750 }),
            Object.freeze({ blueprint: '408f8a033ea54a0e9600d79f41631ee9', segments: 3000 }),
            Object.freeze({ blueprint: '71201d62ee314dc4a3a899ac1b4f2e22', segments: 3500 }),
            Object.freeze({ blueprint: '43ba5100cc014bf7ad26873adb58b1a1', segments: 5500 }),
            Object.freeze({ blueprint: 'b42a92c6b12c4704b8e2ee425bdf5091', segments: 1750 }),
            Object.freeze({ blueprint: 'c7f729920ae84735a050a3e0395fc9cd', segments: 2250 }),
        ]),
    }),
]);

/** A TimeSpan string as .NET ticks (100 ns units). */
function toTicks(value) {
    const parts = parseTimeSpan(value);
    const seconds = BigInt(parts.days) * 86400n + BigInt(parts.hours) * 3600n + BigInt(parts.minutes) * 60n + BigInt(parts.seconds);
    const ticks = seconds * TICKS_PER_SECOND + BigInt(parts.fraction.padEnd(7, '0') || '0');
    return parts.negative ? -ticks : ticks;
}

/** Ticks as a TimeSpan string in .NET's constant format: [-][d.]hh:mm:ss[.fffffff] */
function fromTicks(ticks) {
    const negative = ticks < 0n;
    let rest = negative ? -ticks : ticks;
    const fraction = rest % TICKS_PER_SECOND;
    rest /= TICKS_PER_SECOND;
    const seconds = rest % 60n;
    rest /= 60n;
    const minutes = rest % 60n;
    rest /= 60n;
    const hours = rest % 24n;
    const days = rest / 24n;
    const pad = value => String(value).padStart(2, '0');
    return `${negative ? '-' : ''}${days > 0n ? `${days}.` : ''}${pad(hours)}:${pad(minutes)}:${pad(seconds)}${fraction > 0n ? `.${String(fraction).padStart(7, '0')}` : ''}`;
}

/** Removes the array item that is (or refers to) `target`. */
function removeFrom(doc, array, target) {
    if (!Array.isArray(array)) return false;
    const index = array.findIndex(item => doc.deref(item) === target);
    if (index < 0) return false;
    array.splice(index, 1);
    return true;
}

/** The player's `ColoniesState`, or undefined before colonisation is unlocked. */
export function coloniesState(game) {
    return game.playerDoc.get(game.player, 'ColoniesState') ?? undefined;
}

/**
 * The colony entries of the save. Each has the wrapper stored in
 * `ColoniesState.Colonies` (`Area`, `Planet`) and its `Colony` object.
 * @param {import('./game.js').Game} game
 * @returns {{ entry: object, colony: object }[]}
 */
export function colonies(game) {
    const doc = game.playerDoc;
    return doc.items(coloniesState(game)?.Colonies)
        .map(entry => ({ entry, colony: doc.get(entry, 'Colony') }))
        .filter(({ entry, colony }) => entry && colony);
}

/**
 * Colonies from the built-in table that the save does not have yet.
 * @param {import('./game.js').Game} game
 * @returns {import('./fields.js').Option[]}
 */
export function availableColonies(game) {
    const existing = new Set(colonies(game).map(({ colony }) => colony.Blueprint));
    return COLONIES
        .filter(definition => !existing.has(definition.blueprintId))
        .map(definition => ({ value: definition.blueprintId, label: game.blueprints.name(definition.blueprintId) }));
}

/**
 * Founds a colony from the built-in table and returns its wrapper entry.
 * @param {import('./game.js').Game} game
 * @param {string} blueprintId a `blueprintId` of COLONIES
 * @returns {object} the new item of `ColoniesState.Colonies`
 */
export function addColony(game, blueprintId) {
    const definition = COLONIES.find(candidate => candidate.blueprintId === blueprintId);
    if (!definition) throw new Error(`The editor has no colony definition for blueprint ${blueprintId}.`);
    const state = coloniesState(game);
    if (!state || !Array.isArray(state.Colonies)) throw new Error('This save has no colony list.');

    const doc = game.playerDoc;
    const valueSection = () => ({ InitialValue: 0, MinValue: 0, MaxValue: 10 });
    const resources = () => definition.resources.map(resource => ({ Key: resource.blueprint, Value: resource.count }));

    // Ids are handed out in the desktop editor's order: wrapper, events, colony.
    const entry = doc.create({ Area: definition.areaId, Planet: definition.planetId });
    const events = definition.events.map(event => doc.create({
        m_ColonyEvent: { guid: event.blueprint },
        Segments: event.segments,
    }));
    const colony = doc.create({
        Projects: [],
        Planet: definition.planetId,
        Blueprint: definition.blueprintId,
        Contentment: valueSection(),
        Efficiency: valueSection(),
        Security: valueSection(),
        AvailableProducedResources: resources(),
        InitialResources: resources(),
        UsedProducedResources: [],
        ColonyTraits: [],
    });
    // The first event is referenced before `AllEventsForColony` defines it;
    // JsonDoc moves the definition in front of its references when saving.
    if (events.length > 0) colony.m_CurrentEvent = doc.ref(events[0]);
    colony.AllEventsForColony = events;
    colony.m_NotStartedEvents = events.map(event => doc.ref(event));
    colony.StartedEvents = [];
    colony.StartedChronicles = [];
    colony.Chronicles = [];
    colony.LootToReceive = { m_Items: { m_Items: [] }, m_Cargo: [], m_Colony: doc.ref(colony) };
    colony.Consumables = [];
    colony.FinishedProjectsSinceLastVisit = [];
    entry.Colony = colony;

    state.Colonies.push(entry);
    return entry;
}

/**
 * Removes a colony wrapper entry from the save.
 * @returns {boolean} whether it was found
 */
export function removeColony(game, entry) {
    return removeFrom(game.playerDoc, coloniesState(game)?.Colonies, entry);
}

/** Sum of a value section's modifiers, rounded like the desktop editor (half to even). */
function modifierTotal(doc, section) {
    const total = doc.items(section?.Modifiers).reduce((sum, modifier) => sum + num(modifier?.Value), 0);
    const floor = Math.floor(total);
    const diff = total - floor;
    if (diff === 0.5) return floor % 2 === 0 ? floor : floor + 1;
    return Math.round(total);
}

/**
 * A colony stat (`{ InitialValue, MinValue, MaxValue, Modifiers }`). The label
 * shows the modifier total; a missing section is read-only.
 */
function statField(doc, label, owner) {
    const section = owner();
    const modifiers = modifierTotal(doc, section);
    return integer(
        modifiers > 0 ? `${label} +${modifiers}` : label,
        () => num(owner()?.InitialValue),
        section ? value => {
            const target = owner();
            if (target) target.InitialValue = toInt(value);
        } : undefined,
        { min: num(section?.MinValue), max: num(section?.MaxValue) },
    );
}

/**
 * A list of `{ Key: blueprint, Value: count }` pairs with add and remove.
 * Without the array in the save the list is empty and cannot be extended.
 */
function keyValueList(game, label, array, itemName, blueprintType) {
    const doc = game.playerDoc;
    const entries = () => doc.items(array()).filter(Boolean);
    const rows = () => entries().map(entry => ({
        title: game.blueprints.name(entry.Key),
        fields: [intField('Count', () => entry, 'Value', { min: 1 })],
        remove: () => removeFrom(doc, array(), entry),
    }));
    const add = Array.isArray(array()) ? {
        itemName,
        options: () => {
            const current = new Set(entries().map(entry => entry.Key));
            return game.blueprints.ofType(blueprintType)
                .filter(blueprint => !current.has(blueprint.id))
                .map(blueprint => ({ value: blueprint.id, label: blueprint.displayName }));
        },
        add: blueprintId => {
            const target = array();
            if (Array.isArray(target)) target.push({ Key: blueprintId, Value: 1 });
        },
    } : undefined;
    return list(label, rows, { add });
}

function minerList(game, state) {
    const doc = game.playerDoc;
    const rows = () => doc.items(state().Miners).filter(Boolean).map(miner => ({
        title: `${game.blueprints.name(miner.Resource)} - ${game.blueprints.name(miner.Sso)}`,
        fields: [integer('Count', () => num(miner.InitialCount), undefined, { min: 1, max: INT_MAX })],
        remove: () => removeFrom(doc, state().Miners, miner),
    }));
    return list('Miners', rows, { empty: 'No miners have been placed.' });
}

/**
 * Adds a finished project to a colony.
 * @param {object} colony a colony's `Colony` object
 * @param {string} blueprintId a BlueprintColonyProject id
 * @returns {object} the new project
 */
export function addColonyProject(colony, blueprintId) {
    if (!Array.isArray(colony.Projects)) throw new Error('This colony has no project list.');
    const project = {
        Blueprint: blueprintId,
        StartTime: '00:00:00',
        IsFinished: true,
        UsedResourcesFromPool: [],
        ProducedResourcesWithoutModifiers: [],
        ResourceShortage: [],
    };
    colony.Projects.push(project);
    return project;
}

function projectList(game, colony) {
    const doc = game.playerDoc;
    const projects = () => doc.items(colony.Projects).filter(Boolean);
    const rows = () => projects().map(project => ({
        title: game.blueprints.name(project.Blueprint),
        fields: [
            timeField('Start time', () => project, 'StartTime'),
            boolean('Finished', () => project.IsFinished === true, value => {
                project.IsFinished = Boolean(value);
            }),
        ],
        remove: () => removeFrom(doc, colony.Projects, project),
    }));
    const add = Array.isArray(colony.Projects) ? {
        itemName: 'Project',
        options: () => {
            const current = new Set(projects().map(project => project.Blueprint));
            return game.blueprints.ofType('BlueprintColonyProject')
                .filter(blueprint => !current.has(blueprint.id))
                .map(blueprint => ({ value: blueprint.id, label: blueprint.displayName }));
        },
        add: blueprintId => addColonyProject(colony, blueprintId),
    } : undefined;
    return list('Projects', rows, { layout: 'cards', add });
}

/**
 * Refill state of one colony consumable (a recurring reward).
 * @param {import('./game.js').Game} game
 * @param {object} colony the colony's `Colony` object
 * @param {object} consumable an item of the colony's `Consumables`
 * @returns {{ unclaimed: number | null, canMakeEligible: boolean, readyTime: string }}
 *   `unclaimed` is null when the colony has no loot list; `readyTime` is the
 *   `LastRefill` value that makes the reward due right now.
 */
export function consumableStatus(game, colony, consumable) {
    const doc = game.playerDoc;
    const loot = doc.get(doc.get(colony, 'LootToReceive'), 'm_Items');
    const item = consumable.Item;
    let unclaimed = null;
    if (loot && Array.isArray(loot.m_Items)) {
        unclaimed = 0;
        for (const stored of doc.items(loot.m_Items)) {
            // Rogue Trader items name their blueprint `Blueprint`; the desktop editor
            // looks for `m_Blueprint`, which only its own test data uses.
            if (stored && (stored.Blueprint ?? stored.m_Blueprint) === item) unclaimed += stored.m_Count == null ? 1 : num(stored.m_Count);
        }
    }
    const segments = num(consumable.SegmentsToRefill);
    const interval = BigInt(Math.trunc(segments)) * BigInt(HOURS_PER_SEGMENT) * TICKS_PER_HOUR;
    const gameTime = toTicks(readTime(game.player, 'GameTime'));
    const ready = gameTime - interval;
    const canMakeEligible = typeof item === 'string' && item !== ''
        && unclaimed !== null && unclaimed < num(consumable.MaxCount)
        && segments > 0
        && gameTime >= interval
        && toTicks(readTime(consumable, 'LastRefill')) > ready;
    return { unclaimed, canMakeEligible, readyTime: fromTicks(ready) };
}

/**
 * Moves a consumable's last refill back so the game refills it on its next
 * check. Does nothing when the reward is capped, already due or has no interval.
 * @returns {boolean} whether the save was changed
 */
export function makeConsumableEligible(game, colony, consumable) {
    const status = consumableStatus(game, colony, consumable);
    if (!status.canMakeEligible) return false;
    consumable.LastRefill = status.readyTime;
    return true;
}

function consumableList(game, colony) {
    const doc = game.playerDoc;
    const rows = () => doc.items(colony.Consumables).filter(Boolean).map(consumable => {
        const status = () => consumableStatus(game, colony, consumable);
        const item = consumable.Item;
        return {
            title: typeof item === 'string' && item !== '' ? game.blueprints.name(item) : 'Unknown reward',
            fields: [
                text('Last refill (campaign time)', () => fromTicks(toTicks(readTime(consumable, 'LastRefill')))),
                integer('Refill interval (segments)', () => num(consumable.SegmentsToRefill), undefined, { min: 0, max: INT_MAX }),
                integer('Maximum', () => num(consumable.MaxCount), undefined, { min: 0, max: INT_MAX }),
                text('Unclaimed', () => {
                    const { unclaimed } = status();
                    return unclaimed === null ? 'Unavailable' : String(unclaimed);
                }),
                action('Make eligible to refill', () => {
                    makeConsumableEligible(game, colony, consumable);
                }, { enabled: () => status().canMakeEligible }),
            ],
            remove: () => removeFrom(doc, colony.Consumables, consumable),
        };
    });
    return list('Rewards', rows, { layout: 'cards' });
}

function colonyFields(game, colony) {
    const doc = game.playerDoc;
    const resources = (label, key) => group(label, [
        keyValueList(game, label, () => colony[key], 'Resource', 'BlueprintResource'),
    ], { collapsible: true });
    const fields = [
        timeField('Foundation Time', () => colony, 'ColonyFoundationTime'),
        timeField('Last Event Time', () => colony, 'm_LastEventTime'),
        statField(doc, 'Complacency', () => doc.get(colony, 'Contentment')),
        statField(doc, 'Efficiency', () => doc.get(colony, 'Efficiency')),
        statField(doc, 'Security', () => doc.get(colony, 'Security')),
        group('Resources', [
            resources('Initial', 'InitialResources'),
            resources('Available', 'AvailableProducedResources'),
            resources('Used', 'UsedProducedResources'),
        ]),
        group('Projects', [projectList(game, colony)]),
    ];
    if (Array.isArray(colony.Consumables) && colony.Consumables.length > 0) {
        fields.push(group('Refill status', [consumableList(game, colony)], { collapsible: true }));
    }
    return fields;
}

function resourcesTab(game) {
    const doc = game.playerDoc;
    const state = () => coloniesState(game) ?? {};
    return [
        statField(doc, 'Miner Productivity', () => doc.get(state(), 'MinerProductivity')),
        group('Not from colonies', [
            keyValueList(game, 'Resources', () => state().ResourcesNotFromColonies, 'Resource', 'BlueprintResource'),
        ]),
        group('Miners', [minerList(game, state)], { collapsible: true }),
    ];
}

function coloniesTab(game) {
    const rows = () => colonies(game).map(({ entry, colony }) => ({
        title: game.blueprints.name(colony.Blueprint),
        fields: colonyFields(game, colony),
        remove: () => removeColony(game, entry),
    }));
    const add = Array.isArray(coloniesState(game)?.Colonies) ? {
        itemName: 'Colony',
        options: () => availableColonies(game),
        add: blueprintId => addColony(game, blueprintId),
    } : undefined;
    return [list('Colonies', rows, { layout: 'cards', add, empty: 'No colonies have been founded.' })];
}

/**
 * The tabs of the Dynasty page. Empty when the save has no `ColoniesState`,
 * in which case the desktop editor shows no tabs either.
 * @param {import('./game.js').Game} game
 * @returns {{ id: string, label: string, fields: import('./fields.js').Field[] }[]}
 */
export function dynastyTabs(game) {
    if (!coloniesState(game)) return [];
    return [
        { id: 'resources', label: 'Resources', fields: resourcesTab(game) },
        { id: 'colonies', label: 'Colonies', fields: coloniesTab(game) },
    ];
}
