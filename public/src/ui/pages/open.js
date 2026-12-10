import * as files from '../../app/files.js';
import { app } from '../../app/state.js';
import { confirm } from '../components.js';
import { copyText, define, h, mount } from '../dom.js';
import { icon } from '../icons.js';
import { attempt, navigate } from '../router.js';

const SAVE_PATHS = [
    ['Windows', '%USERPROFILE%\\AppData\\LocalLow\\Owlcat Games\\Warhammer 40000 Rogue Trader\\Saved Games'],
    ['macOS', '~/Library/Application Support/com.Owlcat-Games.Warhammer-40000-Rogue-Trader/Saved Games'],
    ['Linux', '~/.config/unity3d/Owlcat Games/Warhammer 40000 Rogue Trader/Saved Games'],
];

async function confirmDiscard() {
    if (!app.dirty) return true;
    return confirm({ title: 'Discard changes?', message: 'The open save has unsaved changes. Opening another save discards them.', confirmLabel: 'Discard', danger: true });
}

async function openSave(file) {
    if (!(await confirmDiscard())) return;
    await app.open(file, { name: file.name });
    navigate('overview');
}

class OpenPage extends HTMLElement {
    connectedCallback() {
        const zone = h('section.dropzone', {
            onDragover: event => {
                event.preventDefault();
                zone.classList.add('over');
            },
            onDragleave: () => zone.classList.remove('over'),
            onDrop: event => {
                event.preventDefault();
                zone.classList.remove('over');
                const file = event.dataTransfer?.files?.[0];
                if (file) attempt(() => openSave(file));
            },
        },
            h('div.eyebrow', null, 'Warhammer 40,000: Rogue Trader'),
            h('h2', null, 'Open a save game'),
            h('p', null, 'Choose a .zks save file, or drop one here. The file you open is never changed: when you save, the edited copy is downloaded and you move it into your Saved Games folder.'),
            h('div.row', { style: { justifyContent: 'center' } },
                h('button.btn.primary', { type: 'button', onClick: () => attempt(async () => openSave(await files.pickSaveFile())) }, icon('file'), 'Open a save file'),
            ),
            h('p.dim', null, 'Saves are kept here. If the folder is hard to reach in the file dialog, copy the save to Documents or the Desktop first.'),
            h('div.paths', null, SAVE_PATHS.map(([os, path]) => h('div', null,
                h('span.dim', null, os),
                h('code', null, path),
                h('button.btn.small.ghost.icon-only', {
                    type: 'button',
                    title: 'Copy path',
                    'aria-label': `Copy the ${os} save folder path`,
                    onClick: async () => app.notify((await copyText(path)) ? 'Path copied.' : 'The clipboard is not available.', 'info'),
                }, icon('copy', 16)),
            ))),
            h('small', null, 'Nothing is uploaded. The save is read by your browser, on your machine.'),
        );

        mount(this,
            h('div.page-head', null, h('div', null, h('div.eyebrow', null, 'Vox link established'), h('h1', null, 'Open'))),
            zone,
        );
    }
}
define('rt-open-page', OpenPage);
