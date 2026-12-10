// Biography: a character's soul marks (the conviction ranks and the choices
// that earned them), described as a field tree for the generic renderer.

import { num } from '../core/lossless-json.js';
import { group, integer, list } from './fields.js';
import { FactType, UnitType } from './game.js';

const MAX_INT = 2147483647;

// The three conviction soul marks, in display order.
const CONVICTIONS = [
    { label: 'Iconoclast', blueprint: '676567cf7bb8459abded7ee617d1625e' },
    { label: 'Dogmatic', blueprint: '1aa7cb5ae17c4ed19aa2596b6bcca9d3' },
    { label: 'Heretical', blueprint: '175d1fd853b24f188a4078306ca066ad' },
];

const byLabel = (a, b) => a.label.localeCompare(b.label);

function wholeNumber(value, label) {
    if (!Number.isSafeInteger(value)) throw new RangeError(`${label} must be a whole number.`);
    return value;
}

/** Whether the unit has a biography: every character except pets. */
export function hasBiography(game, unit) {
    return game.isCharacter(unit) && game.unitType(unit) !== UnitType.Pet;
}

/** The unit's soul mark facts. @returns {object[]} */
export function soulMarks(game, unit) {
    return game.facts(unit, FactType.SoulMark);
}

/**
 * Soul marks the unit does not have yet.
 * @returns {import('./fields.js').Option[]}
 */
export function availableSoulMarks(game, unit) {
    const current = new Set(soulMarks(game, unit).map(fact => fact.Blueprint));
    return game.blueprints.ofType('BlueprintSoulMark')
        .filter(blueprint => !current.has(blueprint.id))
        .map(blueprint => ({ value: blueprint.id, label: blueprint.displayName }));
}

/**
 * Adds a soul mark at rank 1.
 * @returns {object} the new fact
 */
export function addSoulMark(game, unit, blueprintId) {
    if (!game.partyDoc.get(unit, 'Facts')) throw new Error('This unit cannot hold soul marks.');
    const ownerId = unit.UniqueId;
    const fact = game.partyDoc.create({
        $type: FactType.SoulMark,
        m_Context: {
            m_OwnerRef: ownerId,
            m_CasterRef: ownerId,
            m_Ranks: [0, 0, 0, 0, 0, 0, 0],
            m_SharedValues: [0, 0, 0, 0, 0, 0, 0],
            AssociatedBlueprint: blueprintId,
        },
        m_Components: [],
        m_Sources: [],
        Rank: 1,
        Param: {},
        IgnorePrerequisites: true,
        DisabledBecauseOfPrerequisites: false,
        Blueprint: blueprintId,
        UniqueId: ownerId,
        IsActive: true,
    });
    game.factsArray(unit).push(fact);
    return fact;
}

/** Removes a soul mark fact from the unit. @returns {boolean} whether it was found */
export function removeSoulMark(game, unit, fact) {
    return game.removeFacts(unit, candidate => candidate === fact) > 0;
}

/** The choices behind a soul mark that carry a rank (dialogue answers and colony projects). @returns {object[]} */
export function soulMarkSources(game, fact) {
    return game.partyDoc.items(fact.m_Sources).filter(source => source && num(source.m_PathRank) > 0);
}

/**
 * Choices that can be added to a soul mark: every dialogue answer and soul
 * mark colony project that is not listed yet, sorted by name.
 * @returns {import('./fields.js').Option[]}
 */
export function availableSoulMarkSources(game, fact) {
    const current = new Set(soulMarkSources(game, fact).map(source => source.m_Blueprint));
    const projects = game.blueprints.ofType('BlueprintColonyProject')
        .filter(blueprint => blueprint.name.toLowerCase().includes('soulmark'));
    return [...game.blueprints.ofType('BlueprintAnswer'), ...projects]
        .filter(blueprint => !current.has(blueprint.id))
        .map(blueprint => ({ value: blueprint.id, label: blueprint.displayName }))
        .sort(byLabel);
}

/**
 * Adds a choice with path rank 1 to a soul mark.
 * @returns {object} the new source
 */
export function addSoulMarkSource(game, fact, blueprintId) {
    const source = game.partyDoc.create({ m_Blueprint: blueprintId, m_PathRank: 1 });
    if (!Array.isArray(fact.m_Sources)) fact.m_Sources = [];
    fact.m_Sources.push(source);
    return source;
}

/** Removes a choice from a soul mark. @returns {boolean} whether it was found */
export function removeSoulMarkSource(game, fact, source) {
    const sources = fact.m_Sources;
    const index = Array.isArray(sources) ? sources.findIndex(item => game.partyDoc.deref(item) === source) : -1;
    if (index < 0) return false;
    sources.splice(index, 1);
    return true;
}

function sourcesGroup(game, label, fact) {
    return group(label, [
        list('Choices', () => soulMarkSources(game, fact).map(source => ({
            title: game.blueprints.name(source.m_Blueprint),
            fields: [
                integer('Rank', () => num(source.m_PathRank), value => {
                    source.m_PathRank = wholeNumber(value, 'Rank');
                }),
            ],
            remove: () => removeSoulMarkSource(game, fact, source),
        })), {
            add: {
                itemName: 'Choice',
                options: () => availableSoulMarkSources(game, fact),
                add: blueprintId => addSoulMarkSource(game, fact, blueprintId),
            },
        }),
    ], { collapsible: true });
}

/**
 * The biography section of a unit: the three conviction ranks, the choices
 * behind each conviction, and the list of all soul marks. Empty for units
 * without a biography (pets, starships).
 * @returns {import('./fields.js').Field[]}
 */
export function biographyFields(game, unit) {
    if (!hasBiography(game, unit)) return [];
    const marks = soulMarks(game, unit);
    const convictions = CONVICTIONS
        .map(conviction => ({ ...conviction, fact: marks.find(fact => fact.Blueprint === conviction.blueprint) }))
        .filter(conviction => conviction.fact);

    return [
        // The first rank of a conviction mark is the mark itself, so it shows as 0.
        ...convictions.map(({ label, fact }) => integer(label, () => num(fact.Rank) - 1, value => {
            fact.Rank = wholeNumber(value, label) + 1;
        }, { min: 0, max: MAX_INT })),
        ...convictions.map(({ label, fact }) => sourcesGroup(game, label, fact)),
        group('Soul Mark', [
            list('Soul marks', () => soulMarks(game, unit).map(fact => ({
                title: game.blueprints.name(fact.Blueprint),
                fields: [integer('Rank', () => num(fact.Rank))],
                remove: () => removeSoulMark(game, unit, fact),
            })), {
                add: {
                    itemName: 'Soul Mark',
                    options: () => availableSoulMarks(game, unit),
                    add: blueprintId => addSoulMark(game, unit, blueprintId),
                },
            }),
        ], { collapsible: true }),
    ];
}
