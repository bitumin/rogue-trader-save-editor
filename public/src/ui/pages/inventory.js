import { app } from '../../app/state.js';
import { ITEM_SORTS } from '../../data/blueprints.js';
import { addItem, addableItems, hasInventory, inventoryItems, isValidBlueprintId, itemTypeLabel } from '../../game/inventory.js';
import { confirm, pick, prompt } from '../components.js';
import { copyText, debounce, define, h, matcher, mount } from '../dom.js';
import { icon } from '../icons.js';
import { attempt } from '../router.js';

/** One line under the item name: its stats when it has any, otherwise its blueprint name. */
function statLine(game, entry) {
    const stats = game.blueprints.statsShort(entry.blueprintId);
    return stats
        ? h('small.statline', { title: game.blueprints.statsText(entry.blueprintId) }, stats)
        : h('small', { title: entry.blueprintId }, entry.originalName || entry.blueprintId);
}

class InventoryPage extends HTMLElement {
    #query = '';
    #type = '';
    #sort = '';
    #list = h('div');

    connectedCallback() {
        const game = app.game;
        if (!game) return;
        if (!hasInventory(game)) {
            mount(this, h('div.empty', null, 'This save has no party inventory.'));
            return;
        }
        const search = h('input', {
            type: 'search',
            placeholder: 'Filter by name, type, stat or blueprint identifier',
            'aria-label': 'Filter items',
            onInput: debounce(() => {
                this.#query = search.value;
                this.#draw();
            }, 120),
        });
        this.typeSelect = h('select', {
            'aria-label': 'Item type',
            style: { width: 'auto' },
            onChange: event => {
                this.#type = event.target.value;
                this.#draw();
            },
        });
        const sortSelect = h('select', {
            'aria-label': 'Sort items',
            style: { width: 'auto' },
            onChange: event => {
                this.#sort = event.target.value;
                this.#draw();
            },
        }, h('option', { value: '' }, 'Sort: name'), ITEM_SORTS.map(sort => h('option', { value: sort.id }, `Sort: ${sort.label}`)));
        mount(this,
            h('div.page-head', null,
                h('div', null,
                    h('div.eyebrow', null, 'Cargo manifest'),
                    h('h1', null, 'Inventory'),
                    h('p', null, 'The party\'s shared inventory. Items currently equipped on a character are listed on that character\'s Equipment tab.'),
                ),
                h('div.row', null,
                    h('button.btn.primary', { type: 'button', onClick: () => attempt(() => this.#add()) }, icon('plus'), 'Add item'),
                    h('button.btn', { type: 'button', onClick: () => attempt(() => this.#addById()) }, 'Add by identifier'),
                ),
            ),
            h('div.row', { style: { marginBottom: '0.75rem' } }, h('div.search.grow', null, icon('search'), search), this.typeSelect, sortSelect),
            this.#list,
        );
        this.#draw();
    }

    #draw() {
        const game = app.game;
        const all = inventoryItems(game);
        const types = [...new Set(all.map(entry => entry.typeLabel))].sort();
        mount(this.typeSelect, h('option', { value: '' }, `All types (${all.length})`), types.map(type => h('option', { value: type, selected: type === this.#type }, type)));
        if (!types.includes(this.#type)) this.#type = '';

        const matches = matcher(this.#query);
        const entries = all
            .filter(entry => (this.#type === '' || entry.typeLabel === this.#type) && matches(`${entry.name} ${entry.originalName} ${entry.typeLabel} ${entry.blueprintId} ${game.blueprints.statsText(entry.blueprintId)} ${game.blueprints.statsShort(entry.blueprintId)}`))
            .sort((a, b) => a.name.localeCompare(b.name));
        if (this.#sort) {
            // Highest first; items without the stat keep their place by name at the end.
            const value = entry => game.blueprints.statValue(entry.blueprintId, this.#sort) ?? -Infinity;
            entries.sort((a, b) => value(b) - value(a));
        }

        if (entries.length === 0) {
            mount(this.#list, h('div.empty', null, all.length === 0 ? 'The inventory is empty.' : 'No items match the filter.'));
            return;
        }
        const numberCell = (entry, label, get, set) => {
            const input = h('input', {
                type: 'number',
                min: 0,
                step: 1,
                value: String(get()),
                'aria-label': `${label} of ${entry.name}`,
                onChange: () => {
                    const warning = set(input.value);
                    if (warning) app.notify(warning, 'warning');
                    else app.edited();
                    input.value = String(get());
                },
            });
            return input;
        };
        mount(this.#list, h('div.table', { style: { '--cols': 'minmax(10rem, 1fr) 9rem 5.5rem 5.5rem 4.5rem' } },
            h('div.tr.head', null, h('span', null, 'Item'), h('span', null, 'Type'), h('span', null, 'Stack'), h('span', null, 'Charges'), h('span')),
            entries.map(entry => h('div.tr', null,
                h('div.name', null,
                    h('strong', { title: `${entry.name}\n${entry.originalName || entry.blueprintId}` }, entry.name),
                    statLine(game, entry),
                ),
                h('span', null, h('span.tag', null, entry.typeLabel)),
                numberCell(entry, 'Stack size', () => entry.count, value => entry.setCount(value)),
                entry.isChargeable ? numberCell(entry, 'Charges', () => entry.charges, value => entry.setCharges(value)) : h('span.dim', null, '-'),
                h('div.actions', null,
                    h('button.btn.small.ghost.icon-only', {
                        type: 'button',
                        title: 'Copy blueprint identifier',
                        'aria-label': `Copy blueprint identifier of ${entry.name}`,
                        onClick: async () => app.notify((await copyText(entry.blueprintId)) ? 'Blueprint identifier copied.' : 'The clipboard is not available.', 'info'),
                    }, icon('copy', 16)),
                    h('button.btn.small.ghost.icon-only', {
                        type: 'button',
                        title: 'Remove',
                        'aria-label': `Remove ${entry.name}`,
                        onClick: () => attempt(async () => {
                            if (!(await confirm({ title: 'Remove item', message: `Remove "${entry.name}" from the inventory?`, confirmLabel: 'Remove', danger: true }))) return;
                            entry.remove();
                            app.edited();
                            this.#draw();
                        }),
                    }, icon('trash', 16)),
                ),
            )),
        ));
    }

    async #add() {
        const game = app.game;
        const options = addableItems(game).map(blueprint => ({
            value: blueprint.id,
            label: blueprint.displayName,
            hint: `${itemTypeLabel(blueprint.type) || 'Item'} · ${blueprint.name}`,
            detail: game.blueprints.statsShort(blueprint.id),
            group: itemTypeLabel(blueprint.type) || 'Item',
            sortValue: key => game.blueprints.statValue(blueprint.id, key),
        }));
        if (options.length === 0) {
            app.notify('The item list is unavailable. Use "Add by identifier" instead.', 'warning');
            return;
        }
        const id = await pick({ title: 'Add an item', options, sorts: ITEM_SORTS, placeholder: 'Search items by name, stat or identifier' });
        if (id === null) return;
        const entry = addItem(game, id);
        app.edited();
        app.notify(`Added ${entry.name}.`, 'success');
        this.#draw();
    }

    async #addById() {
        const game = app.game;
        const id = await prompt({
            title: 'Add item by identifier',
            label: 'Blueprint identifier',
            description: 'The 32 character blueprint identifier of the item, as shown by modding tools or copied from another save.',
            confirmLabel: 'Add',
            validate: text => {
                if (!isValidBlueprintId(text)) return 'A blueprint identifier is 32 hexadecimal characters.';
                if (game.blueprints.size > 0 && !game.blueprints.has(text.toLowerCase())) return 'No item with this identifier is known. Check it and try again.';
                return null;
            },
        });
        if (id === null) return;
        const entry = addItem(game, id.toLowerCase());
        app.edited();
        app.notify(`Added ${entry.name}.`, 'success');
        this.#draw();
    }
}
define('rt-inventory-page', InventoryPage);
