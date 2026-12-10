// Shared UI building blocks: help tips, the time input, tabs and dialogs.

import { formatTimeSpan, parseTimeSpan } from '../core/timespan.js';
import { define, h, matcher, mount, uid } from './dom.js';
import { icon } from './icons.js';

/** A "?" button that shows `text` in a popover. */
export function help(text) {
    const id = uid('tip');
    const tip = h('div.tip', { id, popover: 'auto', role: 'tooltip' }, text);
    const button = h('button.help', { type: 'button', popovertarget: id, 'aria-label': 'Help' }, '?');
    tip.addEventListener('toggle', event => {
        if (event.newState !== 'open') return;
        const anchor = button.getBoundingClientRect();
        const width = Math.min(320, innerWidth - 16);
        tip.style.position = 'fixed';
        tip.style.left = `${Math.max(8, Math.min(anchor.left, innerWidth - width - 8))}px`;
        tip.style.top = `${anchor.bottom + 6}px`;
    });
    return [button, tip];
}

/**
 * <rt-time>: edits a .NET TimeSpan string as days / hours / minutes / seconds.
 * Property `value` (string); fires `change`. Sub-second ticks are preserved.
 */
class TimeInput extends HTMLElement {
    #parts = parseTimeSpan('');
    #inputs = {};

