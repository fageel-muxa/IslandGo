// Starts the app: page changes, header, buttons and forms.
import { h, raw, $, S, store, api, t, toast, toBlob, LOGO, local, values, icon } from './ui.js';
import * as P from './passenger.js'; import * as D from './dash.js'; import * as R from './promo.js'; import * as BT from './boats.js';
const t0 = Date.now();
const V = { ...P.V, ...D.V, ...R.V, ...BT.V }, A = { ...P.A, ...D.A, ...R.A, ...BT.A }, F = { ...P.F, ...D.F, ...BT.F }; let path = 'home', seq = 0;
const TITLES = { home: 'Ferry and speedboat tickets in the Maldives', trips: 'Choose a trip', seats: 'Choose seats', details: 'Passenger details', review: 'Review and pay', booking: 'Your booking', find: 'Find booking', login: 'Sign in', signup: 'Create an account', mine: 'My bookings', partner: 'Boat operator registration', about: 'About', contact: 'Contact us', help: 'Help centre', faq: 'Questions', terms: 'Terms and conditions', privacy: 'Privacy policy', refunds: 'Cancellation and refunds', advertise: 'Advertise with us', admin: 'Admin', op: 'Operator', boats: 'Speedboats and ferries', boat: 'Boat timetable', hire: 'Charter a speedboat', charter: 'Your charter', transfer: 'Pay by bank transfer' };
const NAV = () => [['home', 'Home', 'home'], ['boats', 'Boats', 'speedboat'], ['boats/charter', 'Charter', 'route'], ['find', t('Find booking'), 'ticket'], ['help', 'Help', 'help'], ['partner', 'For operators', 'ship'], ...(S.user ? [[P.home(S.user), S.user.role === 'customer' ? t('My bookings') : 'Dashboard', S.user.role === 'customer' ? 'user' : 'dash']] : [['login', t('Sign in'), 'user']])];
const ALIAS = { boat: 'boats', hire: 'boats/charter', charter: 'boats/charter' };
const curOf = items => { const n = path.split('/')[0]; return (items.find(([g]) => g === path) || items.find(([g]) => g === ALIAS[n]) || items.find(([g]) => g.split('/')[0] === n))?.[0]; };
// Phones and tablets get an app-style bar at the bottom. Desktop keeps the top menu.
const BNAV = () => [['home', 'Home', 'home'], ['boats', 'Boats', 'speedboat'], ['boats/charter', 'Charter', 'route'], ['find', 'My ticket', 'ticket'], S.user ? [P.home(S.user), S.user.role === 'customer' ? 'Account' : 'Dashboard', S.user.role === 'customer' ? 'user' : 'dash'] : ['login', t('Sign in'), 'user']];
const bnav = () => { const c = curOf(BNAV()); return h`<nav class="bnav" aria-label="Quick menu">${BNAV().map(([g, l, ic]) => h`<button data-go="${g}" ${g === c ? raw('aria-current="page"') : ''}>${icon(ic)}<span>${l}</span></button>`)}</nav>`; };
const header = cur => h`<header class="top"><div class="wrap"><button class="brand" data-go="home" aria-label="${S.cfg.site.name} home">${LOGO}<span>${R.brandName()}</span></button>
  <nav class="menu" id="menu" aria-label="Main">${NAV().map(([g, l, ic]) => h`<button data-go="${g}" class="${g === 'login' ? 'm-only' : ''}" ${g === curOf(NAV()) ? raw('aria-current="page"') : ''}>${icon(ic)}${l}</button>`)}${S.user && h`<button data-a="logout">${icon('logout')}${t('Sign out')}</button>`}</nav>
  <div class="acts"><button class="icon-btn theme" data-a="theme" aria-label="Switch between light and dark mode" title="Light or dark mode">${icon('sun', 'sun')}${icon('moon', 'moon')}</button>${!S.user && h`<button class="btn pri sm signin" data-go="login">${t('Sign in')}</button>`}<button class="icon-btn burger" data-a="menu" aria-label="Menu" aria-expanded="false" aria-controls="menu">${icon('menu')}</button></div></div></header>`;
