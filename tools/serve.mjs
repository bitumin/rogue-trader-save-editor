#!/usr/bin/env node
// Development server: serves the public/ folder as static files and tells the
// browser never to cache, so an edited module is picked up on a normal reload.
// Node built-ins only.
//
//   node tools/serve.mjs [port]

import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.argv[2]) || 8040;
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
};

createServer((request, response) => {
    let path;
    try {
        path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    }
    catch {
        response.writeHead(400).end('Bad request');
        return;
    }
    let file = normalize(join(ROOT, path));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
        response.writeHead(403).end('Forbidden');
        return;
    }
    try {
        if (statSync(file).isDirectory()) file = join(file, 'index.html');
        const { size } = statSync(file);
        response.writeHead(200, {
            'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
            'Content-Length': size,
            'Cache-Control': 'no-store',
        });
        if (request.method === 'HEAD') response.end();
        else createReadStream(file).pipe(response);
    }
    catch {
        response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    }
}).listen(PORT, '127.0.0.1', () => {
    console.log(`Rogue Trader Save Editor: http://localhost:${PORT}`);
});