    connectedCallback() {
        if (this.#inputs.days) return;
        const units = this.getAttribute('units') === '3' ? ['days', 'hours', 'minutes'] : ['days', 'hours', 'minutes', 'seconds'];
        const label = this.getAttribute('aria-label') ?? 'Time';
        mount(this, units.map(unit => {
            const input = h('input', { type: 'number', min: 0, step: 1, inputmode: 'numeric', 'aria-label': `${label}: ${unit}`, onChange: () => this.#commit() });
            this.#inputs[unit] = input;
            return h('label', null, input, h('span', { 'aria-hidden': 'true' }, unit[0]));
        }));
        this.#show();
    }

    get value() {
        return formatTimeSpan(this.#parts);
    }

    set value(text) {
        this.#parts = parseTimeSpan(text);
        this.#show();
    }

    set disabled(disabled) {
        for (const input of Object.values(this.#inputs)) input.disabled = disabled;
    }

    #show() {
        for (const [unit, input] of Object.entries(this.#inputs)) input.value = String(this.#parts[unit]);
    }

    #commit() {
        const next = { ...this.#parts };
        for (const [unit, input] of Object.entries(this.#inputs)) next[unit] = Math.max(0, Math.trunc(Number(input.value) || 0));
        // Normalise overflow (e.g. 90 minutes) by formatting and re-parsing.
        this.#parts = parseTimeSpan(formatTimeSpan(next));
        this.#show();
        this.dispatchEvent(new Event('change', { bubbles: true }));
    }
}
define('rt-time', TimeInput);

/**
 * Tabs that render only the selected panel.
 * @param {{ tabs: Array<{ id: string, label: string, render: () => Node | Node[] }>, selected?: string, onSelect?: (id: string) => void }} options
 */
export function tabs({ tabs: items, selected, onSelect }) {
    const panel = h('div', { role: 'tabpanel', tabindex: '-1' });
    const buttons = new Map();
    const select = (id, focus = false) => {
        const item = items.find(tab => tab.id === id) ?? items[0];
        if (!item) return;
        for (const [key, button] of buttons) {
            const active = key === item.id;
            button.setAttribute('aria-selected', String(active));
            button.tabIndex = active ? 0 : -1;
            if (active && focus) button.focus();
        }
        mount(panel, item.render());
    };
    const list = h('div.tablist', {
        role: 'tablist',
        onKeydown: event => {
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
            const ids = items.map(tab => tab.id);
            const current = ids.findIndex(id => buttons.get(id).getAttribute('aria-selected') === 'true');
            const next = ids[(current + (event.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
            select(next, true);
            onSelect?.(next);
        },
    }, items.map(item => {
        const button = h('button', {
            type: 'button',
            role: 'tab',
            onClick: () => {
                select(item.id);
                onSelect?.(item.id);
            },
        }, item.label);
        buttons.set(item.id, button);
        return button;
    }));
    const root = h('rt-tabs', null, list, panel);
    select(selected);
    return root;
}

function openDialog(dialog) {
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    dialog.showModal();
    return dialog;
}

function dialogShell({ title, body, footer, narrow = false, lightDismiss = true }) {
    const titleId = uid('dialog');
    const dialog = h(`dialog${narrow ? '.narrow' : ''}`, { 'aria-labelledby': titleId, closedby: lightDismiss ? 'any' : 'closerequest' },
        h('header', null,
            h('h1', { id: titleId }, title),
            h('button.btn.ghost.icon-only', { type: 'button', 'aria-label': 'Close', onClick: () => dialog.close('') }, icon('close')),
        ),
        h('div.dialog-body', null, body),
        footer ? h('footer', null, footer) : null,
    );
    return dialog;
}

/**
 * Searchable picker over a (possibly very large) option list.
 * @param {{ title: string, options: Array<{ value: string, label: string, hint?: string, detail?: string }>, placeholder?: string, limit?: number }} config
 * @returns {Promise<string | null>} the chosen value, or null when dismissed
 */
/**
 * Searchable picker. Options may carry `group` (offered as a filter when any has one)
 * and, with `sorts` (`[{ id, label }]`), `sortValue(id)` returning a number or undefined:
 * the list is then ordered by that value, highest first, leaving out options without it.
 */
export function pick({ title, options, placeholder = 'Search by name or identifier', limit = 150, sorts = [] }) {
    return new Promise(resolve => {
        let chosen = null;
        const list = h('div.picklist', { role: 'listbox', 'aria-label': title });
        const status = h('small', { 'aria-live': 'polite' });
        const search = h('input', { type: 'search', placeholder, autofocus: true, 'aria-label': 'Search', autocomplete: 'off' });
        const groups = [...new Set(options.map(option => option.group).filter(Boolean))].sort();
        const group = h('select', { 'aria-label': 'Type', style: { width: 'auto' } }, h('option', { value: '' }, 'All types'), groups.map(name => h('option', { value: name }, name)));
        const sort = h('select', { 'aria-label': 'Sort', style: { width: 'auto' } }, h('option', { value: '' }, 'Sort: name'), sorts.map(entry => h('option', { value: entry.id }, `Sort: ${entry.label}`)));
        const render = () => {
            const matches = matcher(search.value);
            const found = [];
            let pool = group.value ? options.filter(option => option.group === group.value) : options;
            if (sort.value) {
                pool = pool.map(option => [option, option.sortValue?.(sort.value)]).filter(pair => pair[1] !== undefined).sort((a, b) => b[1] - a[1]).map(pair => pair[0]);
            }
            for (const option of pool) {
                if (matches(`${option.label} ${option.hint ?? ''} ${option.value} ${option.detail ?? ''}`)) {
                    found.push(option);
                    if (found.length > limit) break;
                }
            }
            const shown = found.slice(0, limit);
            mount(list, shown.map(option => h('button', {
                type: 'button',
                role: 'option',
                onClick: () => {
                    chosen = option.value;
                    dialog.close('picked');
                },
            }, h('span', null, option.label), option.hint ? h('small', null, option.hint) : null, option.detail ? h('span.detail', null, option.detail) : null)));
            status.textContent = found.length === 0
                ? 'Nothing matches.'
                : found.length > limit ? `Showing the first ${limit} matches. Keep typing to narrow down.` : `${found.length} match${found.length === 1 ? '' : 'es'}`;
        };
        group.addEventListener('change', render);
        sort.addEventListener('change', render);
        search.addEventListener('input', render);
        search.addEventListener('keydown', event => {
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                list.querySelector('button')?.focus();
            }
            else if (event.key === 'Enter') {
                event.preventDefault();
                list.querySelector('button')?.click();
            }
        });
        list.addEventListener('keydown', event => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            const target = event.key === 'ArrowDown' ? document.activeElement.nextElementSibling : document.activeElement.previousElementSibling;
            (target ?? search).focus();
        });
        const dialog = dialogShell({ title, body: [h('div.row', null, h('div.search.grow', null, icon('search'), search), groups.length > 1 ? group : null, sorts.length > 0 ? sort : null), list, status] });
        dialog.addEventListener('close', () => resolve(chosen));
        render();
        openDialog(dialog);
    });
}

/** @returns {Promise<boolean>} */
export function confirm({ title, message, confirmLabel = 'Confirm', danger = false }) {
    return new Promise(resolve => {
        const dialog = dialogShell({
            title,
            narrow: true,
            body: typeof message === 'string' ? h('p', null, message) : message,
            footer: [
                h('button.btn', { type: 'button', autofocus: true, onClick: () => dialog.close('') }, 'Cancel'),
                h(`button.btn${danger ? '.danger' : '.primary'}`, { type: 'button', onClick: () => dialog.close('yes') }, confirmLabel),
            ],
        });
        dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'));
        openDialog(dialog);
    });
}

/**
 * Asks for a line (or block) of text.
 * @param {{ title: string, label: string, value?: string, multiline?: boolean, confirmLabel?: string, description?: string, validate?: (text: string) => string | null }} config
 * @returns {Promise<string | null>}
 */
export function prompt({ title, label, value = '', multiline = false, confirmLabel = 'OK', description, validate }) {
    return new Promise(resolve => {
        const inputId = uid('prompt');
        const errorId = uid('error');
        const input = multiline
            ? h('textarea', { id: inputId, rows: 8, autofocus: true, 'aria-describedby': errorId, spellcheck: 'false' })
            : h('input', { id: inputId, type: 'text', autofocus: true, 'aria-describedby': errorId, autocomplete: 'off' });
        input.value = value;
        const error = h('small', { id: errorId, role: 'alert', style: { color: 'var(--danger)' } });
        let result = null;
        const submit = () => {
            const text = input.value.trim();
            const problem = validate?.(text) ?? null;
            if (problem) {
                error.textContent = problem;
                input.focus();
                return;
            }
            result = text;
            dialog.close('ok');
        };
        const form = h('form.stack.tight', {
            onSubmit: event => {
                event.preventDefault();
                submit();
            },
        }, description ? h('p.dim', null, description) : null, h('div.field', null, h('label', { for: inputId }, label), input), error);
        const dialog = dialogShell({
            title,
            narrow: !multiline,
            lightDismiss: false,
            body: form,
            footer: [
                h('button.btn', { type: 'button', onClick: () => dialog.close('') }, 'Cancel'),
                h('button.btn.primary', { type: 'button', onClick: submit }, confirmLabel),
            ],
        });
        dialog.addEventListener('close', () => resolve(result));
        openDialog(dialog);
    });
}

/** A modal with arbitrary content; resolves with the value given to `close`, or null when dismissed. `render(close)` returns the body. */
export function modal({ title, render, narrow = false }) {
    return new Promise(resolve => {
        const dialog = dialogShell({ title, narrow, body: [] });
        let result = null;
        mount(dialog.querySelector('.dialog-body'), render(value => {
            result = value ?? null;
            dialog.close();
        }));
        dialog.addEventListener('close', () => resolve(result));
        openDialog(dialog);
    });
}

/**
 * An effect description under a name: clamped to two lines, click to read it all.
 * Returns null for an empty text so callers can pass it straight to `h`.
 */
export function describe(text) {
    if (!text) return null;
    const el = h('button.desc', { type: 'button', title: 'Show the full description', 'aria-expanded': 'false' }, text);
    el.addEventListener('click', event => {
        event.stopPropagation();
        el.setAttribute('aria-expanded', String(el.getAttribute('aria-expanded') !== 'true'));
    });
    return el;
}

export function notice(level, ...content) {
    const glyph = level === 'error' || level === 'warning' ? 'warning' : level === 'success' ? 'check' : 'about';
    return h(`div.notice.${level}`, { role: level === 'error' ? 'alert' : 'note' }, icon(glyph), h('div', null, content));
}

/** A <details> disclosure in the editor's style. */
export function fold({ title, count, open = false, action, body }) {
    const content = h('div.fold-body');
    const details = h('details.fold', { open },
        h('summary', null, h('span', null, title), count !== undefined ? h('span.count', null, String(count)) : null, action ?? null),
        content,
    );
    // Build the body lazily: large sections cost nothing until opened.
    let built = false;
    const build = () => {
        if (built) return;
        built = true;
        mount(content, typeof body === 'function' ? body() : body);
    };
    if (open) build();
    details.addEventListener('toggle', () => {
        if (details.open) build();
    });
    return details;
}
