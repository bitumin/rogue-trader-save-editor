# Rogue Trader Save Editor

A save game editor for **Warhammer 40,000: Rogue Trader** that runs entirely in the browser.
It is a static site: plain ES modules and native web components, with no server side, no
framework, no build step and no runtime dependencies. Saves are read and written on your
own machine and never uploaded.

## Credits

Based on the [Arcemi Save Game Editor](https://github.com/jaygumji/ArcemiPathfinderKingmakerTools)
by Johan Johnsson (jaygumji) and contributors, the desktop editor for Pathfinder: Kingmaker,
Pathfinder: Wrath of the Righteous and Rogue Trader. This project is a browser port of its
Rogue Trader support; the knowledge of the save format and of what is safe to edit comes
from that project. Like the original it is licensed under the
[Mozilla Public License 2.0](LICENSE).

Portrait images and blueprint names belong to Owlcat Games and Games Workshop and are
included only to label save data. This project is not affiliated with or endorsed by either.

## Features

- Open a `.zks` save with the file dialog or by dropping it on the page.
- Overview: campaign time, scrap, profit factor, navigator insights, reputations, DLC rewards, difficulty.
- Characters: name, portrait, voice, experience and level-down, character creation choices,
  feats (add, remove, rank, import/export codes), abilities, buffs, stats, psy rating,
  equipment locks and charges, appearance (including appearance codes), convictions and soul marks.
- Inventory: search, add items by name or blueprint identifier, stack sizes, charges, remove.
- Effect descriptions for feats, abilities and buffs, taken from the game's own text.
- Base stats of weapons, armour and shields (damage, penetration, range, rate of fire, ammo,
  armour, deflection, block chance), with filtering by type and sorting by stat.
- Dynasty: colony resources, colonies, projects and consumables.
- Saving rewrites only the edited parts of the save and updates the save's checksum manifest;
  everything else is copied through byte for byte.

The file you open is never modified. Saving downloads the edited save, which you move into
the game's Saved Games folder yourself. This works the same in every browser.

## Deploying

The site is the `public/` folder, served as it is by Cloudflare Pages (`wrangler.toml` names the folder
and `public/_headers` sets response headers) at <https://rogue-trader-save-editor.pages.dev/>.

The Pages project runs `npm run build` before it publishes. There is nothing to build, so that script
runs the tests: a push that breaks them is not deployed.

## Development

Requirements: Node 22 or later, for the tests and the small no-cache development server
(any static file server works too).

```bash
npm start
```

serves the site at <http://localhost:8040>.

```bash
npm test
```

runs the unit tests. Tests that need real saves look in the default Rogue Trader save folder,
or in `RT_SAVE_DIR`; they are skipped when no saves are found. Saves are only ever read.

```bash
npm run extract-gamedata
```

rebuilds `public/data/blueprints.json` (blueprint identifiers, types and English names) and
`public/data/descriptions.json` (effect descriptions) and `public/data/item-stats.json` (base item stats) from a local
installation of the game. Run it after a game update that adds content.

## Layout

- `public/index.html`, `public/src/styles/` - the page and its theme.
- `public/src/core/` - zip reader/writer, lossless JSON, Json.NET reference handling, MD5, time spans.
- `public/src/save/` - opening and rebuilding a save.
- `public/src/game/` - the Rogue Trader save model: units, facts, progression, inventory, dynasty.
- `public/src/ui/` - web components and pages.
- `public/src/app/` - application state and file access.
- `public/data/` - blueprint index and portraits.
- `tests/` - `node --test` suites.
