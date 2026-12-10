// The Overview page: campaign time, playtime, party resources, reputations, DLC
// rewards and the difficulty settings.
//
// Ported from Arcemi.SaveGameEditor/Pages/Overview.razor and
// Arcemi.Models/Warhammer40KRogueTrader/W40KRTGamePartyModel.cs. Every closure
// reads the save's JSON when it is called, so a tree stays valid after edits.

import { num } from '../core/lossless-json.js';
import { formatTimeSpan, parseTimeSpan } from '../core/timespan.js';
import { boolean, group, heading, integer, list, message, options, time } from './fields.js';

export const INT_MIN = -2147483648;
export const INT_MAX = 2147483647;

const ZERO_TIME = '00:00:00';

/**
 * Option lists of the difficulty settings, in the order the desktop editor shows
 * them. That order is .NET's `Enum.GetNames`, which sorts by the unsigned value,
 * so members declared as -1 ("Custom", "Reduced") come last.
 */
export const Difficulty = Object.freeze({
    Presets: Object.freeze(['Story', 'Casual', 'Normal', 'Daring', 'Core', 'Hard', 'Unfair', 'Custom']),
    AutoLevelUp: Object.freeze(['Off', 'Companions', 'AllPossible']),
    CombatEncountersCapacity: Object.freeze(['Standard', 'Enlarged', 'Reduced']),
    HardCrowdControlOnPartyMaxDurationRounds: Object.freeze(['OneRound', 'TwoRounds', 'ThreeRounds', 'Unlimited']),
    SpaceCombat: Object.freeze(['Easy', 'Normal', 'Core', 'Hard']),
});

/** Coerces user input to a 32-bit integer; throws on anything that is not a number. */
export function toInt(value) {
    const n = Math.trunc(Number(value));
    if (value === '' || value === null || !Number.isFinite(n)) throw new RangeError(`'${value}' is not a whole number.`);
    return Math.max(INT_MIN, Math.min(INT_MAX, n));
}

/**
 * Reads a TimeSpan property like the desktop editor: a missing property yields
 * `fallback`, a null or empty one yields zero.
 * @param {object | null | undefined} obj
 * @param {string} key
 * @param {string} [fallback]
 * @returns {string} .NET TimeSpan text
 */
export function readTime(obj, key, fallback = ZERO_TIME) {
    if (obj === null || typeof obj !== 'object' || !(key in obj)) return fallback;
    const value = obj[key];
    return typeof value === 'string' && value !== '' ? value : ZERO_TIME;
}

/**
 * The value an edit of a time field stores. The desktop editor rebuilds the
 * TimeSpan from days, hours, minutes, seconds and milliseconds, so anything
 * finer than a millisecond is dropped and overflowing parts carry over.
 * @param {string} current the stored value
 * @param {string} value the edited value
 * @returns {string | null} the text to store, or null when nothing changed
 */
export function editedTime(current, value) {
    const before = parseTimeSpan(current);
    const after = parseTimeSpan(value);
    const sameFraction = before.fraction.padEnd(7, '0') === after.fraction.padEnd(7, '0');
    if (sameFraction && before.negative === after.negative && before.days === after.days
        && before.hours === after.hours && before.minutes === after.minutes && before.seconds === after.seconds) {
        return null;
    }
    return formatTimeSpan({ ...after, fraction: after.fraction.slice(0, 3) });
}

/**
 * A `time` field over `owner()[key]`. Without an owner the field is read-only.
 * @param {string} label
 * @param {() => (object | null | undefined)} owner
 * @param {string} key
 * @returns {import('./fields.js').Field}
 */
export function timeField(label, owner, key) {
    return time(label, () => readTime(owner(), key), value => {
        const target = owner();
        if (!target) return;
        const next = editedTime(readTime(target, key), value);
        if (next !== null) target[key] = next;
    });
}

/**
 * An `integer` field over `owner()[key]`; a missing owner reads as 0 and ignores writes.
 * @param {string} label
 * @param {() => (object | null | undefined)} owner
 * @param {string} key
 * @param {{ min?: number, max?: number }} [extra]
 * @returns {import('./fields.js').Field}
 */
export function intField(label, owner, key, extra = {}) {
    return integer(label, () => num(owner()?.[key]), value => {
        const target = owner();
        if (target) target[key] = toInt(value);
    }, { min: 0, max: INT_MAX, ...extra });
}

/** The player's difficulty settings object (`MinDifficultyController.MinDifficulty`), or undefined. */
export function difficultySettings(game) {
    const controller = game.playerDoc.get(game.player, 'MinDifficultyController');
    return game.playerDoc.get(controller, 'MinDifficulty') ?? undefined;
}

/** Label of a faction in the reputation list. */
export function factionLabel(key) {
    return String(key).toLowerCase() === 'shipvendor' ? 'Imperial Navy' : String(key);
}

function playtimeField(game) {
    const read = () => readTime(game.player, 'RealTime', readTime(game.header, 'GameTotalTime'));
    return time('Playtime (In Game Time in Rogue Trader)', read, value => {
        const next = editedTime(read(), value);
        if (next === null) return;
        // The game refreshes the save list header from the player's playtime when it saves.
        game.player.RealTime = next;
        game.header.GameTotalTime = next;
    });
}

