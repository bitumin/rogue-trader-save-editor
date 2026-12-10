import { app } from '../../app/state.js';
import { dynastyTabs } from '../../game/dynasty.js';
import { tabs } from '../components.js';
import { define, h, mount } from '../dom.js';
import { fieldsElement } from '../fields.js';
import { currentRoute, replaceRoute } from '../router.js';

class DynastyPage extends HTMLElement {
    connectedCallback() {
        const game = app.game;
        if (!game) return;
        const sections = dynastyTabs(game);
        mount(this,
            h('div.page-head', null,
                h('div', null,
                    h('div.eyebrow', null, 'Warrant of Trade'),
                    h('h1', null, 'Dynasty'),
                    h('p', null, 'Colony resources, projects and the state of your holdings across the Koronus Expanse.'),
                ),
            ),
            sections.length === 0
                ? h('div.empty', null, 'This save has no colony data yet.')
                : tabs({
                    selected: currentRoute().args[0],
                    onSelect: id => replaceRoute('dynasty', id),
                    tabs: sections.map(section => ({ id: section.id, label: section.label, render: () => fieldsElement(section.fields) })),
                }),
        );
    }
}
define('rt-dynasty-page', DynastyPage);
