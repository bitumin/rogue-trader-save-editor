#!/usr/bin/env node
// Imports the Rogue Trader portraits of the original editor into data/portraits/
// and regenerates the manifest inside src/data/portraits.js.
//
// Dev-only tool. Node built-ins only; uses `cwebp` (libwebp) when it is on the PATH
// to convert the PNGs to WebP at their original pixel size, otherwise copies them.
//
//   PORTRAIT_SOURCE=<folder with W40KRT/...> node tools/build-portraits.mjs [--png] [--quality 90]
//
// The source is the `wwwroot/images/Portraits` folder of the original Arcemi Save Game
// Editor (https://github.com/jaygumji/ArcemiPathfinderKingmakerTools).

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = process.env.PORTRAIT_SOURCE ? resolve(process.env.PORTRAIT_SOURCE) : join(REPO_ROOT, 'Arcemi.SaveGameEditor', 'wwwroot', 'images', 'Portraits');
const TARGET = join(REPO_ROOT, 'public', 'data', 'portraits');
const MANIFEST = join(REPO_ROOT, 'public', 'src', 'data', 'portraits.js');
const CATEGORIES = ['main', 'ships', 'pets', 'others', 'duplicates'];
const BEGIN = '// <generated:manifest>';
const END = '// </generated:manifest>';

function hasCwebp() {
    try {
        execFileSync('cwebp', ['-version'], { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
}

function directorySize(dir) {
    return readdirSync(dir).reduce((sum, name) => sum + statSync(join(dir, name)).size, 0);
}

function main() {
    const args = process.argv.slice(2);
    const quality = args.includes('--quality') ? args[args.indexOf('--quality') + 1] : '90';
    const webp = !args.includes('--png') && hasCwebp();
    const extension = webp ? 'webp' : 'png';
    console.log(webp ? `Converting to WebP (quality ${quality})` : 'Copying PNG files (cwebp not used)');

    let before = 0;
    let after = 0;
    /** @type {Record<string, string[]>} */
    const manifest = {};
    for (const category of CATEGORIES) {
        const from = join(SOURCE, 'W40KRT', category);
        const to = join(TARGET, category);
        rmSync(to, { recursive: true, force: true });
        mkdirSync(to, { recursive: true });
        const ids = [];
        for (const file of readdirSync(from).sort()) {
            const match = /^([0-9a-f]{32})\.png$/i.exec(file);
            if (!match) continue;
            const id = match[1].toLowerCase();
            const target = join(to, `${id}.${extension}`);
            if (webp) {
                execFileSync('cwebp', ['-quiet', '-q', quality, '-m', '6', '-alpha_q', '100', join(from, file), '-o', target]);
            } else {
                copyFileSync(join(from, file), target);
            }
            ids.push(id);
        }
        manifest[category] = ids;
        before += directorySize(from);
        after += directorySize(to);
        console.log(`  ${category.padEnd(10)} ${String(ids.length).padStart(3)} portraits`);
    }
    copyFileSync(join(SOURCE, '_s_unknown.jpg'), join(TARGET, 'unknown.jpg'));
    console.log(`Size: ${(before / 1024 / 1024).toFixed(2)} MB -> ${(after / 1024 / 1024).toFixed(2)} MB`);

    if (!existsSync(MANIFEST)) throw new Error(`${MANIFEST} not found`);
    const source = readFileSync(MANIFEST, 'utf8');
    const start = source.indexOf(BEGIN);
    const end = source.indexOf(END);
    if (start < 0 || end < 0) throw new Error('manifest markers not found in src/data/portraits.js');
    const lines = [`const EXTENSION = '${extension}';`, '', '/** Portrait ids (blueprint GUIDs) per image folder. */', 'const PORTRAIT_IDS = {'];
    for (const category of CATEGORIES) {
        lines.push(`    ${category}: [`);
        for (const id of manifest[category]) lines.push(`        '${id}',`);
        lines.push('    ],');
    }
    lines.push('};');
    writeFileSync(MANIFEST, `${source.slice(0, start + BEGIN.length)}\n${lines.join('\n')}\n${source.slice(end)}`);
    console.log(`Updated ${MANIFEST}`);
}

try {
    main();
} catch (error) {
    console.error(error.message);
    process.exit(1);
}
