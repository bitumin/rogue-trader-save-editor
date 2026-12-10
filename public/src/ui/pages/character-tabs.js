// Character tabs that edit one unit: stats, equipment, appearance, biography.
// Each function returns the nodes for its tab.

import { app } from '../../app/state.js';
import * as appearance from '../../game/appearance.js';
import { biographyFields } from '../../game/biography.js';
import { equipment } from '../../game/equipment.js';
import { statGroups } from '../../game/stats.js';
import { confirm, notice, prompt } from '../components.js';
import { copyText, h, mount, uid } from '../dom.js';
import { fieldsElement } from '../fields.js';
import { icon } from '../icons.js';

function edit(run) {
    try {
        run();
        app.edited();
        return true;
    }
    catch (error) {
        app.notify(error.message, 'error');
        return false;
    }
}

async function copy(text, what) {
    app.notify((await copyText(text)) ? `${what} copied to the clipboard.` : 'The clipboard is not available in this browser.', 'info');
}

function integerInput(label, get, set, { min, max } = {}) {
    const id = uid('n');
    const input = h('input', {
        id,
        type: 'number',
        step: 1,
        min,
        max,
        value: String(get()),
        onChange: () => {
            const value = Math.trunc(Number(input.value));
            if (input.value.trim() === '' || !Number.isFinite(value)) {
                input.value = String(get());
                return;
            }
            edit(() => set(value));
            input.value = String(get());
        },
    });
    return h('div.field.inline', null, h('label', { for: id }, label), input);
}

// --- Stats ---

export function statsTab(game, unit) {
    const groups = statGroups(game, unit);
    if (groups.length === 0) return h('div.empty', null, 'This unit has no stats.');
    return h('div.stack', null,
        notice('info', 'These are base values. Bonuses from gear, talents and conditions are applied on top by the game.'),
        h('div.stat-panels', null, groups.map(group => h('section.panel', null,
            h('h2', null, group.name),
            h('div.fields.single', null, group.stats.map(stat => integerInput(stat.name, () => stat.value, value => (stat.value = value)))),
        ))),
    );
}

// --- Equipment ---

function slotElement(slot, rerender) {
    const item = slot.item;
    const actions = [];
    if (item) {
        if (item.isChargeable) {
            const charges = h('input', {
                type: 'number',
                min: 0,
                step: 1,
                value: String(item.charges),
                'aria-label': `${slot.name} charges`,
                title: 'Charges',
                style: { width: '4.5rem' },
                onChange: () => {
                    const value = Math.max(0, Math.trunc(Number(charges.value) || 0));
                    edit(() => (item.charges = value));
                    charges.value = String(item.charges);
                },
            });
            actions.push(charges);
        }
        actions.push(h('button.btn.small.ghost.icon-only', {
            type: 'button',
            title: 'Copy blueprint identifier',
            'aria-label': `Copy blueprint identifier of ${item.name}`,
            onClick: () => copy(item.blueprint, 'Blueprint identifier'),
        }, icon('copy', 16)));
        if (!slot.readOnly) {
            actions.push(h('button.btn.small.ghost.icon-only', {
                type: 'button',
                title: item.locked ? 'Locked: cannot be unequipped in game. Click to unlock.' : 'Unlocked. Click to lock the item in its slot.',
                'aria-label': `${item.locked ? 'Unlock' : 'Lock'} ${item.name}`,
                'aria-pressed': String(item.locked),
                onClick: () => {
                    edit(() => (item.locked = !item.locked));
                    rerender();
                },
            }, icon(item.locked ? 'lock' : 'unlock', 16)));
        }
    }
    return h(`div.slot${slot.itemRef ? '' : '.vacant'}`, null,
        h('div', { style: { minWidth: 0 } }, h('div.label', null, slot.name), h('div.item', { title: slot.label }, slot.label), item && app.blueprints.statsShort(item.blueprint) ? h('small.statline', { title: app.blueprints.statsText(item.blueprint) }, app.blueprints.statsShort(item.blueprint)) : null),
        h('div.row', { style: { flexWrap: 'nowrap', gap: '0.25rem' } }, actions),
    );
}

