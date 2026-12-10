# Repository Guidelines

## Project Structure & Module Organization
A static, browser-only save editor for Warhammer 40,000: Rogue Trader. No server side, no
framework, no build step, no runtime dependencies.
- `public/index.html`, `public/src/styles/app.css`: page shell and theme.
- `public/src/core/`: zip, lossless JSON, Json.NET `$id`/`$ref` documents, MD5, time spans.
- `public/src/save/`: opening and rebuilding a `.zks` save, including its checksum manifest.
- `public/src/game/`: Rogue Trader save model (units, facts, progression, inventory, dynasty). No DOM access here.
- `public/src/ui/`: light-DOM custom elements (`rt-*`) and pages; `public/src/app/`: state and file access.
- `public/data/`: generated blueprint index and portraits; `tools/`: scripts that generate them.
- `tests/`: `node --test` suites.
- `public/` is the whole site: Cloudflare Pages publishes it as it is (`wrangler.toml`, `public/_headers`).

## Build, Test, and Development Commands
- `npm start`: serve the site at http://localhost:8040.
- `npm test`: run all tests. Real-save tests use the default save folder or `RT_SAVE_DIR` and skip when none is found.
- `npm run build`: what Cloudflare Pages runs before publishing; it runs the tests, so a failing push is not deployed.
- `npm run extract-gamedata`: regenerate `public/data/blueprints.json` from a local game install.

## Coding Style & Naming Conventions
Follow `.editorconfig`: 4-space indentation and explicit braces for multi-line blocks.
- Plain ES modules, modern JavaScript, JSDoc types; no transpilation, no npm dependencies.
- `camelCase` functions and variables, `PascalCase` classes, `UPPER_SNAKE_CASE` constants, kebab-case file names.
- Custom elements are prefixed `rt-` and render in the light DOM.
- Never reorder or reformat save JSON: untouched parts must re-serialise byte for byte.

## Testing Guidelines
- Test files are named `*.test.js` under `tests/`.
- Tests must never write to real saves; build in memory and reopen the result.
- Run `npm test` before opening a PR.

## Commit & Pull Request Guidelines
Short, imperative commit messages (for example: `Fixed issue with path in manifest`).
- Keep commits focused; separate refactors from behaviour changes.
- PRs include a change summary, test evidence (`npm test` output) and screenshots for UI changes.

## Credits
Keep the credit and link to the original project, the Arcemi Save Game Editor
(https://github.com/jaygumji/ArcemiPathfinderKingmakerTools, MPL-2.0), in the README and the About page.
