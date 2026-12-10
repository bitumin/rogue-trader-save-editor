import { app } from '../../app/state.js';
import { overviewFields } from '../../game/party.js';
import { saveSummary } from '../../game/save-info.js';
import { confirm, notice } from '../components.js';
import { define, h, mount } from '../dom.js';
import { fieldsElement } from '../fields.js';
import { icon } from '../icons.js';
import { attempt, displaySaveName } from '../router.js';

class OverviewPage extends HTMLElement {
    connectedCallback() {
        const game = app.game;
        if (!game) return;
        const summary = saveSummary(game.header, game.blueprints);
        const fact = (label, value) => h('div.field', null, h('span.label', null, label), h('div', null, value || '-'));

        mount(this,
            h('div.page-head', null,
                h('div', null,
                    h('div.eyebrow', null, summary.type ? `${summary.type} save` : 'Save'),
                    h('h1', null, displaySaveName(summary.name)),
                    h('p', null, 'Campaign time, party resources, faction standing and difficulty.'),
                ),
                h('div.row', null,
                    h('button.btn', { type: 'button', title: 'Throw away unsaved edits and reload the save', onClick: () => attempt(revert) }, icon('reload'), 'Revert changes'),
                    h('button.btn', { type: 'button', title: 'Download the save exactly as it was opened or last downloaded', onClick: () => app.downloadOriginal() }, icon('download'), 'Download original'),
                ),
            ),
            h('div.stack', null,
                notice('info', 'The file you opened is never changed. Saving downloads the edited save, which you then move into your Saved Games folder; keep the original until you have checked the edit in game.'),
                h('section.panel', null,
                    h('h2', null, 'Save'),
                    h('div.fields', null,
                        fact('File', app.fileName),
                        fact('Character', summary.playerCharacterName),
                        fact('Location', summary.areaName),
                        fact('Saved', Number.isFinite(summary.systemSaveTimeMs) ? new Date(summary.systemSaveTimeMs).toLocaleString() : ''),
                        fact('Campaign time', summary.gameTime),
                        fact('Played', summary.realTime),
                    ),
                ),
                h('section.panel', null, h('h2', null, 'Campaign'), fieldsElement(overviewFields(game))),
            ),
        );
    }
}

async function revert() {
    if (app.dirty && !(await confirm({ title: 'Revert changes?', message: 'All unsaved edits to this save will be lost.', confirmLabel: 'Revert', danger: true }))) return;
    await app.revert();
}

define('rt-overview-page', OverviewPage);