export function equipmentTab(game, unit) {
    const host = h('div.stack');
    const draw = () => {
        const body = equipment(game, unit);
        if (!body) {
            mount(host, h('div.empty', null, 'This unit has no equipment.'));
            return;
        }
        const section = (title, slots, note) => (slots.length === 0 ? null : h('section.stack.tight', null,
            h('h2', null, title),
            note ? h('p.dim', null, note) : null,
            h('div.slots', null, slots.map(slot => slotElement(slot, draw))),
        ));
        mount(host,
            notice('info', 'Equipped items are shown here for reference: move gear between characters in game. You can lock an item into its slot and edit charges on usable items.'),
            section('Worn', body.slots),
            section('Augments', body.augments, 'Augment slots are read-only.'),
            body.weaponSets.length === 0 ? null : h('section.stack.tight', null,
                h('h2', null, 'Weapon sets'),
                body.weaponSets.map(set => h('div.stack.tight', null,
                    h('div.row', null, h('h4', null, `Set #${set.index + 1}`), set.active ? h('span.tag.brass', null, 'Active') : null),
                    h('div.slots', null, slotElement(set.primary, draw), slotElement(set.secondary, draw)),
                )),
            ),
            section('Quick slots', body.quickSlots),
        );
    };
    draw();
    return host;
}

// --- Appearance ---

const ENTITY_ID_HELP = 'An equipment entity identifier is 32 characters long.';

