// <rt-app>: the application shell (navigation rail, command bar, page outlet,
// notifications) and the hash router.

import { isAbort } from '../app/files.js';
import { app } from '../app/state.js';
import { confirm, notice, prompt } from './components.js';
import { define, h, mount } from './dom.js';
import { icon } from './icons.js';
import { attempt, currentRoute, displaySaveName, navigate } from './router.js';
import './pages/about.js';
import './pages/characters.js';
import './pages/dynasty.js';
import './pages/inventory.js';
import './pages/open.js';
import './pages/overview.js';

const ROUTES = [
    { id: 'open', label: 'Open', icon: 'open', element: 'rt-open-page', needsSave: false },
    { id: 'overview', label: 'Overview', icon: 'overview', element: 'rt-overview-page', needsSave: true },
    { id: 'characters', label: 'Characters', icon: 'characters', element: 'rt-characters-page', needsSave: true },
    { id: 'inventory', label: 'Inventory', icon: 'inventory', element: 'rt-inventory-page', needsSave: true },
    { id: 'dynasty', label: 'Dynasty', icon: 'dynasty', element: 'rt-dynasty-page', needsSave: true },
    { id: 'about', label: 'About', icon: 'about', element: 'rt-about-page', needsSave: false },
];

class App extends HTMLElement {
    #nav;
    #bar;
    #main;
    #toasts;
    #veil = null;
    #page = '';

    connectedCallback() {
        if (this.#main) return;
        this.#nav = h('nav', { 'aria-label': 'Sections' });
        this.#bar = h('header.bar');
        this.#main = h('main', { tabindex: '-1' });
        this.#toasts = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
        mount(this,
            h('aside.rail', null,
                h('a.brand', { href: '#/open' }, icon('dynasty', 30), h('div', null, h('strong', null, 'Rogue Trader'), h('span', null, 'Save Editor'))),
                this.#nav,
                h('div.spacer'),
                h('footer', null,
                    'Runs entirely in your browser. ',
                    'Based on the ',
                    h('a', { href: 'https://github.com/jaygumji/ArcemiPathfinderKingmakerTools', target: '_blank', rel: 'noopener' }, 'Arcemi Save Game Editor'),
                    '.',
                ),
            ),
            this.#bar,
            this.#main,
            this.#toasts,
        );

        addEventListener('hashchange', () => this.#route());
        app.addEventListener('opened', () => {
            this.#renderBar();
            this.#route(true);
        });
        app.addEventListener('dirty', () => this.#renderBar());
        app.addEventListener('busy', event => this.#setBusy(event.detail));
        app.addEventListener('notice', event => this.#toast(event.detail));
        addEventListener('beforeunload', event => {
            if (app.dirty) event.preventDefault();
        });
        addEventListener('keydown', event => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && app.game) {
                event.preventDefault();
                attempt(() => app.save());
            }
        });
        addEventListener('error', event => app.notify(event.message, 'error'));
        addEventListener('unhandledrejection', event => {
            if (!isAbort(event.reason)) app.notify(event.reason?.message ?? String(event.reason), 'error');
        });

        app.loadBlueprints();
        this.#renderBar();
        this.#route();
    }

    #route(force = false) {
        let { page } = currentRoute();
        let route = ROUTES.find(candidate => candidate.id === page);
        if (!route || (route.needsSave && !app.game)) {
            route = ROUTES.find(candidate => candidate.id === (app.game && !route ? 'overview' : 'open'));
            history.replaceState(null, '', `#/${route.id}`);
        }
        page = route.id;

        mount(this.#nav, ROUTES.map(candidate => h('a', {
            href: `#/${candidate.id}`,
            'aria-current': candidate.id === page ? 'page' : null,
            'aria-disabled': candidate.needsSave && !app.game ? 'true' : null,
            tabindex: candidate.needsSave && !app.game ? '-1' : null,
        }, icon(candidate.icon, 20), h('span', null, candidate.label))));

        if (page === this.#page && !force) {
            // Same page, different arguments: let the page handle it.
            this.#main.firstElementChild?.routeChanged?.(currentRoute().args);
            return;
        }
        this.#page = page;
        mount(this.#main, document.createElement(route.element));
        document.title = `${route.label} · Rogue Trader Save Editor`;
        scrollTo({ top: 0 });
    }

    #renderBar() {
        const game = app.game;
        if (!game) {
            mount(this.#bar, h('div.title', null, h('strong', null, 'No save open'), h('span', null, 'Open a save to begin. Nothing is uploaded.')));
            return;
        }
        const header = game.header;
        mount(this.#bar,
            h('div.title', null,
                h('strong', null, header.PlayerCharacterName ? `${header.PlayerCharacterName} · ${displaySaveName(header.Name)}` : displaySaveName(header.Name)),
                h('span', null, app.dirty ? h('span.dirty-dot', { title: 'Unsaved changes' }) : null, app.dirty ? ' Unsaved changes · ' : '', app.fileName),
            ),
            h('button.btn.primary', {
                type: 'button',
                title: 'Download the edited save (Ctrl/Cmd+S). The file you opened is not changed.',
                onClick: () => attempt(() => app.save()),
            }, icon('download'), 'Download save'),
            h('button.btn', {
                type: 'button',
                title: 'Download as a new manual save with its own name, leaving the original save in place',
                onClick: () => attempt(saveAsFlow),
            }, icon('saveAs'), 'Save as new'),
            h('button.btn.ghost', { type: 'button', onClick: () => attempt(closeFlow) }, 'Close'),
        );
    }

    #setBusy(busy) {
        if (busy && !this.#veil) {
            this.#veil = h('div.busy-veil', { role: 'alert', 'aria-busy': 'true' }, h('span', null, 'Working'));
            this.append(this.#veil);
        }
        else if (!busy && this.#veil) {
            this.#veil.remove();
            this.#veil = null;
        }
    }

    #toast({ message, level }) {
        const toast = notice(level === 'info' ? 'info' : level, message);
        const dismiss = () => toast.remove();
        toast.addEventListener('click', dismiss);
        toast.style.cursor = 'pointer';
        toast.title = 'Dismiss';
        this.#toasts.append(toast);
        if (level !== 'error') setTimeout(dismiss, level === 'warning' ? 12_000 : 6_000);
    }
}

async function saveAsFlow() {
    const label = await prompt({
        title: 'Save as a new save',
        label: 'Save name',
        value: displaySaveName(app.game.header.Name),
        confirmLabel: 'Download',
        description: 'Downloads a new manual save with this name. Move it into your Saved Games folder; it appears in game after the game is restarted.',
        validate: text => (text === '' ? 'Enter a name for the save.' : null),
    });
    if (label !== null) await app.save(label);
}

async function closeFlow() {
    if (app.dirty && !(await confirm({ title: 'Discard changes?', message: 'This save has unsaved changes. Closing it discards them.', confirmLabel: 'Discard', danger: true }))) return;
    app.close();
    navigate('open');
}

define('rt-app', App);
