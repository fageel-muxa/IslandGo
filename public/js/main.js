// Starts the app: page changes, header, buttons and forms.
import { h, raw, $, S, store, api, t, toast, toBlob, LOGO, local, values } from './ui.js';
import * as P from './passenger.js'; import * as D from './dash.js';
const V = { ...P.V, ...D.V }, A = { ...P.A, ...D.A }, F = { ...P.F, ...D.F }; let path = 'home', seq = 0;
const frame = body => h`${local && h`<div class="preview"><div class="wrap"><span>View as</span>${[['', 'Passenger'], ['blue', 'Operator'], ['crew', 'Crew'], ['admin', 'Admin']].map(([k, l]) => h`<button data-a="role:${k}" aria-pressed="${String(k ? S.user?.email === k + '@demo.test' : !S.user)}">${l}</button>`)}<button data-a="reset">Reset demo</button></div></div>`}
<header class="top"><div class="wrap"><button class="brand" data-go="home">${LOGO}${S.cfg.site.name}</button><button class="nav" data-go="find">${t('Find booking')}</button>${S.user ? h`<button class="nav" data-go="${P.home(S.user)}">${S.user.role === 'customer' ? t('My bookings') : 'Dashboard'}</button>` : h`<button class="nav" data-go="login">${t('Sign in')}</button>`}<button class="nav" data-a="lang" lang="${S.lang === 'dv' ? 'en' : 'dv'}">${S.lang === 'dv' ? 'English' : 'ދިވެހި'}</button></div></header>
${S.cfg.test_mode && h`<div class="testbar"><div class="wrap">${S.cfg.demo ? 'Demo data. ' : ''}Payments are in test mode. No real money moves and tickets are not valid for travel.</div></div>`}<main id="main">${body}</main>
<footer><div class="wrap stack"><div class="row"><button class="link" data-go="about">About and contact</button><button class="link" data-go="partner">List your boats</button>${S.user && h`<button class="link" data-a="logout">${t('Sign out')}</button>`}</div><span>All times are Maldives local time. Fares are in MVR.</span></div></footer>`;
async function go(to, opt = {}) {
  if (to) path = to; const n = ++seq, [name, ...args] = path.split('/'), y = scrollY; D.stopCam();
  if (!local && to) { const hash = '#/' + (name === 'b' ? 'booking' : path); if (location.hash !== hash) history.pushState(null, '', hash); } else if (local && to) store.set('path', path);
  let body; try { body = await (V[name] || V.home)(...args); } catch (e) { if (e.code === 'auth') { S.user = null; return go('login'); } body = h`<div class="wrap page stack narrow"><h1>That did not load</h1><p>${e.message}</p><button class="btn pri" data-a="retry">Try again</button><button class="link" data-go="home">Go to the home page</button></div>`; if (!e.code) console.error(e); }
  if (n !== seq || !body) return; // a newer page took over
  $('#app').innerHTML = frame(body).html; document.documentElement.lang = S.lang; document.documentElement.dir = S.lang === 'dv' ? 'rtl' : 'ltr'; document.title = S.cfg.site.name + ' boat bookings';
  if (to && !opt.keep) { scrollTo(0, 0); } else scrollTo(0, y); tick(); $('.tabs [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); if (!to) scrollTo(0, y);
  for (const i of document.querySelectorAll('[data-photo]')) api('GET', '/photo/' + i.dataset.photo).then(r => { const f = new FileReader(); f.onload = () => i.src = f.result; f.readAsDataURL(toBlob(r.file)); }).catch(() => i.remove());
}
P.init(go); D.init(go);
A.retry = () => go(); A.lang = () => { S.lang = S.lang === 'dv' ? 'en' : 'dv'; store.set('lang', S.lang); go(); };
A.role = async k => { if (S.user) await api('POST', '/auth/logout'); S.user = S.op = S.scan = null; if (k) { S.user = await api('POST', '/auth/login', { email: k + '@demo.test', password: 'demo1234' }); go(P.home(S.user)); } else go('home'); };
A.reset = async () => { await globalThis.KANDU_RESET(); };
const run = async (fn, el) => { if (el?.disabled) return; if (el) el.disabled = true; try { await fn(); } catch (e) { if (!e.code) console.error(e); toast(e.message, true); if (e.code === 'expired' || e.code === 'seat_taken') go(null, { keep: true }); } finally { if (el) el.disabled = false; } };
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'), a = e.target.closest('[data-a]'); if (g) return go(g.dataset.go); if (!a || a.closest('dialog')) return; const i = a.dataset.a.indexOf(':'), k = i < 0 ? a.dataset.a : a.dataset.a.slice(0, i); keep(a.closest('form')); run(() => A[k](i < 0 ? undefined : a.dataset.a.slice(i + 1)), a); });
document.addEventListener('submit', e => { const f = e.target.closest('[data-f]'); if (!f) return; e.preventDefault(); keep(f); run(() => F[f.dataset.f](values(f), f), e.submitter); });
// Remembers half-filled forms so redrawing the page never loses typing.
const keep = f => { if (!f) return; if (f.dataset.r) D.keepRoute(f); if (f.dataset.keep) { const v = values(f); delete v.photo; S[f.dataset.keep] = f.dataset.keep === 'draft' ? { ...v, ref: S.b?.ref } : { ...S[f.dataset.keep], ...v }; } };
document.addEventListener('input', e => keep(e.target.closest?.('form')));
document.addEventListener('change', e => { const c = e.target.dataset?.c, v = e.target.value; if (!c || !v) return; if (c === 'week') go('op/trips/' + v); else if (c === 'aday') go('admin/trips/' + v); else { S.q[c] = v; if (S.q.ret < S.q.date) S.q.ret = S.q.date; go(null, { keep: true }); } });
let ending; const tick = () => { const c = $('.clock'); if (!c) return; const s = Math.max(0, Math.round((Date.parse(c.dataset.until) - Date.now() - S.skew) / 1000)); $('span', c).textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; c.classList.toggle('low', s < 120); if (!s && !ending) { ending = true; setTimeout(() => { ending = false; if ($('.clock')) go(null, { keep: true }); }, 1200); } };
setInterval(tick, 1000);
addEventListener('popstate', () => { if (!local) { path = location.hash.slice(2) || 'home'; document.querySelectorAll('dialog').forEach(d => d.close()); go(null); } });
async function boot() {
  S.lang = store.get('lang') || 'en'; [S.cfg, S.locs] = await Promise.all([api('GET', '/config'), api('GET', '/locations')]); S.user = S.cfg.user; S.skew = Date.parse(S.cfg.now) - Date.now();
  go(local ? (store.get('path') || 'home') : location.hash.slice(2) || 'home');
}
boot().catch(e => { $('#app').innerHTML = h`<div class="wrap page stack narrow"><h1>The site could not start</h1><p>${e.message}</p></div>`.html; console.error(e); });
