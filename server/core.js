// The API. handle(db, env, request) returns { status, body } and never trusts the browser for permissions or prices.
import { AppError, fail, nowIso, addMin, addDays, mvDate, mvTime, mvIso, niceDate, uid, randCode, randToken, sha256, hashPassword, checkPassword, safeEq, str, email, phone, int, oneOf, dateStr, timeStr, csv } from './lib.js';
import { loadSettings, saveSetting, DEFAULTS } from './settings.js';
import * as X from './services.js';
import { register, bankFields, agentsOf, payAccounts } from './extra.js';

const R = [];
const on = (spec, who, fn) => { const [m, p] = spec.split(' '); R.push({ m, who, fn, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$') }); };
const money = v => int(Math.round(Number(v) * 100), 'Amount', 0, 100000000);

// ---------- guards ----------
const ADMIN = ['super_admin'], PLATFORM = ['super_admin', 'platform_staff'];
const gate = {
  any: () => {}, user: c => c.user || fail(401, 'Sign in to continue.', 'auth'),
  admin: c => { gate.user(c); ADMIN.includes(c.user.role) || fail(403, 'Only the Super Admin can do this.', 'forbidden'); },
  platform: c => { gate.user(c); PLATFORM.includes(c.user.role) || fail(403, 'You do not have access to this.', 'forbidden'); },
  // Operator area. Operators are always locked to their own business; the Super Admin may act for a chosen one.
  crew: async c => {
    gate.user(c);
    if (c.user.operator_id) { c.op = await c.db.one('operators', { id: c.user.operator_id }); if (c.op.status !== 'approved') fail(403, 'Your operator account is not approved yet.', 'not_approved'); }
    else if (PLATFORM.includes(c.user.role) && (c.query.op || c.body.op)) c.op = await c.db.one('operators', { id: String(c.query.op || c.body.op) }) || fail(404, 'Operator not found.');
    else fail(403, 'You do not have access to this.', 'forbidden');
  },
  owner: async c => { await gate.crew(c); if (!['operator_owner', 'super_admin'].includes(c.user.role)) fail(403, 'Only the business owner can do this.', 'forbidden'); },
};
const mine = async (c, table, id) => { const r = await c.db.one(table, { id: String(id) }); return r && r.operator_id === c.op.id ? r : fail(404, 'Not found.', 'not_found'); };
async function limit(c, bucket, max, minutes) {
  if ((await c.db.find('attempts', { bucket, at: { gt: addMin(nowIso(), -minutes) } })).length >= max) fail(429, 'Too many attempts. Wait a few minutes and try again.', 'rate');
  await c.db.insert('attempts', { id: uid('att'), bucket, at: nowIso() });
}
const pubUser = u => u && { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, operator_id: u.operator_id, status: u.status };
async function newSession(c, u) { const token = randToken(); await c.db.insert('sessions', { token_hash: await sha256(token), user_id: u.id, expires_at: addMin(nowIso(), 60 * 24 * (u.role === 'customer' ? 30 : 7)) }); c.setSession = token; return pubUser(u); }
const password = v => { v = String(v || ''); if (v.length < 8 || v.length > 200) fail(400, 'Use a password with at least 8 characters.', 'invalid'); return v; };
async function makeUser(t, f) { try { return await t.insert('users', { id: uid('usr'), status: 'active', created_at: nowIso(), ...f }); } catch (e) { if (e.code === '23505') fail(409, 'An account with this email already exists.', 'exists'); throw e; } }
const upload = (f, kinds, label) => {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(f?.data || ''); if (!m || !kinds.includes(m[1])) fail(400, `${label} must be a ${kinds.map(k => k.split('/')[1].toUpperCase()).join(', ')} file.`, 'invalid');
  if (m[2].length > 4.2e6) fail(400, `${label} is too large. Keep it under 3 MB.`, 'invalid');
  const h = atob(m[2].slice(0, 16)), ok = { 'image/jpeg': h.startsWith('\xff\xd8\xff'), 'image/png': h.startsWith('\x89PNG'), 'image/webp': h.startsWith('RIFF'), 'application/pdf': h.startsWith('%PDF') }[m[1]];
  if (!ok) fail(400, `${label} does not look like a valid file.`, 'invalid');
  return { mime: m[1], name: String(f.name || 'file').replace(/[^\w. -]/g, '_').slice(0, 80), data: m[2] };
};

// ---------- public ----------
on('GET /config', 'any', async c => ({ site: c.S.site, payments: { online_enabled: c.S.payments.online_enabled, transfer_enabled: c.S.payments.transfer_enabled }, fees: { per_passenger: c.S.fees.per_passenger, percent: c.S.fees.percent }, booking: c.S.booking, ads: c.S.ads, terms: X.termsText(c.S.cancel), today: mvDate(nowIso()), now: nowIso(), test_mode: c.env.gateway.name === 'test', demo: !!c.env.demo, user: pubUser(c.user) }));
on('GET /locations', 'any', async c => (await c.db.find('locations', { status: 'active' }, { order: [['name', 'asc']] })).map(({ id, name, name_dv, atoll, kind }) => ({ id, name, name_dv, atoll, kind })));
on('GET /search', 'any', async c => { const q = c.query, date = dateStr(q.date); if (!q.from || !q.to) fail(400, 'Choose where you leave from and where you are going.', 'invalid'); if (q.from === q.to) fail(400, 'Choose two different places.', 'invalid'); return X.search(c.db, c.S, { from: q.from, to: q.to, date, pax: int(q.pax || 1, 'Passengers', 1, c.S.booking.max_pax) }); });
on('GET /trips/:id/seats', 'any', async c => {
  const trip = await c.db.one('trips', { id: c.p.id }); if (!trip || !['published', 'delayed'].includes(trip.status)) fail(404, 'That trip is no longer on sale.', 'trip_gone');
  const f = int(c.query.from, 'From', 0, 50), t = int(c.query.to, 'To', f + 1, 50), res = await c.db.find('seat_reservations', { trip_id: trip.id }), state = {};
  for (const s of X.seatsOf(trip.layout)) state[s] = trip.blocked.includes(s) ? 'blocked' : 'available';
  for (const r of res) if (r.from_seg < t && f < r.to_seg && state[r.seat] === 'available') { if (r.kind === 'booked') state[r.seat] = 'booked'; else if (r.expires_at > nowIso()) state[r.seat] = 'held'; }
  return { layout: trip.layout, state };
});
// ---------- announcements and advertisements ----------
export const PLACEMENTS = { billboard: [970, 250], leaderboard_lg: [970, 90], leaderboard: [728, 90], medium_rect: [300, 250], large_rect: [336, 280], half_page: [300, 600], mobile_banner: [320, 50], mobile_lg: [320, 100] };
const KINDS = ['news', 'schedule', 'delay', 'offer', 'advisory', 'route'];
const live = r => r.active && (!r.starts_at || r.starts_at <= nowIso()) && (!r.ends_at || r.ends_at > nowIso());
const pubAd = ({ image, ...a }) => ({ ...a, has_image: !!image });
const when = (v, label) => { if (!v) return null; const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(String(v)); if (!m) fail(400, `${label} must be a date and time.`, 'invalid'); return mvIso(dateStr(m[1], label), timeStr(m[2], label)); };
const link = v => { v = str(v, 'Link', { opt: true, max: 500 }); if (v && !/^(https?:\/\/[^\s<>"]+|#\/[\w/-]*)$/.test(v)) fail(400, 'The link must start with https:// or #/ for a page on this site.', 'invalid'); return v || null; };
const window_ = b => { const starts_at = when(b.starts, 'Start'), ends_at = when(b.ends, 'End'); if (starts_at && ends_at && ends_at <= starts_at) fail(400, 'The end must come after the start.', 'invalid'); return { starts_at, ends_at }; };
on('GET /promo', 'any', async c => ({
  announcements: (await c.db.find('announcements', { active: true }, { order: [['sort', 'asc'], ['created_at', 'desc']] })).filter(live).slice(0, 12).map(({ id, kind, message, link }) => ({ id, kind, message, link })),
  ads: (await c.db.find('ads', { active: true })).filter(live).map(({ id, title, placement, url, image }) => ({ id, title, placement, url, has_image: !!image })),
}));
on('GET /ad/:id/image', 'any', async c => { const a = await c.db.one('ads', { id: c.p.id }); if (!a?.image) fail(404, 'Not found.'); return { file: { name: 'ad', mime: a.image_mime, base64: a.image, inline: true } }; });
const bump = (db, id, k) => db.tx(async t => { const a = await t.lock('ads', String(id)); if (a) await t.update('ads', { id: a.id }, { [k]: a[k] + 1 }); return a; });
on('POST /ads/seen', 'any', async c => { const ids = [...new Set(Array.isArray(c.body.ids) ? c.body.ids.map(String) : [])].slice(0, 12); for (const id of ids) await bump(c.db, id, 'impressions'); return { ok: true }; });
on('POST /ads/:id/click', 'any', async c => { const a = await bump(c.db, c.p.id, 'clicks') || fail(404, 'Not found.'); return { url: a.url }; });
on('GET /admin/announcements', 'admin', c => c.db.find('announcements', {}, { order: [['sort', 'asc'], ['created_at', 'desc']] }));
on('POST /admin/announcements', 'admin', async c => {
  const b = c.body, old = b.id && (await c.db.one('announcements', { id: String(b.id) }) || fail(404, 'Not found.'));
  const f = { kind: oneOf(b.kind, 'Type', KINDS), message: str(b.message, 'Message', { min: 3, max: 240 }), link: link(b.link), ...window_(b), active: !!b.active, sort: int(b.sort || 0, 'Order', -1000, 1000) };
  if (old) await c.db.update('announcements', { id: old.id }, f); const id = old?.id || (await c.db.insert('announcements', { id: uid('ann'), ...f, created_at: nowIso() })).id;
  await X.audit(c.db, c, old ? 'announcement.updated' : 'announcement.created', 'announcement', id, old || null, f); return { ok: true };
});
on('POST /admin/announcements/:id/delete', 'admin', async c => { const old = await c.db.one('announcements', { id: c.p.id }) || fail(404, 'Not found.'); await c.db.remove('announcements', { id: old.id }); await X.audit(c.db, c, 'announcement.deleted', 'announcement', old.id, old, null); return { ok: true }; });
on('GET /admin/ads', 'admin', async c => (await c.db.find('ads', {}, { order: [['created_at', 'desc']] })).map(pubAd));
on('POST /admin/ads', 'admin', async c => {
  const b = c.body, old = b.id && (await c.db.one('ads', { id: String(b.id) }) || fail(404, 'Not found.'));
  const f = { title: str(b.title, 'Name', { max: 80 }), placement: oneOf(b.placement, 'Placement', Object.keys(PLACEMENTS)), url: link(b.url), ...window_(b), active: !!b.active };
  if (b.image) { const p = upload(b.image, ['image/jpeg', 'image/png', 'image/webp'], 'The image'); f.image_mime = p.mime; f.image = p.data; } else if (!old) fail(400, 'Add the advertisement image.', 'invalid');
  if (old) await c.db.update('ads', { id: old.id }, f); const id = old?.id || (await c.db.insert('ads', { id: uid('adv'), ...f, impressions: 0, clicks: 0, created_at: nowIso() })).id;
  const { image, ...logged } = f; await X.audit(c.db, c, old ? 'ad.updated' : 'ad.created', 'ad', id, old ? pubAd(old) : null, logged); return { ok: true };
});
on('POST /admin/ads/:id/delete', 'admin', async c => { const old = await c.db.one('ads', { id: c.p.id }) || fail(404, 'Not found.'); await c.db.remove('ads', { id: old.id }); await X.audit(c.db, c, 'ad.deleted', 'ad', old.id, pubAd(old), null); return { ok: true }; });

on('GET /photo/:id', 'any',async c => { const f = await c.db.one('files', { id: c.p.id, kind: 'boat_photo' }) || fail(404, 'Not found.'); return { file: { name: f.name, mime: f.mime, base64: f.data, inline: true } }; });

on('POST /bookings', 'any', c => X.createHold(c.db, c, c.body));
on('GET /bookings/:ref', 'any', async c => X.bookingView(c.db, await X.access(c.db, c, c.p.ref, c.token)));
on('POST /bookings/:ref/details', 'any', c => X.saveDetails(c.db, c, c.p.ref, c.token, c.body));
on('POST /bookings/:ref/release', 'any', c => X.releaseHold(c.db, c, c.p.ref, c.token));
on('POST /bookings/:ref/pay', 'any', async c => { const r = await X.startPayment(c.db, c, c.p.ref, c.token, c.body); if (r.method === 'bank_transfer') r.accounts = await payAccounts(c.db, c.S, await X.access(c.db, c, c.p.ref, c.token)); return r; });
on('POST /bookings/:ref/transfer', 'any', c => X.submitTransfer(c.db, c, c.p.ref, c.token, c.body, upload(c.body.receipt, ['image/jpeg', 'image/png', 'application/pdf'], 'The receipt')));
on('GET /bookings/:ref/cancel', 'any', async c => X.cancelQuote(c.db, await X.access(c.db, c, c.p.ref, c.token)));
on('POST /bookings/:ref/cancel', 'any', async c => X.cancelBooking(c.db, c, await X.access(c.db, c, c.p.ref, c.token)));
on('POST /bookings/:ref/dispute', 'any', async c => { const b = await X.access(c.db, c, c.p.ref, c.token); await limit(c, 'dispute:' + b.id, 3, 1440); await c.db.insert('disputes', { id: uid('dsp'), booking_id: b.id, message: str(c.body.message, 'Message', { min: 5, max: 1000 }), status: 'open', created_at: nowIso() }); return { ok: true }; });
on('GET /bookings/:ref/pdf', 'any', async c => { const b = await X.access(c.db, c, c.p.ref, c.token); return { file: { name: `ticket-${b.ref}.pdf`, mime: 'application/pdf', base64: await X.bookingPdf(c.db, c.env, b.id, c.query.ticket) } }; });
on('POST /find', 'any', async c => {
  const ref = str(c.body.ref, 'Booking reference', { max: 12 }).toUpperCase(), who = str(c.body.contact, 'Email or mobile number', { max: 120 }).toLowerCase().replace(/[\s-]/g, '');
  await limit(c, 'find:' + (c.ip || 'x'), 12, 15); await limit(c, 'find:' + ref, 5, 15);
  const b = await c.db.one('bookings', { ref }); let test_code;
  if (b?.email && (b.email === who || (b.phone && b.phone.slice(-7) === who.replace(/\D/g, '').slice(-7)))) test_code = await sendCode(c, 'find', b.id, b.email, 'lookup_code', { ref }, b.id);
  return { ok: true, test_code }; // same answer whether or not the booking exists
});
async function sendCode(c, purpose, subject, to, template, vars, booking_id) {
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
  await c.db.remove('codes', { purpose, subject }); await c.db.insert('codes', { id: uid('cod'), purpose, subject, code_hash: await sha256(subject + code), tries: 0, expires_at: addMin(nowIso(), 10) });
  await X.notify(c.db, c, to, template, { ...vars, code }, booking_id); return c.env.demo && !c.env.sendMail ? code : undefined;
}
async function useCode(c, purpose, subject, code) {
  const k = subject && await c.db.one('codes', { purpose, subject }), bad = () => fail(400, 'That code is wrong or has expired.', 'code');
  if (!k || k.expires_at <= nowIso() || k.tries >= 5) bad();
  if (!await c.db.update('codes', { id: k.id, tries: k.tries }, { tries: k.tries + 1 }) || !safeEq(k.code_hash, await sha256(subject + String(code || '').trim()))) bad();
  await c.db.remove('codes', { id: k.id });
}
on('POST /find/verify', 'any', async c => { const b = await c.db.one('bookings', { ref: String(c.body.ref || '').toUpperCase() }); await useCode(c, 'find', b?.id, c.body.code); const token = randToken(); await c.db.insert('booking_access', { token_hash: await sha256(token), booking_id: b.id, created_at: nowIso() }); return { ref: b.ref, token }; });

// ---------- payments ----------
on('GET /testpay/:id', 'any', async c => { if (c.env.gateway.name !== 'test') fail(404, 'Not found.'); const p = await c.db.one('payments', { id: c.p.id }) || fail(404, 'Payment not found.'); const b = await c.db.one('bookings', { id: p.booking_id }); return { amount: p.amount, status: p.status, ref: b.ref }; });
on('POST /testpay/:id', 'any', async c => { if (c.env.gateway.name !== 'test') fail(404, 'Not found.'); const p = await c.db.one('payments', { id: c.p.id }) || fail(404, 'Payment not found.'); oneOf(c.body.outcome, 'Outcome', ['confirmed', 'failed']); await c.db.update('test_gateway', { id: p.provider_ref, state: ['pending', 'failed'] }, { state: c.body.outcome }); return { ok: true }; });
// Browser return and provider notifications both end in the same server-side check with the provider.
on('POST /payments/:id/check', 'any', async c => { const status = await X.verifyOnline(c.db, c, c.p.id), p = await c.db.one('payments', { id: c.p.id }), b = await c.db.one('bookings', { id: p.booking_id }); return { status, ref: b.ref }; });
on('POST /webhook/:provider', 'any', async c => { const ref = String(c.body.transactionId || c.body.id || ''); const p = ref && await c.db.one('payments', { provider: c.p.provider, provider_ref: ref }); if (p) await X.verifyOnline(c.db, c, p.id); return { ok: true }; });

// ---------- accounts ----------
on('POST /auth/signup', 'any', async c => { await limit(c, 'signup:' + c.ip, 10, 60); return newSession(c, await makeUser(c.db, { name: str(c.body.name, 'Your name', { min: 2, max: 80 }), email: email(c.body.email), phone: phone(c.body.phone), password_hash: await hashPassword(password(c.body.password)), role: 'customer', operator_id: null })); });
on('POST /auth/login', 'any', async c => { const e = email(c.body.email); await limit(c, 'login:' + e, 8, 15); await limit(c, 'loginip:' + c.ip, 40, 15); const u = await c.db.one('users', { email: e }); const ok = await checkPassword(String(c.body.password || ''), u?.password_hash || DUMMY); if (!u || !ok) fail(401, 'The email or password is not right.', 'login'); if (u.status !== 'active') fail(403, 'This account is suspended. Contact support.', 'suspended'); return newSession(c, u); });
const DUMMY = 'p2$210000$00000000000000000000000000000000$' + '0'.repeat(64);
on('POST /auth/logout', 'any', async c => { if (c.session) await c.db.remove('sessions', { token_hash: await sha256(c.session) }); c.setSession = ''; return { ok: true }; });
on('POST /auth/forgot', 'any', async c => { const e = email(c.body.email); await limit(c, 'forgot:' + e, 4, 60); const u = await c.db.one('users', { email: e }); return { ok: true, test_code: u ? await sendCode(c, 'reset', u.id, e, 'reset_code', {}) : undefined }; });
on('POST /auth/reset', 'any', async c => { const u = await c.db.one('users', { email: email(c.body.email) }), pw = password(c.body.password); await useCode(c, 'reset', u?.id, c.body.code); await c.db.update('users', { id: u.id }, { password_hash: await hashPassword(pw) }); await c.db.remove('sessions', { user_id: u.id }); return newSession(c, u); });
on('POST /auth/password', 'user', async c => { await limit(c, 'pw:' + c.user.id, 8, 15); const pw = password(c.body.password); if (!await checkPassword(String(c.body.current || ''), c.user.password_hash)) fail(400, 'Your current password is not right.', 'invalid'); await c.db.update('users', { id: c.user.id }, { password_hash: await hashPassword(pw) }); await c.db.remove('sessions', { user_id: c.user.id }); await newSession(c, c.user); return { ok: true }; });
on('GET /me/bookings', 'user', async c => { const out = []; for (const b of await c.db.find('bookings', { user_id: c.user.id, status: ['pending_verification', 'confirmed', 'cancelled'] }, { order: [['created_at', 'desc']], limit: 50 })) out.push(await X.bookingView(c.db, b)); return out; });
on('POST /operator/signup', 'any', async c => {
  await limit(c, 'signup:' + c.ip, 10, 60); const b = c.body, o = { name: str(b.business, 'Business name', { max: 80 }), reg_no: str(b.reg_no, 'Business registration number', { max: 40 }), phone: phone(b.phone), email: email(b.email), address: str(b.address, 'Address', { max: 200 }), ...bankFields(b, true) }, hash = await hashPassword(password(b.password)), name = str(b.name, 'Your name', { min: 2, max: 80 });
  return newSession(c, await c.db.tx(async t => { const op = await t.insert('operators', { id: uid('opr'), ...o, status: 'pending', demo: !!c.env.demo, created_at: nowIso() }); const u = await makeUser(t, { name, email: o.email, phone: o.phone, password_hash: hash, role: 'operator_owner', operator_id: op.id }); await X.audit(t, { user: u }, 'operator.registered', 'operator', op.id, null, o, op.id); return u; }));
});
on('GET /operator/status', 'user', async c => { if (!c.user.operator_id) fail(403, 'You do not have access to this.'); const { id, name, reg_no, status, review_note } = await c.db.one('operators', { id: c.user.operator_id }); return { id, name, reg_no, status, review_note }; });

// ---------- operator: fleet ----------
const checkLayout = (layout, blocked, capacity) => {
  if (!Array.isArray(layout) || !layout.length || layout.length > 40 || layout.some(r => !Array.isArray(r) || r.length > 9)) fail(400, 'The seat layout is not valid.');
  layout = layout.map(r => r.map(s => s == null || s === '' ? null : str(s, 'Seat number', { max: 4 }).toUpperCase())); const seats = X.seatsOf(layout);
  if (!seats.length) fail(400, 'Add at least one seat.'); if (seats.some(s => !/^[A-Z0-9]+$/.test(s)) || new Set(seats).size !== seats.length) fail(400, 'Every seat needs its own number.');
  if (seats.length > capacity) fail(400, `The layout has ${seats.length} seats but the boat is registered for ${capacity}.`);
  return { layout, blocked: [...new Set((blocked || []).map(String))].filter(s => seats.includes(s)) };
};
on('GET /op/boats', 'crew', c => c.db.find('boats', { operator_id: c.op.id }, { order: [['name', 'asc']] }));
on('POST /op/boats', 'owner', async c => {
  const b = c.body, old = b.id && await mine(c, 'boats', b.id), capacity = int(b.capacity, 'Capacity', 1, 300), f = { name: str(b.name, 'Boat name', { max: 60 }), reg_no: str(b.reg_no, 'Registration number', { max: 40 }), kind: oneOf(b.kind, 'Boat type', ['speedboat', 'ferry']), phone: phone(b.phone), capacity, agents: agentsOf(b.agents), about: str(b.about, 'About this boat', { opt: true, max: 600 }) || null, ...checkLayout(b.layout, b.blocked, capacity) };
  if (b.photo) { const p = upload(b.photo, ['image/jpeg', 'image/png', 'image/webp'], 'The photo'); f.photo_id = (await c.db.insert('files', { id: uid('fil'), kind: 'boat_photo', ...p, operator_id: c.op.id, created_at: nowIso() })).id; }
  if (!old) { const r = await c.db.insert('boats', { id: uid('bot'), operator_id: c.op.id, ...f, status: c.S.booking.boat_approval && c.user.role !== 'super_admin' ? 'pending' : 'active', created_at: nowIso() }); await X.audit(c.db, c, 'boat.created', 'boat', r.id, null, { name: f.name, reg_no: f.reg_no }, c.op.id); return { boat: r, conflicts: 0 }; }
  await c.db.update('boats', { id: old.id }, f); await X.audit(c.db, c, 'boat.updated', 'boat', old.id, { name: old.name, layout: old.layout, blocked: old.blocked }, { name: f.name, layout: f.layout, blocked: f.blocked }, c.op.id);
  let conflicts = 0; // future trips take the new layout, unless that would leave a passenger without a seat
  if (JSON.stringify([old.layout, old.blocked]) !== JSON.stringify([f.layout, f.blocked])) for (const t of await c.db.find('trips', { boat_id: old.id, status: ['draft', 'published', 'delayed'], departs_at: { gt: nowIso() } })) if (!(await X.proposeChange(c.db, c, t.id, { layout: f.layout, blocked: f.blocked })).applied) conflicts++;
  return { boat: await c.db.one('boats', { id: old.id }), conflicts };
});

// ---------- operator: routes and fares ----------
const fullRoute = async (db, r) => ({ ...r, stops: await db.find('route_stops', { route_id: r.id }, { order: [['pos', 'asc']] }), fares: await db.find('fares', { route_id: r.id }, { order: [['from_pos', 'asc'], ['to_pos', 'asc']] }) });
on('GET /op/routes', 'crew', async c => Promise.all((await c.db.find('routes', { operator_id: c.op.id, status: ['active', 'suspended'] }, { order: [['name', 'asc']] })).map(r => fullRoute(c.db, r))));
on('POST /op/routes', 'owner', async c => {
  const b = c.body, old = b.id && await fullRoute(c.db, await mine(c, 'routes', b.id)), locs = await c.db.find('locations', { status: 'active' });
  if (!Array.isArray(b.stops) || b.stops.length < 2 || b.stops.length > 15) fail(400, 'A route needs from 2 to 15 stops.');
  const stops = b.stops.map((s, i) => ({ pos: i, location_id: locs.find(l => l.id === s.location_id)?.id || fail(400, `Choose a place for stop ${i + 1}.`), boarding_point: str(s.boarding_point, `Boarding point for stop ${i + 1}`, { max: 100 }), arrive_min: i ? int(s.arrive_min, 'Arrival time', 0, 2880) : 0, depart_min: i ? int(i === b.stops.length - 1 ? s.arrive_min : s.depart_min, 'Departure time', 0, 2880) : 0, report_min: int(s.report_min ?? 20, 'Reporting time', 0, 240) }));
  stops.forEach((s, i) => { if (i && (s.arrive_min <= stops[i - 1].depart_min || s.depart_min < s.arrive_min)) fail(400, `Check the times at stop ${i + 1}. Each stop must come after the one before.`); if (i && s.location_id === stops[i - 1].location_id) fail(400, 'Two stops in a row are the same place.'); });
  const fares = []; for (const f of b.fares || []) { if (f.amount === '' || f.amount == null) continue; const from_pos = int(f.from_pos, 'Fare', 0, stops.length - 2), to_pos = int(f.to_pos, 'Fare', from_pos + 1, stops.length - 1); fares.push({ from_pos, to_pos, amount: money(f.amount), enabled: f.enabled !== false }); }
  if (!fares.some(f => f.enabled)) fail(400, 'Set at least one fare.');
  if (new Set(fares.map(f => f.from_pos + '-' + f.to_pos)).size !== fares.length) fail(400, 'Each pair of stops can only have one fare.');
  const name = str(b.name || stops.map(s => locs.find(l => l.id === s.location_id).name).join(', '), 'Route name', { max: 200 }), key = a => JSON.stringify(a.map(s => [s.location_id, s.boarding_point, s.arrive_min, s.depart_min, s.report_min]));
  return c.db.tx(async t => {
    const r = old || await t.insert('routes', { id: uid('rte'), operator_id: c.op.id, name, status: 'active', created_at: nowIso() }), same = old && key(old.stops) === key(stops);
    if (old) await t.update('routes', { id: r.id }, { name });
    await t.remove('fares', { route_id: r.id });
    if (!same) { await t.remove('route_stops', { route_id: r.id }); for (const s of stops) await t.insert('route_stops', { id: uid('rst'), route_id: r.id, ...s }); }
    for (const f of fares) await t.insert('fares', { id: uid('far'), route_id: r.id, ...f });
    let updated = 0, kept = 0; const live = fares.filter(f => f.enabled).map(f => ({ f: f.from_pos, t: f.to_pos, a: f.amount }));
    if (old) for (const x of await t.find('trips', { route_id: r.id, status: ['draft', 'published', 'delayed'], departs_at: { gt: nowIso() } }, { order: [['id', 'asc']] })) {
      await t.lock('trips', x.id); // existing bookings keep the price they were sold at
      if (!same) { if ((await t.find('booking_legs', { trip_id: x.id }, { limit: 1 })).length) { kept++; continue; } await t.remove('trip_stops', { trip_id: x.id }); for (const s of stops) await t.insert('trip_stops', X.stopRow(x.id, x.departs_at, s)); }
      await t.update('trips', { id: x.id }, { fares: live }); updated++;
    }
    await X.audit(t, c, old ? 'fares.updated' : 'route.created', 'route', r.id, old ? { stops: old.stops.length, fares: old.fares.map(f => [f.from_pos, f.to_pos, f.amount / 100, f.enabled]) } : null, { name, stops: stops.length, fares: fares.map(f => [f.from_pos, f.to_pos, f.amount / 100, f.enabled]) }, c.op.id);
    return { route: await fullRoute(t, { ...r, name }), updated, kept };
  });
});
on('POST /op/routes/:id/archive', 'owner', async c => { const r = await mine(c, 'routes', c.p.id); if ((await c.db.find('schedules', { route_id: r.id, status: 'active' })).length) fail(409, 'Stop the schedules that use this route first.'); await c.db.update('routes', { id: r.id }, { status: 'archived' }); await X.audit(c.db, c, 'route.archived', 'route', r.id, null, { name: r.name }, c.op.id); return { ok: true }; });

// ---------- operator: schedules and trips ----------
const sellable = async (c, boat_id, route_id) => { const boat = await mine(c, 'boats', boat_id), route = await mine(c, 'routes', route_id); if (boat.status !== 'active') fail(409, boat.status === 'pending' ? 'This boat is waiting for Super Admin approval.' : 'This boat is suspended.', 'boat_status'); if (route.status !== 'active') fail(409, 'This route is not active.'); return { boat, route }; };
on('GET /op/schedules', 'crew', c => c.db.find('schedules', { operator_id: c.op.id }, { order: [['created_at', 'desc']] }));
// Owners, staff and the Super Admin (acting for an operator) can add and edit schedules.
on('POST /op/schedules', 'crew', async c => {
  const b = c.body, old = b.id && await mine(c, 'schedules', b.id), { boat, route } = await sellable(c, b.boat_id, b.route_id), days = [...new Set((b.days || []).map(Number))].filter(d => d >= 0 && d < 7).sort(); if (!days.length) fail(400, 'Choose at least one day of the week.');
  const start_date = dateStr(b.start_date, 'Start date'), end_date = b.end_date ? dateStr(b.end_date, 'End date') : null; if (end_date && end_date < start_date) fail(400, 'The end date is before the start date.');
  if (old) { // future trips without bookings are rebuilt at the new times; trips with bookings stay as they are
    if (old.status !== 'active') fail(409, 'This schedule is stopped. Add a new one instead.', 'state');
    const f = { route_id: route.id, boat_id: boat.id, days, depart_time: timeStr(b.depart_time, 'Departure time'), start_date, end_date };
    const r = await c.db.tx(async t => { await t.lock('schedules', old.id); await t.update('schedules', { id: old.id }, f); let removed = 0, kept = 0; for (const x of await t.find('trips', { schedule_id: old.id, departs_at: { gt: nowIso() } }, { order: [['id', 'asc']] })) { await t.lock('trips', x.id); if ((await t.find('booking_legs', { trip_id: x.id }, { limit: 1 })).length) kept++; else { await t.remove('trip_stops', { trip_id: x.id }); await t.remove('trips', { id: x.id }); removed++; } } await X.audit(t, c, 'schedule.updated', 'schedule', old.id, { days: old.days, depart_time: old.depart_time, boat_id: old.boat_id, route_id: old.route_id, end_date: old.end_date }, { ...f, removed, kept }, c.op.id); return { removed, kept }; });
    return { schedule: await c.db.one('schedules', { id: old.id }), trips: await X.generateTrips(c.db, old, c.S.booking.horizon_days), kept: r.kept };
  }
  const s = await c.db.insert('schedules', { id: uid('sch'), operator_id: c.op.id, route_id: route.id, boat_id: boat.id, days, depart_time: timeStr(b.depart_time, 'Departure time'), start_date, end_date, status: 'active', created_at: nowIso() });
  const trips = await X.generateTrips(c.db, s, c.S.booking.horizon_days); await X.audit(c.db, c, 'schedule.created', 'schedule', s.id, null, { days, depart_time: s.depart_time, start_date, end_date, trips }, c.op.id); return { schedule: s, trips };
});
on('POST /op/schedules/:id/stop', 'crew', async c => {
  const s = await mine(c, 'schedules', c.p.id);
  return c.db.tx(async t => { await t.lock('schedules', s.id); await t.update('schedules', { id: s.id }, { status: 'stopped' }); let removed = 0, kept = 0; for (const x of await t.find('trips', { schedule_id: s.id, departs_at: { gt: nowIso() } }, { order: [['id', 'asc']] })) { await t.lock('trips', x.id); if ((await t.find('booking_legs', { trip_id: x.id }, { limit: 1 })).length) kept++; else { await t.remove('trips', { id: x.id }); await t.remove('trip_stops', { trip_id: x.id }); removed++; } } await X.audit(t, c, 'schedule.stopped', 'schedule', s.id, null, { removed, kept }, c.op.id); return { removed, kept }; });
});
async function tripList(c, where) {
  const trips = await c.db.find('trips', where, { order: [['departs_at', 'asc']], limit: 300 }), ids = trips.map(t => t.id); if (!ids.length) return [];
  const [stops, legs, boats, locs, ch] = await Promise.all([c.db.find('trip_stops', { trip_id: ids }, { order: [['pos', 'asc']] }), c.db.find('booking_legs', { trip_id: ids, status: 'confirmed' }), c.db.find('boats', { id: trips.map(t => t.boat_id) }), c.db.find('locations'), c.db.find('trip_changes', { trip_id: ids, status: 'pending' })]);
  const L = Object.fromEntries(locs.map(l => [l.id, l.name])), B = Object.fromEntries(boats.map(b => [b.id, b.name]));
  return trips.map(t => ({ id: t.id, operator_id: t.operator_id, service_date: t.service_date, departs_at: t.departs_at, status: t.status, delay_min: t.delay_min, note: t.note, boat_id: t.boat_id, boat: B[t.boat_id], seats: X.seatsOf(t.layout).length - t.blocked.length, passengers: legs.filter(l => l.trip_id === t.id).reduce((n, l) => n + l.seats.length, 0), pending_change: ch.some(x => x.trip_id === t.id), stops: stops.filter(s => s.trip_id === t.id).map(s => ({ ...s, name: L[s.location_id] })) }));
}
on('GET /op/trips', 'crew', c => { const from = c.query.from ? dateStr(c.query.from) : mvDate(nowIso()); return tripList(c, { operator_id: c.op.id, service_date: { gte: from, lte: c.query.to ? dateStr(c.query.to) : addDays(from, 6) } }); });
on('POST /op/trips', 'owner', async c => {
  const b = c.body, { boat, route } = await sellable(c, b.boat_id, b.route_id), date = dateStr(b.date), time = timeStr(b.time, 'Departure time'); if (mvIso(date, time) <= nowIso()) fail(400, 'Choose a departure time in the future.');
  const t = await c.db.tx(async t => { const x = await X.makeTrip(t, { route, boat, date, time, status: b.draft ? 'draft' : 'published' }); await X.audit(t, c, b.draft ? 'trip.drafted' : 'trip.published', 'trip', x.id, null, { route: route.name, boat: boat.name, date, time }, c.op.id); return x; }); return { id: t.id };
});
on('POST /op/trips/:id/publish', 'owner', async c => { const t = await mine(c, 'trips', c.p.id); await sellable(c, t.boat_id, t.route_id); if (!await c.db.update('trips', { id: t.id, status: 'draft' }, { status: 'published' })) fail(409, 'Only a draft can be published.'); await X.audit(c.db, c, 'trip.published', 'trip', t.id, null, {}, c.op.id); return { ok: true }; });
on('POST /op/trips/:id/delay', 'crew', async c => { await mine(c, 'trips', c.p.id); return X.delayTrip(c.db, c, c.p.id, c.body.minutes, c.body.reason); });
on('POST /op/trips/:id/cancel', 'owner', async c => { await mine(c, 'trips', c.p.id); return X.cancelTrip(c.db, c, c.p.id, c.body.reason); });
on('POST /op/trips/:id/change', 'owner', async c => {
  const trip = await mine(c, 'trips', c.p.id), b = c.body, p = {};
  if (b.boat_id && b.boat_id !== trip.boat_id) { const boat = (await sellable(c, b.boat_id, trip.route_id)).boat; Object.assign(p, { boat_id: boat.id, layout: boat.layout, blocked: boat.blocked }); }
  if (b.blocked) p.blocked = checkLayout(p.layout || trip.layout, b.blocked, 999).blocked;
  if (b.stops) {
    const cur = await c.db.find('trip_stops', { trip_id: trip.id }, { order: [['pos', 'asc']] });
    p.stops = cur.map((s, i) => { const n = b.stops[i] || {}, iso = (v, l, o) => v ? new Date(Date.parse(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) ? v + ':00+05:00' : fail(400, `${l} is not valid.`))).toISOString() : o; const departs_at = iso(n.departs, 'Departure time', s.departs_at), arrives_at = i ? iso(n.arrives, 'Arrival time', s.arrives_at) : departs_at; return { pos: i, arrives_at, departs_at: i === cur.length - 1 ? arrives_at : departs_at, report_at: addMin(departs_at, -int(n.report_min ?? Math.round((Date.parse(s.departs_at) - Date.parse(s.report_at)) / 60000), 'Reporting time', 0, 240)), boarding_point: str(n.boarding_point ?? s.boarding_point, 'Boarding point', { max: 100 }) }; });
    p.stops.forEach((s, i) => { if ((i && s.arrives_at <= p.stops[i - 1].departs_at) || s.departs_at < s.arrives_at) fail(400, `Check the times at stop ${i + 1}. Each stop must come after the one before.`); }); if (p.stops[0].departs_at <= nowIso()) fail(400, 'Choose a departure time in the future.');
  }
  if (!Object.keys(p).length) fail(400, 'Nothing was changed.'); return X.proposeChange(c.db, c, trip.id, p);
});
const tripDetail = async c => {
  const trip = await mine(c, 'trips', c.p.id), [sum] = await tripList(c, { id: trip.id }), change = await c.db.one('trip_changes', { trip_id: trip.id, status: 'pending' }), tickets = await c.db.find('tickets', { trip_id: trip.id }), legs = await c.db.find('booking_legs', { trip_id: trip.id }), ids = [...new Set(legs.map(l => l.booking_id))], [bs, pax, res] = await Promise.all([c.db.find('bookings', { id: ids }), c.db.find('passengers', { booking_id: ids }), c.db.find('seat_reservations', { trip_id: trip.id })]);
  if (change) for (const a of change.affected) a.free = await X.changeOptions(c.db, trip, change, a.leg_id);
  return { ...sum, layout: trip.layout, blocked: trip.blocked, change, reserved: res.filter(r => r.kind === 'booked' || r.expires_at > nowIso()).map(r => ({ seat: r.seat, from_seg: r.from_seg, to_seg: r.to_seg, kind: r.kind })),
    manifest: tickets.filter(t => t.status !== 'cancelled').map(t => { const l = legs.find(x => x.id === t.leg_id), b = bs.find(x => x.id === t.booking_id), name = pos => sum.stops.find(s => s.pos === pos).name; return { ticket_id: t.id, code: t.code, seat: t.seat, status: t.status, boarded_at: t.boarded_at, passenger: pax.find(p => p.id === t.passenger_id).name, ref: b.ref, contact: b.contact_name, phone: b.phone, from: name(l.from_pos), to: name(l.to_pos), from_pos: l.from_pos, to_pos: l.to_pos }; }).sort((a, b) => a.from_pos - b.from_pos || a.seat.localeCompare(b.seat, 'en', { numeric: true })) };
};
on('GET /op/trips/:id', 'crew', tripDetail);
on('GET /op/trips/:id/csv', 'crew', async c => { const d = await tripDetail(c); return { file: { name: `manifest-${d.service_date}-${d.boat}.csv`.replace(/[^\w.-]/g, '-'), mime: 'text/csv', text: csv([['Seat', 'Passenger', 'From', 'To', 'Booking', 'Contact', 'Phone', 'Ticket', 'Status'], ...d.manifest.map(m => [m.seat, m.passenger, m.from, m.to, m.ref, m.contact, m.phone, m.code, m.status])]) } }; });
const myChange = async c => { const x = await mine(c, 'trip_changes', c.p.id); return x; };
on('POST /op/changes/:id/resolve', 'owner', async c => X.resolveChange(c.db, c, await myChange(c), c.body));
on('POST /op/changes/:id/publish', 'owner', async c => X.publishChange(c.db, c, await myChange(c)));
on('POST /op/changes/:id/discard', 'owner', async c => { const x = await myChange(c); await c.db.update('trip_changes', { id: x.id, status: 'pending' }, { status: 'discarded' }); return { ok: true }; });
on('POST /op/tickets/:id/seat', 'owner', async c => X.moveSeat(c.db, c, await mine(c, 'tickets', c.p.id), str(c.body.seat, 'Seat')));

// ---------- operator: check-in ----------
const findTicket = async c => { const raw = str(c.body.code, 'Ticket code', { max: 60 }).toUpperCase(), t = await c.db.one('tickets', raw.startsWith('KD1:') ? { token: raw.slice(4) } : { code: raw }); if (!t || t.operator_id !== c.op.id) fail(404, 'This ticket is not for one of your trips.', 'not_found'); return t; };
async function ticketInfo(c, t) { const leg = await c.db.one('booking_legs', { id: t.leg_id }), [v] = await X.legViews(c.db, [leg]), p = await c.db.one('passengers', { id: t.passenger_id }), today = mvDate(nowIso()); return { ticket_id: t.id, code: t.code, status: t.status, seat: t.seat, passenger: p.name, trip_id: t.trip_id, from: v.from, to: v.to, departs_at: v.departs_at, boat: v.boat, boarded_at: t.boarded_at, boarded_by: t.boarded_by, warning: t.status === 'boarded' ? `Already scanned. ${p.name} boarded on ${niceDate(t.boarded_at)} at ${mvTime(t.boarded_at)}.` : t.status === 'cancelled' ? 'This ticket was cancelled. Do not board.' : mvDate(v.departs_at) !== today ? `This ticket is for ${niceDate(v.departs_at)}, not today.` : null }; }
on('POST /op/checkin', 'crew', async c => ticketInfo(c, await findTicket(c)));
on('POST /op/checkin/board', 'crew', async c => { const t = await findTicket(c); const n = await c.db.update('tickets', { id: t.id, status: 'valid' }, { status: 'boarded', boarded_at: nowIso(), boarded_by: c.user.name }), now = await c.db.one('tickets', { id: t.id }); if (n) await X.audit(c.db, c, 'ticket.boarded', 'ticket', t.id, null, { code: t.code }, c.op.id); return { boarded: !!n, ...await ticketInfo(c, now), ...(n ? { warning: null } : {}) }; });
on('POST /op/checkin/undo', 'crew', async c => { const t = await findTicket(c); if (!await c.db.update('tickets', { id: t.id, status: 'boarded' }, { status: 'valid', boarded_at: null, boarded_by: null })) fail(409, 'This passenger is not marked as boarded.'); await X.audit(c.db, c, 'ticket.boarding_undone', 'ticket', t.id, null, { code: t.code }, c.op.id); return { ok: true }; });

// ---------- operator: bookings, money, staff ----------
async function legRows(c, where, lim = 300) {
  const legs = await c.db.find('booking_legs', where, { order: [['service_date', 'desc']], limit: lim }), ids = [...new Set(legs.map(l => l.booking_id))], [bs, pax, v] = await Promise.all([c.db.find('bookings', { id: ids }), c.db.find('passengers', { booking_id: ids }), X.legViews(c.db, legs)]);
  return legs.map((l, i) => { const b = bs.find(x => x.id === l.booking_id), pct = Number(l.commission_pct), kept = l.fare_total - l.refunded_fare, sold = ['confirmed'].includes(l.status) || (l.status === 'cancelled' && b.payment_status !== 'failed' && b.payment_status !== 'review'), commission = sold ? Math.round(kept * pct / 100) : 0; return { leg_id: l.id, booking_id: b.id, ref: b.ref, status: l.status, booking_status: b.status, payment_status: b.payment_status, date: l.service_date, from: v[i].from, to: v[i].to, departs_at: v[i].departs_at, operator: v[i].operator, operator_id: l.operator_id, trip_id: l.trip_id, boat: v[i].boat, seats: l.seats, passengers: pax.filter(p => p.booking_id === b.id).sort((x, y) => x.pos - y.pos).map(p => p.name), contact: b.contact_name, phone: b.phone, email: b.email, fare: sold ? l.fare_total : 0, refunded: sold ? l.refunded_fare : 0, commission, net: sold ? kept - commission : 0, fee: b.fee_total, settlement_id: l.settlement_id, created_at: b.created_at }; });
}
const SOLD = { status: ['confirmed', 'cancelled'] };
on('GET /op/bookings', 'crew', async c => (await legRows(c, { operator_id: c.op.id, ...SOLD, ...(c.query.from ? { service_date: { gte: dateStr(c.query.from) } } : {}) })).map(({ net, commission, fee, ...r }) => c.user.role === 'operator_staff' ? { ...r, fare: undefined, refunded: undefined } : r));
on('GET /op/overview', 'crew', async c => {
  const today = mvDate(nowIso()), trips = await tripList(c, { operator_id: c.op.id, service_date: { gte: today, lte: addDays(today, 1) } }), [boats, routes, changes, rows] = await Promise.all([c.db.find('boats', { operator_id: c.op.id }), c.db.find('routes', { operator_id: c.op.id, status: 'active' }), c.db.find('trip_changes', { operator_id: c.op.id, status: 'pending' }), legRows(c, { operator_id: c.op.id, ...SOLD, service_date: { gte: today.slice(0, 8) + '01' } })]), staff = c.user.role === 'operator_staff';
  return { operator: { id: c.op.id, name: c.op.name }, trips, boats: boats.length, boats_pending: boats.filter(b => b.status === 'pending').length, routes: routes.length, changes: changes.map(x => ({ id: x.id, trip_id: x.trip_id, open: x.affected.filter(a => !a.action).length })), month: staff ? null : { passengers: rows.filter(r => r.status === 'confirmed').reduce((n, r) => n + r.seats.length, 0), sales: rows.reduce((n, r) => n + r.fare, 0), net: rows.reduce((n, r) => n + r.net, 0) } };
});
const finance = async c => { const rows = await legRows(c, { operator_id: c.op.id, ...SOLD }, 2000), sum = (k, f = () => true) => rows.filter(f).reduce((n, r) => n + r[k], 0); return { sales: sum('fare'), refunded: sum('refunded'), commission: sum('commission'), net: sum('net'), unsettled: sum('net', r => !r.settlement_id), rows: rows.filter(r => r.fare).slice(0, 200), settlements: await c.db.find('settlements', { operator_id: c.op.id }, { order: [['created_at', 'desc']] }) }; };
on('GET /op/finance', 'owner', finance);
on('GET /op/finance/csv', 'owner', async c => ({ file: { name: 'sales.csv', mime: 'text/csv', text: csv([['Travel date', 'Booking', 'From', 'To', 'Seats', 'Status', 'Fare MVR', 'Refunded MVR', 'Commission MVR', 'Net MVR', 'Settled'], ...(await finance(c)).rows.map(r => [r.date, r.ref, r.from, r.to, r.seats.join(' '), r.status, r.fare / 100, r.refunded / 100, r.commission / 100, r.net / 100, r.settlement_id ? 'Yes' : 'No'])]) } }));
on('GET /op/staff', 'owner', async c => (await c.db.find('users', { operator_id: c.op.id })).map(pubUser));
on('POST /op/staff', 'owner', async c => { const u = await makeUser(c.db, { name: str(c.body.name, 'Name', { min: 2, max: 80 }), email: email(c.body.email), phone: phone(c.body.phone), password_hash: await hashPassword(password(c.body.password)), role: 'operator_staff', operator_id: c.op.id }); await X.audit(c.db, c, 'staff.created', 'user', u.id, null, { name: u.name, email: u.email }, c.op.id); return pubUser(u); });
on('POST /op/staff/:id/status', 'owner', async c => { const u = await mine(c, 'users', c.p.id); if (u.role !== 'operator_staff') fail(400, 'You can only suspend staff accounts.'); return setUser(c, u); });
async function setUser(c, u) { const status = oneOf(c.body.status, 'Status', ['active', 'suspended']); await c.db.update('users', { id: u.id }, { status }); if (status === 'suspended') await c.db.remove('sessions', { user_id: u.id }); await X.audit(c.db, c, 'user.' + status, 'user', u.id, { status: u.status }, { status, email: u.email }, u.operator_id); return { ok: true }; }

// ---------- platform ----------
on('GET /admin/overview', 'platform', async c => { const today = mvDate(nowIso()), [ops, boats, tr, rv, rf, ds, legs] = await Promise.all([c.db.find('operators', { status: 'pending' }), c.db.find('boats', { status: 'pending' }), c.db.find('payments', { status: 'submitted' }), c.db.find('payments', { status: 'review' }), c.db.find('refunds', { status: 'pending' }), c.db.find('disputes', { status: 'open' }), legRows(c, { ...SOLD, service_date: { gte: today.slice(0, 8) + '01' } }, 5000)]); return { pending_operators: ops.length, pending_boats: boats.length, transfers: tr.length, reviews: rv.length, refunds: rf.length, disputes: ds.length, month: { bookings: new Set(legs.filter(l => l.status === 'confirmed').map(l => l.booking_id)).size, passengers: legs.filter(l => l.status === 'confirmed').reduce((n, l) => n + l.seats.length, 0), sales: legs.reduce((n, l) => n + l.fare, 0), commission: legs.reduce((n, l) => n + l.commission, 0) } }; });
on('GET /admin/operators', 'platform', async c => { const [ops, boats, users] = await Promise.all([c.db.find('operators', {}, { order: [['created_at', 'desc']] }), c.db.find('boats'), c.db.find('users')]); return ops.map(o => ({ ...o, commission_pct: o.commission_pct == null ? null : Number(o.commission_pct), boats: boats.filter(b => b.operator_id === o.id).length, owner: pubUser(users.find(u => u.operator_id === o.id && u.role === 'operator_owner')) })); });
on('POST /admin/operators/:id', 'admin', async c => {
  const o = await c.db.one('operators', { id: c.p.id }) || fail(404, 'Operator not found.'), p = {};
  if (c.body.status) { p.status = oneOf(c.body.status, 'Status', ['approved', 'suspended', 'rejected']); p.review_note = str(c.body.note, 'Reason', { opt: true, max: 300 }); if (p.status !== 'approved' && !p.review_note) fail(400, 'Give the operator a reason.', 'invalid'); }
  if ('commission_pct' in c.body) p.commission_pct = c.body.commission_pct === '' || c.body.commission_pct == null ? null : Math.min(100, Math.max(0, Number(c.body.commission_pct) || 0));
  await c.db.update('operators', { id: o.id }, p); if (p.status) await X.notify(c.db, c, o.email, 'operator_status', { name: o.name, business: o.name, status: p.status, reason: p.review_note });
  await X.audit(c.db, c, 'operator.' + (p.status || 'updated'), 'operator', o.id, { status: o.status, commission_pct: o.commission_pct }, p, o.id); return { ok: true };
});
on('GET /admin/boats', 'platform', async c => { const ops = await c.db.find('operators'); return (await c.db.find('boats', {}, { order: [['created_at', 'desc']] })).map(b => ({ ...b, operator: ops.find(o => o.id === b.operator_id).name })); });
on('POST /admin/boats/:id', 'admin', async c => { const b = await c.db.one('boats', { id: c.p.id }) || fail(404, 'Boat not found.'), status = oneOf(c.body.status, 'Status', ['active', 'suspended']); await c.db.update('boats', { id: b.id }, { status }); await X.audit(c.db, c, 'boat.' + status, 'boat', b.id, { status: b.status }, { status, name: b.name }, b.operator_id); return { ok: true }; });
on('GET /admin/trips', 'platform', async c => { const from = c.query.from ? dateStr(c.query.from) : mvDate(nowIso()), ops = await c.db.find('operators'); return (await tripList(c, { service_date: { gte: from, lte: addDays(from, 2) } })).map(t => ({ ...t, operator: ops.find(o => o.id === t.operator_id).name })); });
on('POST /admin/trips/:id/listing', 'admin', async c => { const t = await c.db.one('trips', { id: c.p.id }) || fail(404, 'Trip not found.'), off = !!c.body.suspend; if (!await c.db.update('trips', { id: t.id, status: off ? ['published', 'delayed'] : 'suspended' }, { status: off ? 'suspended' : t.delay_min ? 'delayed' : 'published' })) fail(409, 'This trip cannot be changed now.'); await X.audit(c.db, c, off ? 'trip.suspended' : 'trip.restored', 'trip', t.id, { status: t.status }, {}, t.operator_id); return { ok: true }; });
on('GET /admin/locations', 'platform', c => c.db.find('locations', {}, { order: [['atoll', 'asc'], ['name', 'asc']] }));
on('POST /admin/locations', 'admin', async c => { const b = c.body, f = { name: str(b.name, 'Name', { max: 80 }), name_dv: str(b.name_dv, 'Dhivehi name', { opt: true, max: 80 }) || null, atoll: str(b.atoll, 'Atoll', { max: 60 }), kind: oneOf(b.kind, 'Type', ['island', 'resort', 'city', 'airport', 'terminal']), status: b.status === 'hidden' ? 'hidden' : 'active' }; if (b.id) { const o = await c.db.one('locations', { id: b.id }) || fail(404, 'Not found.'); await c.db.update('locations', { id: o.id }, f); await X.audit(c.db, c, 'location.updated', 'location', o.id, o, f); } else { const r = await c.db.insert('locations', { id: uid('loc'), ...f }); await X.audit(c.db, c, 'location.created', 'location', r.id, null, f); } return { ok: true }; });
on('GET /admin/bookings', 'platform', async c => { const q = String(c.query.q || '').trim(), where = q ? (q.includes('@') ? { email: q.toLowerCase() } : /^\+?\d{7,}$/.test(q) ? { phone: q } : { ref: q.toUpperCase() }) : { status: ['confirmed', 'pending_verification', 'cancelled'] }; const bs = await c.db.find('bookings', where, { order: [['created_at', 'desc']], limit: 60 }), out = []; for (const b of bs) out.push(await X.bookingView(c.db, b)); return out; });
on('POST /admin/bookings/:id/cancel', 'admin', async c => { const b = await c.db.one('bookings', { id: c.p.id }) || fail(404, 'Booking not found.'); return X.cancelBooking(c.db, c, b, { pct: c.body.pct === '' || c.body.pct == null ? undefined : int(c.body.pct, 'Refund percent', 0, 100) }); });
on('GET /admin/payments', 'platform', async c => { const where = c.query.status ? { status: c.query.status.split(',') } : {}, ps = await c.db.find('payments', where, { order: [['created_at', 'desc']], limit: 150 }), bs = await c.db.find('bookings', { id: ps.map(p => p.booking_id) }); return ps.map(p => { const b = bs.find(x => x.id === p.booking_id); return { ...p, ref: b.ref, booking_status: b.status, payment_status: b.payment_status, contact: b.contact_name, phone: b.phone, verify_deadline: b.verify_deadline }; }); });
on('GET /admin/receipt/:id', 'platform', async c => { const f = await c.db.one('files', { id: c.p.id, kind: 'receipt' }) || fail(404, 'Not found.'); await X.audit(c.db, c, 'receipt.viewed', 'booking', f.booking_id, null, {}); return { file: { name: f.name, mime: f.mime, base64: f.data, inline: true } }; });
on('POST /admin/payments/:id/decide', 'platform', c => X.decideTransfer(c.db, c, c.p.id, !!c.body.approve, c.body.reason));
on('POST /admin/payments/:id/review', 'admin', c => X.resolveReview(c.db, c, c.p.id, c.body.action, str(c.body.note, 'Note', { opt: true, max: 300 })));
on('GET /admin/refunds', 'platform', async c => { const rs = await c.db.find('refunds', {}, { order: [['created_at', 'desc']], limit: 200 }), bs = await c.db.find('bookings', { id: rs.map(r => r.booking_id) }); return rs.map(r => { const b = bs.find(x => x.id === r.booking_id); return { ...r, ref: b.ref, contact: b.contact_name, phone: b.phone }; }); });
on('POST /admin/refunds/:id', 'admin', c => X.closeRefund(c.db, c, c.p.id, !!c.body.paid, c.body.reference));
on('GET /admin/disputes', 'platform', async c => { const ds = await c.db.find('disputes', {}, { order: [['created_at', 'desc']], limit: 200 }), bs = await c.db.find('bookings', { id: ds.map(r => r.booking_id) }); return ds.map(d => { const b = bs.find(x => x.id === d.booking_id); return { ...d, ref: b.ref, contact: b.contact_name, phone: b.phone }; }); });
on('POST /admin/disputes/:id', 'platform', async c => { const resolution = str(c.body.resolution, 'Reply', { min: 3, max: 1000 }); if (!await c.db.update('disputes', { id: c.p.id, status: 'open' }, { status: 'resolved', resolution, closed_at: nowIso() })) fail(409, 'This is already resolved.'); await X.audit(c.db, c, 'dispute.resolved', 'dispute', c.p.id, null, { resolution }); return { ok: true }; });
on('GET /admin/settlements', 'platform', async c => { const [ops, ss, rows] = await Promise.all([c.db.find('operators'), c.db.find('settlements', {}, { order: [['created_at', 'desc']] }), legRows(c, { ...SOLD, settlement_id: null, service_date: { lt: mvDate(nowIso()) } }, 5000)]); return { due: ops.map(o => ({ operator_id: o.id, name: o.name, legs: rows.filter(r => r.operator_id === o.id && r.fare).length, net: rows.filter(r => r.operator_id === o.id).reduce((n, r) => n + r.net, 0) })).filter(x => x.legs), settlements: ss.map(s => ({ ...s, operator: ops.find(o => o.id === s.operator_id).name })) }; });
on('POST /admin/settlements', 'admin', c => c.db.tx(async t => { const op = await t.lock('operators', String(c.body.operator_id)) || fail(404, 'Operator not found.'), upto_date = addDays(mvDate(nowIso()), -1), rows = (await legRows({ ...c, db: t }, { operator_id: op.id, ...SOLD, settlement_id: null, service_date: { lte: upto_date } }, 5000)).filter(r => r.fare); if (!rows.length) fail(409, 'There are no completed trips to settle.'); const s = k => rows.reduce((n, r) => n + r[k], 0), x = await t.insert('settlements', { id: uid('stl'), operator_id: op.id, upto_date, legs: rows.length, gross: s('fare'), refunds: s('refunded'), commission: s('commission'), net: s('net'), status: 'pending', created_at: nowIso() }); await t.update('booking_legs', { id: rows.map(r => r.leg_id) }, { settlement_id: x.id }); await X.audit(t, c, 'settlement.created', 'settlement', x.id, null, { net: x.net, legs: x.legs }, op.id); return x; }));
on('POST /admin/settlements/:id/paid', 'admin', async c => { const reference = str(c.body.reference, 'Transfer reference', { min: 3, max: 60 }); if (!await c.db.update('settlements', { id: c.p.id, status: 'pending' }, { status: 'paid', reference, paid_at: nowIso() })) fail(409, 'This settlement is already paid.'); await X.audit(c.db, c, 'settlement.paid', 'settlement', c.p.id, null, { reference }); return { ok: true }; });
on('GET /admin/users', 'admin', async c => { const ops = await c.db.find('operators'); return (await c.db.find('users', {}, { order: [['created_at', 'desc']], limit: 300 })).map(u => ({ ...pubUser(u), operator: ops.find(o => o.id === u.operator_id)?.name })); });
on('POST /admin/users', 'admin', async c => { const u = await makeUser(c.db, { name: str(c.body.name, 'Name', { min: 2, max: 80 }), email: email(c.body.email), phone: phone(c.body.phone), password_hash: await hashPassword(password(c.body.password)), role: oneOf(c.body.role, 'Role', ['platform_staff', 'super_admin']), operator_id: null }); await X.audit(c.db, c, 'user.created', 'user', u.id, null, { email: u.email, role: u.role }); return pubUser(u); });
on('POST /admin/users/:id/status', 'admin', async c => { const u = await c.db.one('users', { id: c.p.id }) || fail(404, 'User not found.'); if (u.id === c.user.id) fail(400, 'You cannot suspend your own account.'); return setUser(c, u); });
on('GET /admin/settings', 'platform', c => c.S);
on('POST /admin/settings/:key', 'admin', async c => {
  const key = oneOf(c.p.key, 'Setting', Object.keys(DEFAULTS)), v = c.body.value || {}, out = {};
  for (const [k, d] of Object.entries(DEFAULTS[key])) { if (!(k in v)) { out[k] = c.S[key][k]; continue; } if (key === 'templates') out[k] = { subject: str(v[k].subject, 'Subject', { max: 200 }), body: str(v[k].body, 'Message', { max: 4000 }) }; else if (typeof d === 'boolean') out[k] = !!v[k]; else if (typeof d === 'number') { const n = Number(v[k]); if (!Number.isFinite(n) || n < 0 || n > 1000000) fail(400, `${k.replace(/_/g, ' ')} is not a valid number.`, 'invalid'); out[k] = /percent|pct/.test(k) ? Math.min(100, n) : Math.round(n); } else out[k] = str(v[k], k.replace(/_/g, ' '), { opt: true, max: ['terms_page', 'privacy_page', 'help', 'advertise', 'about'].includes(k) ? 8000 : 1000 }); }
  if (key === 'booking' && (out.hold_minutes < 1 || out.max_pax < 1 || out.max_pax > 20 || out.verify_hours < 1 || out.horizon_days < 1 || out.horizon_days > 180)) fail(400, 'Check the booking limits.'); if (key === 'site' && !out.name) fail(400, 'The website needs a name.');
  await c.db.tx(async t => { await saveSetting(t, key, out); await X.audit(t, c, 'settings.' + key, 'settings', key, c.S[key], out); }); return { ok: true };
});
on('GET /admin/notifications', 'platform', c => c.db.find('notifications', {}, { order: [['created_at', 'desc']], limit: 100 }));
on('GET /admin/audit', 'admin', c => c.db.find('audit_log', c.query.entity ? { entity: c.query.entity } : {}, { order: [['at', 'desc']], limit: 200 }));
on('GET /admin/reports/:kind', 'platform', async c => {
  const from = dateStr(c.query.from), to = dateStr(c.query.to), rows = (await legRows(c, { ...SOLD, service_date: { gte: from, lte: to } }, 10000)), m = x => x / 100; let out;
  if (c.p.kind === 'bookings') out = [['Travel date', 'Booking', 'Operator', 'Boat', 'From', 'To', 'Seats', 'Contact', 'Phone', 'Trip status', 'Payment status'], ...rows.map(r => [r.date, r.ref, r.operator, r.boat, r.from, r.to, r.seats.join(' '), r.contact, r.phone, r.status, r.payment_status])];
  else if (c.p.kind === 'sales') { const d = {}; for (const r of rows) { const k = d[r.date] ||= { n: 0, f: 0, r: 0, c: 0 }; k.n += r.status === 'confirmed' ? r.seats.length : 0; k.f += r.fare; k.r += r.refunded; k.c += r.commission; } out = [['Travel date', 'Passengers', 'Fares MVR', 'Refunded MVR', 'Commission MVR'], ...Object.entries(d).sort().map(([k, v]) => [k, v.n, m(v.f), m(v.r), m(v.c)])]; }
  else if (c.p.kind === 'operators') { const d = {}; for (const r of rows) { const k = d[r.operator] ||= { n: 0, f: 0, r: 0, c: 0, t: 0 }; k.n += r.status === 'confirmed' ? r.seats.length : 0; k.f += r.fare; k.r += r.refunded; k.c += r.commission; k.t += r.net; } out = [['Operator', 'Passengers', 'Fares MVR', 'Refunded MVR', 'Commission MVR', 'Owed to operator MVR'], ...Object.entries(d).sort().map(([k, v]) => [k, v.n, m(v.f), m(v.r), m(v.c), m(v.t)])]; }
  else fail(404, 'Unknown report.');
  return { file: { name: `${c.p.kind}-${from}-to-${to}.csv`, mime: 'text/csv', text: csv(out) } };
});

register(on, { upload, limit, mine });

export async function handle(db, env, req) {
  try {
    const c = { db, env, query: req.query || {}, body: req.body && typeof req.body === 'object' ? req.body : {}, token: req.token, session: req.session, ip: req.ip ? (await sha256(req.ip + (env.salt || ''))).slice(0, 24) : null };
    const hit = R.find(r => r.m === req.method && r.re.test(req.path)); if (!hit) fail(404, 'Not found.', 'not_found');
    c.p = Object.fromEntries(Object.entries(hit.re.exec(req.path).groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]));
    if (c.session) { const s = await db.one('sessions', { token_hash: await sha256(c.session) }); if (s && s.expires_at > nowIso()) { const u = await db.one('users', { id: s.user_id }); if (u?.status === 'active') c.user = u; } }
    c.S = await loadSettings(db); await gate[hit.who](c);
    const body = await hit.fn(c);
    if (req.method === 'POST') await X.flushMail(db, env, 4).catch(e => console.error('mail', e.message));
    return { status: 200, body, setSession: c.setSession };
  } catch (e) {
    if (e instanceof AppError) return { status: e.status, body: { error: e.message, code: e.code, ...e.extra } };
    console.error(e); return { status: 500, body: { error: 'Something went wrong on our side. Try again.', code: 'server' } };
  }
}