const frame = (body, cur) => h`${local && h`<div class="preview"><div class="wrap"><span>View as</span>${[['', 'Passenger'], ['blue', 'Operator'], ['crew', 'Crew'], ['admin', 'Admin']].map(([k, l]) => h`<button data-a="role:${k}" aria-pressed="${String(k ? S.user?.email === k + '@demo.test' : !S.user)}">${l}</button>`)}<button data-a="reset">Reset demo</button></div></div>`}
${header(cur)}${R.ticker()}${S.cfg.test_mode && h`<div class="testbar"><div class="wrap">${S.cfg.demo ? 'Demo data. ' : ''}Payments are in test mode. No real money moves and tickets are not valid for travel.</div></div>`}<main id="main">${body}</main>${R.footer()}${bnav()}`;
const bar = { on() { const b = $('#loadbar'); b.className = ''; void b.offsetWidth; b.className = 'on'; }, off() { const b = $('#loadbar'); if (b.className === 'on') b.className = 'done'; } };
const skeleton = () => h`<div class="wrap page stack" aria-busy="true" aria-label="Loading">${[1, 2, 3].map(() => h`<div class="sk-card"><span class="sk" style="width:55%;height:26px"></span><span class="sk" style="width:85%;height:14px"></span><span class="sk" style="width:35%;height:14px"></span></div>`)}</div>`;
async function go(to, opt = {}) {
  if (to) path = to; const n = ++seq, [name, ...args] = path.split('/'), y = scrollY; D.stopCam();
  if (!local && to) { const hash = '#/' + (name === 'b' ? 'booking' : path); if (location.hash !== hash) history.pushState(null, '', hash); } else if (local && to) store.set('path', path);
  const slow = setTimeout(() => { if (n !== seq) return; bar.on(); if (to && ['trips', 'mine', 'admin', 'op'].includes(name) && $('#main')) $('#main').innerHTML = skeleton().html; }, 180);
  let body; try { body = await (V[name] || V.home)(...args); } catch (e) { if (e.code === 'auth') { S.user = null; clearTimeout(slow); return go('login'); } body = h`<div class="wrap page stack narrow"><div class="empty"><span class="tint rose">${icon('alert')}</span><h2>That did not load</h2><p class="mute">${e.message}</p><div class="row" style="justify-content:center"><button class="btn pri" data-a="retry">Try again</button><button class="btn" data-go="home">Go to the home page</button></div></div></div>`; if (!e.code) console.error(e); }
  clearTimeout(slow); if (n !== seq || !body) return; // a newer page took over
  $('#app').innerHTML = frame(body, name).html; bar.off(); document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr'; document.title = `${S.cfg.site.name} · ${TITLES[name] || TITLES.home}`;
  if (to && !opt.keep) { scrollTo(0, 0); } else scrollTo(0, y); tick(); $('.tabs [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); if (!to) scrollTo(0, y);
  for (const i of document.querySelectorAll('[data-photo]')) api('GET', '/photo/' + i.dataset.photo).then(r => { const f = new FileReader(); f.onload = () => i.src = f.result; f.readAsDataURL(toBlob(r.file)); }).catch(() => i.remove());
  R.trackAds();
}
P.init(go); D.init(go); R.init(go); BT.init(go);
A.retry = () => go(); A.reload = () => location.reload();
A.theme = () => { const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = next; store.set('theme', next); };
A.menu = () => { const top = $('.top'), open = top.classList.toggle('open'), b = $('.burger'); b.setAttribute('aria-expanded', String(open)); b.innerHTML = icon(open ? 'close' : 'menu').html; };
A.role = async k => { if (S.user) await api('POST', '/auth/logout'); S.user = S.op = S.scan = null; if (k) { S.user = await api('POST', '/auth/login', { email: k + '@demo.test', password: 'demo1234' }); go(P.home(S.user)); } else go('home'); };
A.reset = async () => { await globalThis.KANDU_RESET(); };
const run = async (fn, el) => { if (el?.disabled) return; if (el) el.disabled = true; try { await fn(); } catch (e) { if (!e.code) console.error(e); toast(e.message, true); if (e.code === 'expired' || e.code === 'seat_taken') go(null, { keep: true }); } finally { if (el) el.disabled = false; } };
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'), a = e.target.closest('[data-a]'); if (g) return go(g.dataset.go); if (!a || a.closest('dialog')) return; const i = a.dataset.a.indexOf(':'), k = i < 0 ? a.dataset.a : a.dataset.a.slice(0, i); keep(a.closest('form')); run(() => A[k](i < 0 ? undefined : a.dataset.a.slice(i + 1)), a); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('.top.open')) A.menu(); });
document.addEventListener('submit', e => { const f = e.target.closest('[data-f]'); if (!f) return; e.preventDefault(); keep(f); run(() => F[f.dataset.f](values(f), f), e.submitter); });
// Remembers half-filled forms so redrawing the page never loses typing.
const keep = f => { if (!f) return; if (f.dataset.r) D.keepRoute(f); if (f.dataset.keep) { const v = values(f); delete v.photo; S[f.dataset.keep] = f.dataset.keep === 'draft' ? { ...v, ref: S.b?.ref } : { ...S[f.dataset.keep], ...v }; } };
document.addEventListener('input', e => keep(e.target.closest?.('form')));
document.addEventListener('change', e => { const c = e.target.dataset?.c, v = e.target.value; if (!c || !v) return; if (c === 'week') go('op/trips/' + v); else if (c === 'aday') go('admin/trips/' + v); else { S.q[c] = v; if (S.q.ret < S.q.date) S.q.ret = S.q.date; go(null, { keep: true }); } });
let ending; const tick = () => { const c = $('.clock'); if (!c) return; const s = Math.max(0, Math.round((Date.parse(c.dataset.until) - Date.now() - S.skew) / 1000)); $('span', c).textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; c.classList.toggle('low', s < 120); if (!s && !ending) { ending = true; setTimeout(() => { ending = false; if ($('.clock')) go(null, { keep: true }); }, 1200); } };
setInterval(tick, 1000);
setInterval(() => R.loadPromo(), 5 * 60000); // new announcements and ads show on the next page change
addEventListener('popstate', () => { if (!local && S.cfg) { path = location.hash.slice(2) || 'home'; document.querySelectorAll('dialog').forEach(d => d.close()); go(null); } });
async function boot() {
  S.lang = 'en'; [S.cfg, S.locs] = await Promise.all([api('GET', '/config'), api('GET', '/locations'), R.loadPromo()]); S.user = S.cfg.user; S.skew = Date.parse(S.cfg.now) - Date.now();
  await go(local ? (store.get('path') || 'home') : location.hash.slice(2) || 'home'); hideSplash();
}
// The splash stays about one second, then fades.
const hideSplash = () => setTimeout(() => { const s = $('#splash'); if (!s) return; s.classList.add('out'); setTimeout(() => s.remove(), 400); }, Math.max(0, 1000 - (Date.now() - t0)));
boot().catch(e => { hideSplash(); $('#app').innerHTML = h`<div class="wrap page stack narrow"><div class="empty"><span class="tint rose">${icon('alert')}</span><h1>The site could not start</h1><p class="mute">${e.message}</p><button class="btn pri" data-a="reload">Try again</button></div></div>`.html; console.error(e); });
