// Local preview without a database server: node scripts/dev.js, then open http://localhost:8080
// Runs the real API on the in-memory demo store. Everything resets when it stops.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { memoryDb } from '../server/db-memory.js'; import { makeEnv } from '../server/env.js'; import { seed } from '../server/seed.js'; import { serve } from '../server/http.js'; import { sweep } from '../server/services.js';
const port = +(process.env.PORT || 8080), pub = path.join(import.meta.dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const db = memoryDb(), env = makeEnv({ DEMO_MODE: '1', SITE_URL: 'http://localhost:' + port, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, SLIP_MODEL: process.env.SLIP_MODEL });
// SLIP_FAKE=1 pretends to read slips without calling Claude: a file name with 'ok' in it matches, anything else does not.
if (!env.readSlip && process.env.SLIP_FAKE === '1') env.readSlip = async (f, want) => { await new Promise(r => setTimeout(r, 2500)); const ok = /ok/i.test(f.name); return { is_transfer_slip: true, successful: true, to_account_name: want.account_name, to_account_number: want.account_number, amount: ok ? want.amount / 100 : 1, currency: 'MVR', date: want.date }; };
await seed(db, env); await sweep(db, env); setInterval(() => sweep(db, env).catch(console.error), 20000);
http.createServer(async (q, s) => {
  try {
    const u = new URL(q.url, 'http://localhost:' + port);
    if (u.pathname.startsWith('/api/')) { const chunks = []; for await (const c of q) chunks.push(c); const r = await serve(db, env, new Request(u, { method: q.method, headers: q.headers, body: q.method === 'POST' ? Buffer.concat(chunks) : undefined }), '127.0.0.1'); s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer())); return; }
    let f = path.normalize(path.join(pub, decodeURIComponent(u.pathname))); if (!f.startsWith(pub) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(pub, 'index.html');
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); s.end(fs.readFileSync(f));
  } catch (e) { console.error(e); if (!s.headersSent) s.writeHead(500); s.end(); }
}).listen(port, () => console.log('IslandGo preview on http://localhost:' + port + ' (demo data in memory)'));