function resourceFields(game) {
    const doc = game.playerDoc;
    const scrap = () => doc.get(game.player, 'Scrap');
    const profitFactor = () => doc.get(game.player, 'ProfitFactor');
    const warpTravel = () => doc.get(game.player, 'WarpTravelState');
    return [
        scrap() ? intField('Scrap', scrap, 'm_Value') : null,
        profitFactor() ? intField('Profit Factor', profitFactor, 'InitialValue') : null,
        intField('Nav Insights', warpTravel, 'NavigatorResource'),
        intField('Respecs', () => game.player, 'RespecsUsed'),
    ];
}

function reputationFields(game) {
    const doc = game.playerDoc;
    return doc.items(game.player.FractionsReputation)
        .filter(entry => entry && String(entry.Key).toLowerCase() !== 'none')
        .map(entry => intField(factionLabel(entry.Key), () => entry, 'Value'));
}

/**
 * Removes a DLC reward from the header and, like the desktop editor, takes its
 * blueprint out of the player's claimed rewards so the game can grant it again.
 * @param {import('./game.js').Game} game
 * @param {object} reward an item of header.json `m_DlcRewards`
 * @returns {boolean} whether the reward was found and removed
 */
export function removeDlcReward(game, reward) {
    const rewards = game.header.m_DlcRewards;
    if (!Array.isArray(rewards)) return false;
    const index = rewards.findIndex(item => game.headerDoc.deref(item) === reward);
    if (index < 0) return false;
    rewards.splice(index, 1);

    const player = game.player;
    if (!('ClaimedDlcRewards' in player)) return true;
    if (!Array.isArray(player.ClaimedDlcRewards)) player.ClaimedDlcRewards = [];
    const claimed = player.ClaimedDlcRewards.indexOf(reward.guid);
    if (claimed >= 0) player.ClaimedDlcRewards.splice(claimed, 1);
    return true;
}

function dlcRewardFields(game) {
    const rows = () => game.headerDoc.items(game.header.m_DlcRewards)
        .filter(Boolean)
        .map(reward => ({
            title: game.blueprints.name(reward.guid),
            fields: [],
            remove: () => removeDlcReward(game, reward),
        }));
    return [list('DLC Rewards', rows, { empty: 'This save has no DLC rewards.' })];
}

function difficultyFields(game) {
    if (!difficultySettings(game)) return [message('Difficulty settings were not found in this save.', 'warning')];
    const settings = () => difficultySettings(game);
    const choice = (label, values, key) => options(label, values, () => {
        const value = settings()?.[key];
        return typeof value === 'string' ? value : '';
    }, value => {
        const target = settings();
        if (target) target[key] = String(value);
    });
    const flag = (label, key) => boolean(label, () => settings()?.[key] === true, value => {
        const target = settings();
        if (target) target[key] = Boolean(value);
    });
    const int = (label, key) => intField(label, settings, key, { min: INT_MIN });
    return [
        choice('Preset', Difficulty.Presets, 'GameDifficulty'),
        flag('Only one save', 'OnlyOneSave'),
        heading('Progression'),
        flag('Respec allowed', 'RespecAllowed'),
        choice('Auto level up', Difficulty.AutoLevelUp, 'AutoLevelUp'),
        heading('Combat'),
        choice('Capacity', Difficulty.CombatEncountersCapacity, 'CombatEncountersCapacity'),
        int('Cover hit bonus half mod (%)', 'CoverHitBonusHalfModifier'),
        int('Cover hit bonus full mod (%)', 'CoverHitBonusFullModifier'),
        int('NPC characteristic mod (%)', 'NPCAttributesBaseValuePercentModifier'),
        int('Ally resolve mod (%)', 'AllyResolveModifier'),
        flag('Additional AI behaviors', 'AdditionalAIBehaviors'),
        heading('Party'),
        int('Min damage', 'MinPartyDamage'),
        int('Min damage (%)', 'MinPartyDamageFraction'),
        int('Min damage armor (%)', 'PartyDamageDealtAfterArmorReductionPercentModifier'),
        choice('Hard CC max rounds', Difficulty.HardCrowdControlOnPartyMaxDurationRounds, 'HardCrowdControlOnPartyMaxDurationRounds'),
        int('Momentum mod (%)', 'PartyMomentumPercentModifier'),
        int('Skill test mod (%)', 'SkillCheckModifier'),
        heading('Injuries'),
        int('Damage threshold (%)', 'WoundDamagePerTurnThresholdHPFraction'),
        int('Old wound delay rounds', 'OldWoundDelayRounds'),
        int('Injury to trauma stacks', 'WoundStacksForTrauma'),
        heading('Party starship'),
        choice('Space combat difficulty', Difficulty.SpaceCombat, 'SpaceCombatDifficulty'),
        int('Min damage', 'MinPartyStarshipDamage'),
        int('Min damage (%)', 'MinPartyStarshipDamageFraction'),
        heading('Enemy'),
        int('Dodge mod (%)', 'EnemyDodgePercentModifier'),
        int('Wound mod (%)', 'EnemyHitPointsPercentModifier'),
    ];
}

/**
 * Everything the Overview page edits, as a field tree: campaign time, playtime,
 * party resources, reputations, DLC rewards and difficulty.
 * @param {import('./game.js').Game} game
 * @returns {import('./fields.js').Field[]}
 */
export function overviewFields(game) {
    return [
        timeField('Campaign time', () => game.player, 'GameTime'),
        playtimeField(game),
        group('Party resources', resourceFields(game)),
        group('Reputations', reputationFields(game)),
        group('DLC Rewards', dlcRewardFields(game), { collapsible: true }),
        group('Difficulty', difficultyFields(game), { collapsible: true }),
    ];
}
