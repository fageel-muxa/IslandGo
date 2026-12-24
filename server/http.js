// Turns a web Request into an API call and back. Used by the local server and by Netlify.
import { handle } from './core.js';
const cookie = (req, n) => (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(n + '='))?.slice(n.length + 1);
export async function serve(db, env, req, ip) {
  const url = new URL(req.url), json = (status, body, h = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...h } }), path = url.pathname.replace(/^\/api/, '');
  if (!['GET', 'POST'].includes(req.method)) return json(405, { error: 'Not allowed.' });
  let body = {};
  if (req.method === 'POST') {
    const origin = req.headers.get('origin'), hook = path.startsWith('/webhook/');
    if (!hook && origin && new URL(origin).host !== (req.headers.get('host') || url.host)) return json(403, { error: 'Not allowed.' });
    if (!hook && !(req.headers.get('content-type') || '').includes('application/json')) return json(415, { error: 'Send JSON.' });
    const text = await req.text(); if (text.length > 5e6) return json(413, { error: 'That file is too large.' });
    try { body = text ? JSON.parse(text) : {}; } catch { return json(400, { error: 'That request could not be read.' }); }
  }
  const r = await handle(db, env, { method: req.method, path, query: Object.fromEntries(url.searchParams), body, token: req.headers.get('x-booking-token'), session: cookie(req, 'session'), ip });
  const h = {}; if (r.setSession !== undefined) h['Set-Cookie'] = `session=${r.setSession}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${r.setSession ? 2592000 : 0}${env.baseUrl.startsWith('https') ? '; Secure' : ''}`;
  if (r.body?.file) { const f = r.body.file, data = f.text != null ? new TextEncoder().encode(f.text) : Uint8Array.from(atob(f.base64), c => c.charCodeAt(0)); return new Response(data, { headers: { ...h, 'Content-Type': f.mime, 'Content-Disposition': `${f.inline ? 'inline' : 'attachment'}; filename="${f.name}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'", 'Cache-Control': path.startsWith('/photo/') ? 'public, max-age=86400' : path.startsWith('/ad/') ? 'public, max-age=600' : 'private, no-store' } }); }
  return json(r.status, r.body, h);
}