export function appearanceTab(game, unit) {
    const host = h('div.stack');
    const draw = () => {
        if (!appearance.doll(game, unit)) {
            mount(host, notice('info', 'This character has no editable appearance data. Only characters created in the character creator (the Rogue Trader and mercenaries) have a doll.'));
            return;
        }
        const code = appearance.exportAppearanceCode(game, unit);
        const colors = appearance.clothesColors(game, unit);
        const genderId = uid('gender');
        const raceId = uid('race');
        const currentGender = appearance.gender(game, unit);
        const currentRace = appearance.racePreset(game, unit);
        const raceKnown = appearance.RACE_PRESETS.some(option => option.value === currentRace);

        const rampList = (kind, title) => {
            const rows = appearance.rampIndices(game, unit, kind);
            return h('section.stack.tight', null,
                h('div.row.between', null,
                    h('h4', null, `${title} `, h('small', null, `(${rows.length})`)),
                    h('button.btn.small', {
                        type: 'button',
                        onClick: async () => {
                            const key = await prompt({ title: `Add ${title.toLowerCase()} entry`, label: 'Entity identifier', description: ENTITY_ID_HELP, validate: text => (appearance.isValidEntityId(text) ? null : ENTITY_ID_HELP) });
                            if (key !== null && edit(() => appearance.addRampIndex(game, unit, kind, key, 0))) draw();
                        },
                    }, icon('plus', 16), 'Add'),
                ),
                rows.length === 0 ? h('div.empty', null, 'No entries.') : h('div.table', { style: { '--cols': 'minmax(0, 1fr) 6rem 2rem' } }, rows.map(row => {
                    const input = h('input', {
                        type: 'number',
                        step: 1,
                        value: String(row.value),
                        'aria-label': `Colour index for ${row.key}`,
                        onChange: () => {
                            edit(() => appearance.setRampIndex(game, unit, kind, row.key, Math.trunc(Number(input.value) || 0)));
                        },
                    });
                    return h('div.tr', null,
                        h('code', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, row.key),
                        input,
                        h('div.actions', null, h('button.btn.small.ghost.icon-only', {
                            type: 'button',
                            'aria-label': `Remove ${row.key}`,
                            title: 'Remove',
                            onClick: () => {
                                if (edit(() => appearance.removeRampIndex(game, unit, kind, row.key))) draw();
                            },
                        }, icon('trash', 16))),
                    );
                })),
            );
        };

        const entityIds = appearance.equipmentEntityIds(game, unit);
        mount(host,
            notice('info',
                'To copy a look: create a character with the look you want (a mercenary, or the Rogue Trader of a new game), save, open that save here and copy its code. Then open the save you want to change and import the code on the target character.',
            ),
            h('section.panel.stack.tight', null,
                h('div.row.between', null,
                    h('h2', null, 'Appearance code'),
                    h('div.row', null,
                        h('button.btn', { type: 'button', onClick: () => copy(code, 'Appearance code') }, icon('copy'), 'Copy code'),
                        h('button.btn', {
                            type: 'button',
                            onClick: async () => {
                                const pasted = await prompt({
                                    title: 'Import appearance code',
                                    label: 'Appearance code',
                                    multiline: true,
                                    confirmLabel: 'Import',
                                    description: 'Replaces this character\'s whole appearance with the one in the code.',
                                    validate: text => (appearance.isValidAppearanceCode(text) ? null : 'This is not a valid appearance code.'),
                                });
                                if (pasted !== null && edit(() => appearance.importAppearanceCode(game, unit, pasted))) {
                                    app.notify('Appearance imported.', 'success');
                                    draw();
                                }
                            },
                        }, icon('upload'), 'Import code'),
                    ),
                ),
                h('textarea', { readOnly: true, rows: 3, 'aria-label': 'Current appearance code', value: code }),
            ),
            h('section.panel', null,
                h('h2', null, 'Body'),
                h('div.fields', null,
                    h('div.field', null, h('label', { for: genderId }, 'Gender'),
                        h('select', { id: genderId, onChange: event => edit(() => appearance.setGender(game, unit, event.target.value)) },
                            appearance.genderOptions(game, unit).map(option => {
                                const value = typeof option === 'string' ? option : option.value;
                                const label = typeof option === 'string' ? option : option.label;
                                return h('option', { value, selected: value === currentGender }, label);
                            }))),
                    h('div.field', null, h('label', { for: raceId }, 'Build'),
                        h('select', { id: raceId, onChange: event => edit(() => appearance.setRacePreset(game, unit, event.target.value)) },
                            raceKnown ? null : h('option', { value: currentRace ?? '', selected: true }, currentRace || '-'),
                            appearance.RACE_PRESETS.map(option => h('option', { value: option.value, selected: option.value === currentRace }, option.label)))),
                    integerInput('Clothes primary colour', () => appearance.clothesColors(game, unit).primary ?? colors.primary, value => appearance.setClothesColor(game, unit, 'primary', value), { min: -1 }),
                    integerInput('Clothes secondary colour', () => appearance.clothesColors(game, unit).secondary ?? colors.secondary, value => appearance.setClothesColor(game, unit, 'secondary', value), { min: -1 }),
                ),
            ),
            h('section.panel.stack', null,
                h('h2', null, 'Parts and colours'),
                h('section.stack.tight', null,
                    h('div.row.between', null,
                        h('h4', null, 'Equipment entities ', h('small', null, `(${entityIds.length})`)),
                        h('button.btn.small', {
                            type: 'button',
                            onClick: async () => {
                                const id = await prompt({ title: 'Add equipment entity', label: 'Entity identifier', description: ENTITY_ID_HELP, validate: text => (appearance.isValidEntityId(text) ? null : ENTITY_ID_HELP) });
                                if (id !== null && edit(() => appearance.addEquipmentEntityId(game, unit, id))) draw();
                            },
                        }, icon('plus', 16), 'Add'),
                    ),
                    entityIds.length === 0 ? h('div.empty', null, 'No entries.') : h('div.table', { style: { '--cols': 'minmax(0, 1fr) 2rem' } }, entityIds.map(id => h('div.tr', null,
                        h('code', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, id),
                        h('div.actions', null, h('button.btn.small.ghost.icon-only', {
                            type: 'button',
                            'aria-label': `Remove ${id}`,
                            title: 'Remove',
                            onClick: () => {
                                if (edit(() => appearance.removeEquipmentEntityId(game, unit, id))) draw();
                            },
                        }, icon('trash', 16))),
                    ))),
                ),
                rampList('primary', 'Primary styles'),
                rampList('secondary', 'Secondary styles'),
            ),
        );
    };
    draw();
    return host;
}

// --- Biography ---

export function biographyTab(game, unit) {
    const fields = biographyFields(game, unit);
    if (fields.length === 0) return h('div.empty', null, 'This unit has no biography.');
    return h('div.stack', null,
        notice('info', 'Conviction levels and the choices that earned them. A conviction only appears here once the character has it.'),
        h('section.panel', null, h('h2', null, 'Convictions'), fieldsElement(fields)),
    );
}

export { confirm };
