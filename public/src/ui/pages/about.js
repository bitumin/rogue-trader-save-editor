import { define, h, mount } from '../dom.js';

const UPSTREAM = 'https://github.com/jaygumji/ArcemiPathfinderKingmakerTools';
const SOURCE = 'https://github.com/bitumin/rogue-trader-save-editor';
const FEAT_CODES = 'https://arcemi.fandom.com/wiki/Feat_Codes';

const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);

class AboutPage extends HTMLElement {
    connectedCallback() {
        mount(this,
            h('div.page-head', null, h('div', null, h('div.eyebrow', null, 'Lex Arcana'), h('h1', null, 'About'))),
            h('div.prose', null,
                h('p', null,
                    'A save game editor for ', h('strong', null, 'Warhammer 40,000: Rogue Trader'),
                    ' that runs entirely in your browser. Saves are read and written on your own machine; nothing is uploaded anywhere.',
                ),

                h('h2', null, 'Credits'),
                h('p', null,
                    'This editor is based on the ', link(UPSTREAM, 'Arcemi Save Game Editor'),
                    ' by Johan Johnsson (jaygumji) and its contributors: the desktop editor for Pathfinder: Kingmaker, Pathfinder: Wrath of the Righteous and Rogue Trader. ',
                    'The knowledge of how a Rogue Trader save is put together, and what can safely be changed in it, comes from that project. ',
                    'This is a browser port of its Rogue Trader support, rewritten as plain JavaScript and web components.',
                ),
                h('p', null,
                    'Like the original, it is licensed under the ', link('https://www.mozilla.org/MPL/2.0/', 'Mozilla Public License 2.0'), '. ',
                    'Source code: ', link(SOURCE, 'rogue-trader-save-editor'), '. ',
                    'Portrait images and blueprint names belong to Owlcat Games and Games Workshop and are included only to label save data. ',
                    'This project is not affiliated with or endorsed by either.',
                ),

                h('h2', null, 'How it works'),
                h('p', null,
                    'The editor only reads and changes values that are known to be safe, and leaves every other byte of the save untouched. ',
                    'That is usually enough for it to keep working when the game is patched.',
                ),
                h('ul', null,
                    h('li', null, 'Open a ', h('code', null, '.zks'), ' save file, or drop it on the Open page.'),
                    h('li', null, 'Edit on the Overview, Characters, Inventory and Dynasty pages.'),
                    h('li', null, 'Save. The edited save is downloaded and you move it into your Saved Games folder; the file you opened is never changed.'),
                ),
                h('p', null, 'New manual saves only show up in game after the game has been restarted.'),

                h('h2', null, 'Feats'),
                h('p', null,
                    'Feats are the source of a character\'s passives and active abilities. Add them from the list on a character\'s Facts tab, ',
                    'or paste feat codes exported from this or the desktop editor. Codes are collected on the ', link(FEAT_CODES, 'Arcemi wiki'), '.',
                ),

                h('h2', null, 'A word of caution'),
                h('p', null,
                    'Editing saves can break quests, progression or the save itself. Keep backups of anything you care about, ',
                    'and prefer small changes you can verify in game.',
                ),
            ),
        );
    }
}
define('rt-about-page', AboutPage);
