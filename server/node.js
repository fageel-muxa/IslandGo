// Local server: node server/node.js   (needs DATABASE_URL and `npm install`)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { pgDb } from './db-pg.js'; import { makeEnv, setup } from './env.js'; import { serve } from './http.js'; import { sweep } from './services.js';
const pub = path.join(import.meta.dirname, '..', 'public'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
export async function start(pool, vars, port) {
  const db = pgDb(pool), env = makeEnv(vars); await setup(pool, db, env); await sweep(db, env);
  const timer = setInterval(() => sweep(db, env).catch(console.error), 20000);
  const server = http.createServer(async (q, s) => {
    try {
      const u = new URL(q.url, 'http://' + (q.headers.host || 'localhost'));
      if (u.pathname.startsWith('/api/')) { const chunks = []; let n = 0; for await (const c of q) { if ((n += c.length) > 6e6) { s.writeHead(413).end(); return; } chunks.push(c); } const r = await serve(db, env, new Request(u, { method: q.method, headers: q.headers, body: q.method === 'POST' ? Buffer.concat(chunks) : undefined }), q.socket.remoteAddress); s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer())); return; }
      let f = path.normalize(path.join(pub, decodeURIComponent(u.pathname))); if (!f.startsWith(pub) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(pub, 'index.html');
      s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); s.end(fs.readFileSync(f));
    } catch (e) { console.error(e); if (!s.headersSent) s.writeHead(500); s.end(); }
  });
  await new Promise(r => server.listen(port, r)); return { server, db, env, stop: () => { clearInterval(timer); server.close(); } };
}
if (process.argv[1] === import.meta.filename) { const { default: pg } = await import('pg'); await start(new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false } }), process.env, process.env.PORT || 8080); console.log('Running on http://localhost:' + (process.env.PORT || 8080)); }
