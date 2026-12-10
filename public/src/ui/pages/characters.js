import { app } from '../../app/state.js';
import { portraitCategories, portraitUrl, UNKNOWN_PORTRAIT_URL } from '../../data/portraits.js';
import * as facts from '../../game/facts.js';
import * as progression from '../../game/progression.js';
import { addPsyRating, hasPsyRating, removePsyRating } from '../../game/stats.js';
import * as units from '../../game/units.js';
import { confirm, describe, fold, modal, notice, pick, prompt, tabs } from '../components.js';
import { copyText, debounce, define, h, matcher, mount, uid } from '../dom.js';
import { icon } from '../icons.js';
import { attempt, currentRoute, replaceRoute } from '../router.js';
import { appearanceTab, biographyTab, equipmentTab, statsTab } from './character-tabs.js';

const hasImage = key => portraitUrl(key) !== undefined;

function portraitImage(game, unit, size) {
    const key = units.portraitKey(game, unit, hasImage);
    const image = h('img.portrait', { alt: '', width: size, height: Math.round(size * 1.3), src: (key && portraitUrl(key)) || UNKNOWN_PORTRAIT_URL });
    image.addEventListener('error', () => {
        if (!image.src.endsWith(UNKNOWN_PORTRAIT_URL)) image.src = UNKNOWN_PORTRAIT_URL;
    }, { once: true });
    return image;
}

function edit(run) {
    try {
        const result = run();
        app.edited();
        return result ?? true;
    }
    catch (error) {
        console.error(error);
        app.notify(error.message, 'error');
        return false;
    }
}

async function copy(text, what) {
    app.notify((await copyText(text)) ? `${what} copied to the clipboard.` : 'The clipboard is not available in this browser.', 'info');
}

class CharactersPage extends HTMLElement {
    #roster = h('div.roster', { role: 'tablist', 'aria-label': 'Characters' });
    #detail = h('div.stack');
    #unitId = '';
    #tab = '';

    connectedCallback() {
        if (!app.game) return;
        mount(this,
            h('div.page-head', null,
                h('div', null,
                    h('div.eyebrow', null, 'Retinue'),
                    h('h1', null, 'Characters'),
                    h('p', null, 'The Rogue Trader, companions, mercenaries, pets and the voidship.'),
                ),
            ),
            this.#roster,
            this.#detail,
        );
        this.routeChanged(currentRoute().args);
    }

    routeChanged([unitId, tab]) {
        const game = app.game;
        const roster = game.roster;
        const unit = roster.find(candidate => candidate.UniqueId === unitId) ?? game.mainCharacter ?? roster[0];
        this.#unitId = unit?.UniqueId ?? '';
        this.#tab = tab ?? this.#tab;
        this.#draw();
    }

    #select(unit) {
        this.#unitId = unit.UniqueId;
        replaceRoute('characters', this.#unitId, this.#tab || 'overview');
        this.#draw();
    }

