// <rt-fields>: renders a field descriptor tree (see src/game/fields.js).
// Set the `fields` property; every edit is written through the descriptor's
// `set` and announced with app.edited().

import { app } from '../app/state.js';
import { confirm, fold, help, notice, pick } from './components.js';
import { define, h, mount, uid } from './dom.js';
import { icon } from './icons.js';

class Fields extends HTMLElement {
    #fields = [];

    set fields(fields) {
        this.#fields = fields ?? [];
        this.render();
    }

    get fields() {
        return this.#fields;
    }

    render() {
        mount(this, renderFields(this.#fields, () => this.render()));
    }
}
define('rt-fields', Fields);

/** Convenience: an <rt-fields> element for a descriptor array. */
export function fieldsElement(fields) {
    const element = document.createElement('rt-fields');
    element.fields = fields;
    return element;
}

function renderFields(fields, rerender) {
    return h('div.fields', null, fields.map(field => renderField(field, rerender)));
}

function labelled(field, control, id, inline = false) {
    return h(`div.field${inline ? '.inline' : ''}`, null,
        h('label', { for: id }, field.label, field.help ? help(field.help) : null),
        control,
    );
}

function commit(run) {
    try {
        run();
        app.edited();
    }
    catch (error) {
        app.notify(error.message, 'error');
    }
}

function renderField(field, rerender) {
    const id = uid('field');
    const readOnly = typeof field.set !== 'function';
    switch (field.kind) {
        case 'integer':
        case 'double': {
            const isInteger = field.kind === 'integer';
            const input = h('input', {
                id,
                type: 'number',
                step: isInteger ? 1 : 'any',
                min: field.min,
                max: field.max,
                readOnly,
                value: String(field.get() ?? 0),
                onChange: () => {
                    let value = Number(input.value);
                    if (input.value.trim() === '' || !Number.isFinite(value)) {
                        input.value = String(field.get() ?? 0);
                        return;
                    }
                    if (isInteger) value = Math.trunc(value);
                    if (typeof field.min === 'number') value = Math.max(field.min, value);
                    if (typeof field.max === 'number') value = Math.min(field.max, value);
                    commit(() => field.set(value));
                    input.value = String(field.get() ?? value);
                },
            });
            return labelled(field, input, id, true);
        }
        case 'text': {
            const input = h('input', {
                id,
                type: 'text',
                readOnly,
                value: field.get() ?? '',
                onChange: () => commit(() => field.set(input.value)),
            });
            return labelled(field, input, id);
        }
        case 'boolean': {
            const input = h('input.switch', {
                id,
                type: 'checkbox',
                role: 'switch',
                disabled: readOnly,
                checked: Boolean(field.get()),
                onChange: () => commit(() => field.set(input.checked)),
            });
            return h('div.field.inline', null, h('label', { for: id }, field.label, field.help ? help(field.help) : null), input);
        }
        case 'options': {
            const current = field.get() ?? '';
            const known = field.options.some(option => option.value === current);
            const select = h('select', { id, disabled: readOnly, onChange: () => commit(() => field.set(select.value)) },
                // Keep a value the option list does not know rather than silently changing it.
                known ? null : h('option', { value: current, selected: true }, current === '' ? '-' : current),
                field.options.map(option => h('option', { value: option.value, selected: option.value === current }, option.label)),
            );
            return labelled(field, select, id, true);
        }
        case 'time': {
            const input = h('rt-time', { id, 'aria-label': field.label, onChange: () => commit(() => field.set(input.value)) });
            input.value = field.get() ?? '';
            if (readOnly) queueMicrotask(() => (input.disabled = true));
            const wrapper = h('div.field', null,
                h('span.label', null, field.label, help(field.help ?? 'Days, hours, minutes, seconds.')),
                input,
            );
            return wrapper;
        }
        case 'message':
            return h('div.wide', null, notice(field.level, field.text));
        case 'heading':
            return h('h3', null, field.label);
        case 'action':
            return h('div.field', null,
                h(`button.btn${field.danger ? '.danger' : ''}`, {
                    type: 'button',
                    disabled: typeof field.enabled === 'function' && !field.enabled(),
                    title: field.help,
                    onClick: () => {
                        commit(field.run);
                        rerender();
                    },
                }, field.label),
            );
        case 'group': {
            const body = () => renderFields(field.fields, rerender);
            if (field.collapsible) return h('div.wide', null, fold({ title: field.label, body }));
            return h('section.wide.stack.tight', null, field.label ? h('h3', { style: { color: 'var(--brass-bright)' } }, field.label) : null, body());
        }
        case 'list':
            return h('div.wide', null, renderList(field));
        default:
            return null;
    }
}

function renderList(field) {
    const host = h('div.stack.tight');
    const draw = () => {
        const rows = field.rows();
        const addButton = field.add
            ? h('button.btn.small', {
                type: 'button',
                onClick: async () => {
                    const value = await pick({ title: `Add ${field.add.itemName.toLowerCase()}`, options: field.add.options() });
                    if (value === null) return;
                    commit(() => field.add.add(value));
                    draw();
                },
            }, icon('plus', 16), `Add ${field.add.itemName.toLowerCase()}`)
            : null;
        const header = (field.label || addButton)
            ? h('div.row.between', null, field.label ? h('h4', null, `${field.label} `, h('small', null, `(${rows.length})`)) : h('span'), addButton)
            : null;
        const removeButton = row => row.remove
            ? h('button.btn.small.ghost.icon-only', {
                type: 'button',
                'aria-label': `Remove ${row.title}`,
                title: 'Remove',
                onClick: async event => {
                    event.preventDefault();
                    if (!(await confirm({ title: 'Remove entry', message: `Remove "${row.title}"?`, confirmLabel: 'Remove', danger: true }))) return;
                    commit(row.remove);
                    draw();
                },
            }, icon('trash', 16))
            : null;

        let body;
        if (rows.length === 0) {
            body = h('div.empty', null, field.empty ?? 'Nothing here.');
        }
        else if (field.layout === 'cards') {
            body = h('div', null, rows.map(row => fold({
                title: row.subtitle ? `${row.title} · ${row.subtitle}` : row.title,
                action: removeButton(row),
                body: () => renderFields(row.fields, draw),
            })));
        }
        else {
            const widest = rows.reduce((max, row) => Math.max(max, row.fields.length), 0);
            const cols = `minmax(8rem, 1fr) ${'minmax(5.5rem, 9rem) '.repeat(widest)}2rem`;
            body = h('div.table', { style: { '--cols': cols } }, rows.map(row => h('div.tr', null,
                h('div.name', null, h('strong', { title: row.title }, row.title), row.subtitle ? h('small', null, row.subtitle) : null),
                Array.from({ length: widest }, (_, index) => {
                    const cell = row.fields[index];
                    return cell ? compact(cell, draw) : h('span');
                }),
                h('div.actions', null, removeButton(row)),
            )));
        }
        mount(host, header, body);
    };
    draw();
    return host;
}

/** A field rendered for a table cell: its label becomes the accessible name. */
function compact(field, rerender) {
    const element = renderField(field, rerender);
    if (!element) return h('span');
    const label = element.querySelector(':scope > label, :scope > .label');
    const control = element.querySelector('input, select, rt-time, button');
    if (label && control && field.kind !== 'boolean') {
        control.setAttribute('aria-label', field.label);
        control.title = field.label;
        label.remove();
    }
    return element;
}