    #draw() {
        const game = app.game;
        const roster = game.roster;
        mount(this.#roster, roster.map(unit => h('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': String(unit.UniqueId === this.#unitId),
            onClick: () => this.#select(unit),
        },
            portraitImage(game, unit, 44),
            h('span', null, h('strong', null, units.displayName(game, unit) || 'Unnamed'), h('small', null, units.typeLabel(game, unit))),
        )));
        const unit = roster.find(candidate => candidate.UniqueId === this.#unitId);
        if (!unit) {
            mount(this.#detail, h('div.empty', null, 'This save has no characters.'));
            return;
        }
        const can = units.capabilities(game, unit);
        const redraw = () => this.#draw();
        const list = [{ id: 'overview', label: 'Overview', render: () => overviewTab(game, unit, can, redraw) }];
        if (can.hasAppearance) list.push({ id: 'appearance', label: 'Appearance', render: () => appearanceTab(game, unit) });
        if (can.hasBody) list.push({ id: 'equipment', label: 'Equipment', render: () => equipmentTab(game, unit) });
        if (facts.hasFacts(game, unit)) list.push({ id: 'facts', label: 'Facts', render: () => factsTab(game, unit) });
        if (can.hasStats) list.push({ id: 'stats', label: 'Stats', render: () => statsAndPsy(game, unit) });
        if (can.hasBiography) list.push({ id: 'biography', label: 'Biography', render: () => biographyTab(game, unit) });

        mount(this.#detail,
            h('div.unit-head', null,
                portraitImage(game, unit, 96),
                h('div', null,
                    h('div.eyebrow', null, units.typeLabel(game, unit)),
                    h('h2', null, units.displayName(game, unit) || 'Unnamed'),
                    h('div.row', null,
                        can.hasProgression ? h('span.tag.brass', null, `Level ${progression.getLevel(game, unit)}`) : null,
                        can.hasCompanionState ? h('span.tag', null, units.companion(game, unit).label) : null,
                        unit.UniqueId === game.mainCharacterId ? h('span.tag.brass', null, 'Main character') : null,
                    ),
                ),
            ),
            tabs({
                tabs: list,
                selected: list.some(entry => entry.id === this.#tab) ? this.#tab : 'overview',
                onSelect: id => {
                    this.#tab = id;
                    replaceRoute('characters', this.#unitId, id);
                },
            }),
        );
    }
}

// --- Overview ---

function overviewTab(game, unit, can, redraw) {
    const field = (label, control) => {
        const id = uid('f');
        control.id = id;
        return h('div.field', null, h('label', { for: id }, label), control);
    };
    const identity = [];
    if (can.canRename) {
        const input = h('input', {
            type: 'text',
            value: units.customName(game, unit) ?? '',
            placeholder: units.defaultName(game, unit),
            onChange: () => {
                edit(() => units.setCustomName(game, unit, input.value.trim()));
                redraw();
            },
        });
        identity.push(field('Name', input));
    }
    if (can.hasVoice) {
        const current = units.voice(game, unit).value ?? '';
        identity.push(field('Voice', h('select', { onChange: event => edit(() => units.setVoice(game, unit, event.target.value)) },
            units.voiceOptions(game).map(option => h('option', { value: option.value ?? '', selected: (option.value ?? '') === current }, option.label)))));
    }
    if (can.hasStarshipType) {
        const current = units.starshipType(game, unit);
        identity.push(field('Voidship class', h('select', { onChange: event => edit(() => units.setStarshipType(game, unit, event.target.value)) },
            units.starshipTypeOptions(game, unit).map(option => h('option', { value: option.value, selected: option.value === current }, option.label)))));
    }
    if (can.hasCompanionState) {
        identity.push(h('div.field', null, h('span.label', null, 'Status'), h('div', null, units.companion(game, unit).label)));
    }

    const actions = [];
    if (can.canSetPortrait) {
        actions.push(h('button.btn', { type: 'button', onClick: () => attempt(() => choosePortrait(game, unit, redraw)) }, icon('edit'), 'Change portrait'));
    }
    if (can.canSetAsMainCharacter) {
        actions.push(h('button.btn', {
            type: 'button',
            onClick: () => attempt(async () => {
                if (!(await confirm({ title: 'Set as main character', message: `Make ${units.displayName(game, unit)} the main character of this save? Saving then starts a separate playthrough in the game's load screen.`, confirmLabel: 'Set as main character' }))) return;
                edit(() => units.setAsMainCharacter(game, unit));
                redraw();
            }),
        }, icon('star'), 'Set as main character'));
    }
    const state = can.hasCompanionState ? units.companion(game, unit) : null;
    if (state?.canAddToRetinue) {
        actions.push(h('button.btn', {
            type: 'button',
            title: 'Bring a former companion back as a remote companion',
            onClick: () => {
                edit(() => units.addToRetinue(game, unit));
                redraw();
            },
        }, icon('plus'), 'Add to retinue'));
    }
    if (state?.canJoinParty) {
        actions.push(h('button.btn', {
            type: 'button',
            onClick: () => attempt(async () => {
                const candidates = units.partyReplacementCandidates(game).filter(candidate => candidate !== unit);
                const id = await pick({
                    title: `Who does ${units.displayName(game, unit)} replace in the party?`,
                    options: candidates.map(candidate => ({ value: candidate.UniqueId, label: units.displayName(game, candidate), hint: units.typeLabel(game, candidate) })),
                    placeholder: 'Search party members',
                });
                if (id === null) return;
                edit(() => units.replacePartyMemberWith(game, game.unitById(id), unit));
                redraw();
            }),
        }, icon('swap'), 'Swap into party'));
    }
    if (can.canDelete) {
        actions.push(h('button.btn.danger', {
            type: 'button',
            onClick: () => attempt(async () => {
                if (!(await confirm({ title: 'Delete character', message: `Delete ${units.displayName(game, unit)} and any pets from this save? This cannot be undone once the save is written.`, confirmLabel: 'Delete', danger: true }))) return;
                edit(() => units.deleteCharacter(game, unit));
                replaceRoute('characters');
                redraw();
            }),
        }, icon('trash'), 'Delete character'));
    }

    return h('div.stack', null,
        units.overviewMessages(game, unit).map(message => notice(message.level, message.text)),
        identity.length === 0 ? null : h('section.panel', null, h('h2', null, 'Identity'), h('div.fields', null, identity)),
        actions.length === 0 ? null : h('div.row', null, actions),
        can.hasProgression ? progressionPanel(game, unit, redraw) : null,
        can.hasOwner ? ownerPanel(game, unit) : null,
    );
}

function ownerPanel(game, unit) {
    const owner = units.ownerOf(game, unit);
    return h('section.panel', null, h('h2', null, 'Master'), h('p', null, owner ? units.displayName(game, owner) : 'This pet has no master. It can be deleted.'));
}

function progressionPanel(game, unit, redraw) {
    const host = h('section.panel.stack');
    const draw = () => {
        const level = progression.getLevel(game, unit);
        const respec = progression.respecInfo(game, unit);
        const xp = h('input', {
            type: 'number',
            min: 0,
            step: 1,
            value: String(progression.getExperience(game, unit)),
            onChange: () => {
                edit(() => progression.setExperience(game, unit, Math.max(0, Math.trunc(Number(xp.value) || 0))));
                xp.value = String(progression.getExperience(game, unit));
            },
        });
        const xpId = uid('xp');
        xp.id = xpId;
        const creation = progression.creationSelections(game, unit);
        const all = progression.allChoices(game, unit);
        mount(host,
            h('h2', null, 'Progression'),
            h('div.fields', null,
                h('div.field.inline', null, h('label', { for: xpId }, 'Experience'), xp),
                h('div.field.inline', null,
                    h('span.label', null, 'Level'),
                    h('div.row', null,
                        h('strong', null, String(level)),
                        h('button.btn.small', {
                            type: 'button',
                            disabled: level <= 1,
                            title: 'Take back the last level-up: its choices and the features they granted are removed. Experience is kept, so the game offers the level-up again.',
                            onClick: () => attempt(async () => {
                                if (!(await confirm({ title: 'Remove last level', message: `Take ${units.displayName(game, unit)} back to level ${level - 1}? The choices made at level ${level} and what they granted are removed. Experience is kept, so you can level up again in game.`, confirmLabel: 'Remove level', danger: true }))) return;
                                edit(() => progression.downgradeLevel(game, unit));
                                redraw();
                            }),
                        }, icon('down', 16), 'Remove last level'),
                    ),
                ),
                respec ? integerField('Respecs used', () => respec.count, value => (respec.count = value), 0) : null,
                respec ? h('label.field.inline', null,
                    h('span', null, 'Extra respec available'),
                    h('input.switch', { type: 'checkbox', role: 'switch', checked: respec.extra, onChange: event => edit(() => (respec.extra = event.target.checked)) })) : null,
            ),
            notice('info', 'Levels cannot be added here: raise Experience instead and level up in game, so every choice is made properly.'),
            progression.isSelectionsRepairable(game, unit) ? h('div.stack.tight', null,
                notice('warning', 'This character has no character creation choices stored. They can be rebuilt from the features the character has.'),
                h('div', null, h('button.btn', {
                    type: 'button',
                    onClick: () => {
                        edit(() => progression.repairSelections(game, unit));
                        draw();
                    },
                }, 'Rebuild creation choices')),
            ) : null,
            creation.length === 0 ? null : fold({
                title: 'Character creation choices',
                count: creation.length,
                body: () => h('div.fields', null, creation.map(entry => {
                    const id = uid('sel');
                    if (entry.isReadOnly || entry.options.length === 0) {
                        return h('div.field', null, h('span.label', null, entry.name), h('div', null, entry.featureName));
                    }
                    return h('div.field', null, h('label', { for: id }, entry.name),
                        h('select', {
                            id,
                            onChange: event => {
                                edit(() => progression.setSelectionFeature(game, unit, entry.selection, event.target.value));
                                draw();
                            },
                        }, entry.options.map(option => h('option', { value: option.id, selected: option.id === entry.feature }, option.name))));
                })),
            }),
            all.length === 0 ? null : fold({
                title: 'All choices',
                count: all.length,
                body: () => h('div.table', { style: { '--cols': 'minmax(0, 1fr) minmax(0, 1fr) 4rem' } },
                    h('div.tr.head', null, h('span', null, 'Choice'), h('span', null, 'Picked'), h('span', null, 'Level')),
                    all.map(row => h('div.tr', null, h('span', null, row.name), h('span', null, row.feature), h('span', null, String(row.level)))),
                ),
            }),
        );
    };
    draw();
    return host;
}

function integerField(label, get, set, min) {
    const id = uid('n');
    const input = h('input', {
        id,
        type: 'number',
        step: 1,
        min,
        value: String(get()),
        onChange: () => {
            const value = Math.trunc(Number(input.value));
            if (input.value.trim() !== '' && Number.isFinite(value) && (min === undefined || value >= min)) edit(() => set(value));
            input.value = String(get());
        },
    });
    return h('div.field.inline', null, h('label', { for: id }, label), input);
}

async function choosePortrait(game, unit, redraw) {
    const categories = portraitCategories();
    const choice = await modal({
        title: 'Choose a portrait',
        render: close => {
            const grid = category => h('div.portrait-grid', null, category.portraits.map(entry => h('button', {
                type: 'button',
                title: game.blueprints.name(entry.id),
                'aria-label': game.blueprints.name(entry.id),
                onClick: () => close({ kind: 'blueprint', key: entry.id }),
            }, h('img', { alt: '', loading: 'lazy', src: entry.url }))));
            return h('div.stack', null,
                h('div.row', null,
                    h('button.btn', { type: 'button', onClick: () => close({ kind: 'default' }) }, icon('reload'), 'Use the default portrait'),
                    h('button.btn', {
                        type: 'button',
                        onClick: async () => {
                            const key = await prompt({
                                title: 'Custom portrait',
                                label: 'Portrait folder name',
                                description: 'The name of a folder in the game\'s Portraits directory (next to Saved Games) holding your own Small, Medium and Fulllength images.',
                                validate: text => (text === '' ? 'Enter the folder name.' : null),
                            });
                            if (key !== null) close({ kind: 'custom', key });
                        },
                    }, icon('folder'), 'Use a custom portrait folder'),
                ),
                tabs({ tabs: categories.map(category => ({ id: category.id, label: `${category.label} (${category.portraits.length})`, render: () => grid(category) })) }),
            );
        },
    });
    if (!choice) return;
    edit(() => units.setPortrait(game, unit, choice));
    redraw();
}

// --- Stats (with psy rating) ---

function statsAndPsy(game, unit) {
    const host = h('div.stack');
    const draw = () => {
        const psy = hasPsyRating(game, unit);
        mount(host,
            statsTab(game, unit),
            h('div.row', null, h('button.btn', {
                type: 'button',
                title: psy ? 'Remove the Psy Rating stat from this character' : 'Give this character a Psy Rating stat',
                onClick: () => {
                    edit(() => (psy ? removePsyRating(game, unit) : addPsyRating(game, unit)));
                    draw();
                },
            }, icon(psy ? 'trash' : 'plus'), psy ? 'Remove Psy Rating' : 'Add Psy Rating')),
        );
    };
    draw();
    return host;
}

// --- Facts: feats, abilities, buffs ---

function factsTab(game, unit) {
    const host = h('div');
    let query = '';
    const lists = h('div.stack');

    const removeButton = (name, run) => h('button.btn.small.ghost.icon-only', {
        type: 'button',
        title: 'Remove',
        'aria-label': `Remove ${name}`,
        onClick: () => attempt(async () => {
            if (!(await confirm({ title: 'Remove', message: `Remove "${name}" from this character? Anything it granted is removed with it.`, confirmLabel: 'Remove', danger: true }))) return;
            edit(run);
            draw();
        }),
    }, icon('trash', 16));

    const draw = () => {
        const matches = matcher(query);
        const feats = facts.listFeats(game, unit).filter(entry => matches(`${entry.displayName} ${entry.originalName} ${entry.id} ${game.blueprints.description(entry.id)}`));
        const abilities = facts.listAbilities(game, unit).filter(entry => matches(`${entry.displayName} ${entry.originalName} ${entry.id} ${game.blueprints.description(entry.id)}`));
        const buffs = facts.listBuffs(game, unit).filter(entry => matches(`${entry.displayName} ${entry.originalName} ${entry.id} ${game.blueprints.description(entry.id)}`));
        const nameCell = entry => h('div.name', null,
            h('strong', { title: entry.tooltip || entry.displayName }, entry.displayName),
            h('small', null, entry.originalName || entry.id),
            describe(game.blueprints.description(entry.id)),
        );
        const activeToggle = entry => h('label.row', { style: { flexWrap: 'nowrap', gap: '0.4rem' } },
            h('input.switch', { type: 'checkbox', role: 'switch', checked: entry.isActive, 'aria-label': `${entry.displayName} active`, onChange: event => edit(() => (entry.isActive = event.target.checked)) }),
            h('small', null, 'Active'));

        mount(lists,
            fold({
                title: 'Feats',
                count: feats.length,
                open: true,
                body: () => (feats.length === 0 ? h('div.empty', null, 'No feats match.') : h('div.table', { style: { '--cols': 'minmax(10rem, 1fr) 4rem 8.5rem 6.5rem' } },
                    h('div.tr.head', null, h('span', null, 'Feat'), h('span', null, 'Level'), h('span', null, 'Rank'), h('span')),
                    feats.map(entry => h('div.tr', null,
                        nameCell(entry),
                        h('span.dim', null, entry.level > 0 ? String(entry.level) : '-'),
                        entry.isRanked ? h('div.row', { style: { flexWrap: 'nowrap', gap: '0.25rem' } },
                            h('button.btn.small.ghost.icon-only', { type: 'button', 'aria-label': `Lower rank of ${entry.displayName}`, title: 'Lower rank', disabled: entry.rank <= 1, onClick: () => { edit(() => facts.rankDownFeat(game, entry.fact)); draw(); } }, icon('down', 16)),
                            h('strong', null, String(entry.rank)),
                            h('button.btn.small.ghost.icon-only', { type: 'button', 'aria-label': `Raise rank of ${entry.displayName}`, title: 'Raise rank', onClick: () => { edit(() => facts.rankUpFeat(game, entry.fact)); draw(); } }, icon('up', 16)),
                        ) : h('span.dim', null, '-'),
                        h('div.actions', null,
                            h('button.btn.small.ghost.icon-only', { type: 'button', title: 'Copy feat code', 'aria-label': `Copy feat code of ${entry.displayName}`, onClick: () => copy(facts.exportFeat(game, entry.fact), 'Feat code') }, icon('copy', 16)),
                            removeButton(entry.displayName, () => facts.removeFeat(game, unit, entry.fact)),
                        ),
                    )),
                )),
            }),
            fold({
                title: 'Abilities',
                count: abilities.length,
                body: () => (abilities.length === 0 ? h('div.empty', null, 'No abilities match.') : [
                    h('p.dim', null, 'Abilities come from feats and gear: add the feat that grants one instead of the ability itself.'),
                    h('div.table', { style: { '--cols': 'minmax(10rem, 1fr) 7rem 2.5rem' } }, abilities.map(entry => h('div.tr', null,
                        nameCell(entry), activeToggle(entry),
                        h('div.actions', null, removeButton(entry.displayName, () => facts.removeAbility(game, unit, entry.fact))),
                    ))),
                ]),
            }),
            fold({
                title: 'Buffs',
                count: buffs.length,
                body: () => (buffs.length === 0 ? h('div.empty', null, 'No buffs match.') : h('div.table', { style: { '--cols': 'minmax(10rem, 1fr) 6rem 7rem 2.5rem' } },
                    h('div.tr.head', null, h('span', null, 'Buff'), h('span', null, 'Rounds'), h('span'), h('span')),
                    buffs.map(entry => {
                        const rounds = entry.durationInRounds === null ? h('span.dim', { title: entry.endCondition ?? '' }, entry.endCondition ?? '-') : h('input', {
                            type: 'number',
                            min: 0,
                            step: 1,
                            value: String(entry.durationInRounds),
                            'aria-label': `Rounds left on ${entry.displayName}`,
                            onChange: event => edit(() => (entry.durationInRounds = Math.max(0, Math.trunc(Number(event.target.value) || 0)))),
                        });
                        return h('div.tr', null, nameCell(entry), rounds, activeToggle(entry),
                            h('div.actions', null, removeButton(entry.displayName, () => facts.removeBuff(game, unit, entry.fact))));
                    }),
                )),
            }),
        );
    };

    const search = h('input', {
        type: 'search',
        placeholder: 'Filter feats, abilities and buffs',
        'aria-label': 'Filter facts',
        onInput: debounce(() => {
            query = search.value;
            draw();
        }, 120),
    });
    const canAdd = facts.canAddFeats(game, unit);
    mount(host,
        h('div.row', { style: { marginBottom: '0.75rem' } },
            h('div.search.grow', null, icon('search'), search),
            canAdd ? h('button.btn.primary', {
                type: 'button',
                onClick: () => attempt(async () => {
                    const id = await pick({
                        title: 'Add a feat',
                        placeholder: 'Search feats by name, effect or identifier',
                        options: facts.availableFeats(game, unit).map(choice => ({ value: choice.id, label: choice.displayName, hint: choice.originalName, detail: game.blueprints.description(choice.id) })),
                    });
                    if (id === null) return;
                    edit(() => facts.addFeat(game, unit, id));
                    draw();
                }),
            }, icon('plus'), 'Add feat') : null,
            h('button.btn', {
                type: 'button',
                onClick: () => attempt(async () => {
                    const text = await prompt({
                        title: 'Import feat codes',
                        label: 'Feat codes, one per line',
                        multiline: true,
                        confirmLabel: 'Import',
                        description: 'Codes exported by this editor or the Arcemi desktop editor. Feats the character already has are skipped; put $allow-dups on a line of its own to add them anyway.',
                        validate: value => (value === '' ? 'Paste at least one feat code.' : null),
                    });
                    if (text === null) return;
                    const result = facts.importFeats(game, unit, text);
                    if (result.added.length > 0) app.edited();
                    app.notify(`${result.added.length} feat(s) added, ${result.skipped.length} skipped.`, result.added.length > 0 ? 'success' : 'info');
                    if (result.error) app.notify(result.error, 'warning');
                    draw();
                }),
            }, icon('upload'), 'Import codes'),
            h('button.btn', { type: 'button', onClick: () => copy(facts.exportAllFeats(game, unit), 'All feat codes') }, icon('copy'), 'Copy all codes'),
        ),
        lists,
    );
    draw();
    return host;
}

define('rt-characters-page', CharactersPage);
