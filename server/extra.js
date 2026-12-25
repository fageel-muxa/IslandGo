// Boat directory, charters, operator deposit accounts and slip checking.
// register() is called by core.js with its route helper, so these routes share its guards.
import { fail, nowIso, addMin, mvDate, uid, randCode, randToken, sha256, str, email, phone, int, oneOf, dateStr, timeStr } from './lib.js';
import * as X from './services.js';
import { checkSlip } from './slip.js';

export const BANKS = ['BML', 'MIB'];
const clockAdd = (hhmm, m) => { const [h, mm] = hhmm.split(':').map(Number), t = (((h * 60 + mm + m) % 1440) + 1440) % 1440; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
// The deposit account customers pay into. Falls back to the platform account if the operator has not set one.
export const accountOf = (o, S) => o?.bank_account && o?.account_name ? { operator: o.name, bank_name: o.bank_name, account_name: o.account_name, account_number: o.bank_account, platform: false } : { operator: S.site.name, bank_name: S.payments.bank_name, account_name: S.payments.account_name, account_number: S.payments.account_number, platform: true };
// Reads bank details from a form. Bank is BML, MIB or the name of another bank.
export function bankFields(b, required) {
  const bank = String(b.bank || '').trim(), other = str(b.bank_other, 'Bank name', { opt: true, max: 60 });
  if (!bank && !required) return {};
  const bank_name = bank === 'Other' ? other || fail(400, 'Write the name of the bank.', 'invalid') : oneOf(bank, 'Bank', BANKS);
  const account_name = str(b.account_name, 'Account name', { min: 2, max: 100 }), bank_account = str(b.account_number, 'Account number', { min: 5, max: 30 }).replace(/\s+/g, '');
  if (!/^[0-9A-Za-z-]+$/.test(bank_account)) fail(400, 'The account number can only have numbers and letters.', 'invalid');
  return { bank_name, account_name, bank_account };
}
export const agentsOf = list => (Array.isArray(list) ? list : []).filter(a => a && (a.name || a.phone)).slice(0, 6).map((a, i) => ({ name: str(a.name, `Agent ${i + 1} name`, { max: 60 }), phone: phone(a.phone) }));

// What each operator on a booking should receive, so the transfer page can show where to pay.
export async function payAccounts(db, S, b) {
  const legs = await db.find('booking_legs', { booking_id: b.id }), ops = await db.find('operators', { id: [...new Set(legs.map(l => l.operator_id))] });
  if (ops.length === 1) return [{ ...accountOf(ops[0], S), amount: b.total }];
  const fee = Math.floor(b.fee_total / legs.length);
  return ops.map((o, i) => ({ ...accountOf(o, S), amount: legs.filter(l => l.operator_id === o.id).reduce((n, l) => n + l.fare_total + fee, 0) + (i === 0 ? b.fee_total - fee * legs.length : 0) }));
}

// ---------- public boat directory ----------
export async function directory(db, only) {
  const ops = await db.find('operators', { status: 'approved' }), today = mvDate(nowIso());
  let boats = (await db.find('boats', { status: 'active', ...(only ? { id: only } : {}) }, { order: [['name', 'asc']] })).filter(b => ops.some(o => o.id === b.operator_id));
  if (!boats.length) return [];
  const scheds = (await db.find('schedules', { boat_id: boats.map(b => b.id), status: 'active' })).filter(s => !s.end_date || s.end_date >= today);
  const [stops, locs] = await Promise.all([scheds.length ? db.find('route_stops', { route_id: [...new Set(scheds.map(s => s.route_id))] }, { order: [['pos', 'asc']] }) : [], db.find('locations')]);
  const L = Object.fromEntries(locs.map(l => [l.id, l]));
  return boats.map(b => {
    const o = ops.find(x => x.id === b.operator_id);
    const schedules = scheds.filter(s => s.boat_id === b.id).map(s => ({ id: s.id, days: s.days, depart_time: s.depart_time, start_date: s.start_date, end_date: s.end_date,
      stops: stops.filter(x => x.route_id === s.route_id).map(x => ({ id: x.location_id, name: L[x.location_id]?.name, atoll: L[x.location_id]?.atoll, kind: L[x.location_id]?.kind, departs: clockAdd(s.depart_time, x.depart_min), arrives: clockAdd(s.depart_time, x.arrive_min), boarding_point: x.boarding_point })) })).sort((a, z) => a.depart_time < z.depart_time ? -1 : 1);
    const places = [...new Set(schedules.flatMap(s => s.stops.map(x => x.id)))];
    return { id: b.id, name: b.name, kind: b.kind, phone: b.phone, seats: X.seatsOf(b.layout).length, photo_id: b.photo_id, about: b.about || '', agents: b.agents || [],
      operator: { id: o.id, name: o.name, phone: o.phone, demo: o.demo }, schedules, places, atolls: [...new Set(places.map(p => L[p]?.atoll).filter(Boolean))] };
  });
}

// ---------- charters ----------
const CH = ['requested', 'quoted', 'paid', 'confirmed', 'declined', 'cancelled'];
async function charterView(db, S, ch) {
  const [boat, op, from, to] = await Promise.all([db.one('boats', { id: ch.boat_id }), db.one('operators', { id: ch.operator_id }), db.one('locations', { id: ch.from_id }), db.one('locations', { id: ch.to_id })]);
  return { id: ch.id, ref: ch.ref, status: ch.status, boat: boat.name, boat_id: boat.id, boat_phone: boat.phone, operator: op.name, operator_phone: op.phone, from: from.name, to: to.name, travel_date: ch.travel_date, travel_time: ch.travel_time, pax: ch.pax, note: ch.note,
    name: ch.name, phone: ch.phone, email: ch.email, price: ch.price, quote_note: ch.quote_note, transfer_ref: ch.transfer_ref, receipt_id: ch.receipt_id, slip_check: ch.slip_check, created_at: ch.created_at, paid_at: ch.paid_at,
    account: ch.status === 'quoted' || ch.status === 'paid' ? accountOf(op, S) : null };
}
async function charterAccess(c) {
  const ch = await c.db.one('charters', { ref: String(c.p.ref || '').toUpperCase() }), no = () => fail(404, 'We could not find that charter request.', 'not_found');
  if (!ch) no();
  if (c.user && (c.user.id === ch.user_id || ['super_admin', 'platform_staff'].includes(c.user.role) || c.user.operator_id === ch.operator_id)) return ch;
  if (c.token && ch.token_hash === await sha256(String(c.token))) return ch;
  no();
}
const expectFor = (acc, amount) => ({ account_name: acc.account_name, account_number: acc.account_number, amount, date: mvDate(nowIso()) });

export function register(on, { upload, limit, mine }) {
  on('GET /boats', 'any', c => directory(c.db));
  on('GET /boats/:id', 'any', async c => (await directory(c.db, c.p.id))[0] || fail(404, 'That boat is not listed.', 'not_found'));

  // Charters: request, then the operator quotes, then the customer pays the operator and uploads the slip.
  on('POST /charters', 'any', async c => {
    await limit(c, 'charter:' + c.ip, 8, 60); const b = c.body;
    const boat = await c.db.one('boats', { id: String(b.boat_id || ''), status: 'active' }) || fail(404, 'That boat is not taking charters.', 'not_found');
    const op = await c.db.one('operators', { id: boat.operator_id, status: 'approved' }) || fail(404, 'That boat is not taking charters.', 'not_found');
    const [from, to] = await Promise.all([c.db.one('locations', { id: String(b.from || ''), status: 'active' }), c.db.one('locations', { id: String(b.to || ''), status: 'active' })]);
    if (!from || !to) fail(400, 'Choose where the charter starts and ends.', 'invalid'); if (from.id === to.id) fail(400, 'Choose two different places.', 'invalid');
    const travel_date = dateStr(b.date, 'Travel date'); if (travel_date < mvDate(nowIso())) fail(400, 'Choose a date from today onwards.', 'invalid');
    const token = randToken(), f = { name: str(b.name, 'Your name', { min: 2, max: 80 }), phone: phone(b.phone), email: email(b.email), travel_time: b.time ? timeStr(b.time, 'Time') : null, pax: int(b.pax, 'Passengers', 1, X.seatsOf(boat.layout).length || 300), note: str(b.note, 'Note', { opt: true, max: 500 }) || null };
    const ch = await c.db.tx(async t => {
      const row = await t.insert('charters', { id: uid('chr'), ref: 'C' + randCode(5), operator_id: op.id, boat_id: boat.id, user_id: c.user?.role === 'customer' ? c.user.id : null, from_id: from.id, to_id: to.id, travel_date, ...f, status: 'requested', price: null, quote_note: null, quoted_at: null, receipt_id: null, transfer_ref: null, slip_check: null, paid_at: null, token_hash: await sha256(token), created_at: nowIso() });
      await X.notify(t, c, op.email, 'charter_request', { ref: row.ref, boat: boat.name, route: `${from.name} to ${to.name}`, date: travel_date, pax: f.pax, name: f.name, phone: f.phone, link: c.env.baseUrl + '/#/op/charters' });
      await X.audit(t, c, 'charter.requested', 'charter', row.id, null, { ref: row.ref, boat: boat.name }, op.id); return row;
    });
    return { ref: ch.ref, token };
  });
  on('GET /charters/:ref', 'any', async c => charterView(c.db, c.S, await charterAccess(c)));
  on('POST /charters/:ref/cancel', 'any', async c => { const ch = await charterAccess(c); if (!['requested', 'quoted'].includes(ch.status)) fail(409, 'This charter can no longer be cancelled here. Call the operator.', 'state'); await c.db.update('charters', { id: ch.id }, { status: 'cancelled' }); return { ok: true }; });
  on('POST /charters/:ref/slip', 'any', async c => {
    const ch = await charterAccess(c); if (ch.status !== 'quoted') fail(409, 'This charter is not waiting for payment.', 'state');
    const file = upload(c.body.receipt, ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], 'The slip'), transfer_ref = str(c.body.reference, 'Transfer reference', { opt: true, max: 60 }) || null;
    const f = await c.db.insert('files', { id: uid('fil'), kind: 'receipt', ...file, operator_id: ch.operator_id, booking_id: null, uploaded_by: ch.email, created_at: nowIso() });
    await c.db.update('charters', { id: ch.id }, { status: 'paid', receipt_id: f.id, transfer_ref, paid_at: nowIso(), slip_check: null });
    return { ok: true };
  });
  on('POST /charters/:ref/slipcheck', 'any', async c => {
    const ch = await charterAccess(c); if (ch.status !== 'paid' || !ch.receipt_id || ch.slip_check) return { status: ch.status, check: ch.slip_check };
    const [op, file] = await Promise.all([c.db.one('operators', { id: ch.operator_id }), c.db.one('files', { id: ch.receipt_id })]);
    const check = await checkSlip(c.env, { mime: file.mime, data: file.data, name: file.name }, expectFor(accountOf(op, c.S), ch.price));
    const status = check.ok ? 'confirmed' : 'paid'; await c.db.update('charters', { id: ch.id }, { slip_check: check, status });
    await X.audit(c.db, { actor: 'Automatic slip check' }, check.ok ? 'charter.slip_matched' : 'charter.slip_unmatched', 'charter', ch.id, null, { ref: ch.ref, checks: check.checks || null }, ch.operator_id);
    return { status, check };
  });
  // Operator side of charters. Staff can answer requests too.
  on('GET /op/charters', 'crew', async c => Promise.all((await c.db.find('charters', { operator_id: c.op.id }, { order: [['created_at', 'desc']], limit: 200 })).map(ch => charterView(c.db, c.S, ch))));
  on('POST /op/charters/:id/quote', 'crew', async c => { const ch = await mine(c, 'charters', c.p.id); if (!['requested', 'quoted'].includes(ch.status)) fail(409, 'This charter has already been paid or closed.', 'state'); const price = int(Math.round(Number(c.body.price) * 100), 'Price', 100, 100000000), quote_note = str(c.body.note, 'Note', { opt: true, max: 300 }) || null; await c.db.update('charters', { id: ch.id }, { status: 'quoted', price, quote_note, quoted_at: nowIso() }); await X.notify(c.db, c, ch.email, 'charter_quote', { ref: ch.ref, name: ch.name, price: 'MVR ' + (price / 100).toFixed(2), note: quote_note || '', link: c.env.baseUrl + '/#/charter/' + ch.ref }); await X.audit(c.db, c, 'charter.quoted', 'charter', ch.id, null, { price }, c.op.id); return { ok: true }; });
  on('POST /op/charters/:id/decline', 'crew', async c => { const ch = await mine(c, 'charters', c.p.id); if (!['requested', 'quoted'].includes(ch.status)) fail(409, 'This charter has already been paid or closed.', 'state'); await c.db.update('charters', { id: ch.id }, { status: 'declined', quote_note: str(c.body.note, 'Reason', { min: 3, max: 300 }) }); await X.audit(c.db, c, 'charter.declined', 'charter', ch.id, null, {}, c.op.id); return { ok: true }; });
  on('POST /op/charters/:id/confirm', 'crew', async c => { const ch = await mine(c, 'charters', c.p.id); if (ch.status !== 'paid') fail(409, 'Only paid charters can be confirmed.', 'state'); await c.db.update('charters', { id: ch.id }, { status: 'confirmed' }); await X.audit(c.db, c, 'charter.confirmed', 'charter', ch.id, null, {}, c.op.id); return { ok: true }; });

  // Slip check for ticket bookings. Runs after the slip is uploaded, so the page can show progress.
  on('POST /bookings/:ref/slipcheck', 'any', async c => {
    const b = await X.access(c.db, c, c.p.ref, c.token), p = (await c.db.find('payments', { booking_id: b.id, method: 'bank_transfer', status: 'submitted' }, { order: [['created_at', 'desc']] }))[0];
    if (!p || !p.receipt_id) return { status: b.status, check: null };
    if (p.slip_check) return { status: b.status, check: p.slip_check };
    const accts = await payAccounts(c.db, c.S, b), file = await c.db.one('files', { id: p.receipt_id });
    const check = accts.length === 1 ? await checkSlip(c.env, { mime: file.mime, data: file.data, name: file.name }, expectFor(accts[0], p.amount)) : { ok: false, skipped: true, reason: 'Bookings with two operators are checked by a person.' };
    await c.db.update('payments', { id: p.id }, { slip_check: check });
    if (check.ok) { const r = await X.decideTransfer(c.db, { ...c, user: { id: null, name: 'Automatic slip check', email: 'system' } }, p.id, true); return { status: r.status === 'verified' ? 'confirmed' : b.status, check }; }
    return { status: b.status, check };
  });

  // Operators confirm transfers that came into their own account.
  const opPayment = async c => { const p = await c.db.one('payments', { id: c.p.id }) || fail(404, 'Not found.', 'not_found'); if (!(await c.db.find('booking_legs', { booking_id: p.booking_id, operator_id: c.op.id }, { limit: 1 })).length) fail(404, 'Not found.', 'not_found'); return p; };
  on('GET /op/payments', 'owner', async c => {
    const legs = await c.db.find('booking_legs', { operator_id: c.op.id, status: ['held', 'confirmed', 'expired', 'cancelled'] }), ids = [...new Set(legs.map(l => l.booking_id))]; if (!ids.length) return [];
    const ps = await c.db.find('payments', { booking_id: ids, method: 'bank_transfer', status: ['submitted', 'review', 'verified', 'failed'] }, { order: [['created_at', 'desc']], limit: 100 }), bs = await c.db.find('bookings', { id: ps.map(p => p.booking_id) });
    return ps.map(p => { const b = bs.find(x => x.id === p.booking_id); return { id: p.id, ref: b.ref, amount: p.amount, status: p.status, transfer_ref: p.transfer_ref, receipt_id: p.receipt_id, slip_check: p.slip_check, note: p.note, created_at: p.created_at, contact: b.contact_name, phone: b.phone, verify_deadline: b.verify_deadline }; });
  });
  on('POST /op/payments/:id/decide', 'owner', async c => { const p = await opPayment(c); return X.decideTransfer(c.db, c, p.id, !!c.body.approve, c.body.reason); });
  on('GET /op/receipt/:id', 'crew', async c => {
    const f = await c.db.one('files', { id: c.p.id, kind: 'receipt' }) || fail(404, 'Not found.');
    const ok = f.operator_id === c.op.id || (f.booking_id && (await c.db.find('booking_legs', { booking_id: f.booking_id, operator_id: c.op.id }, { limit: 1 })).length);
    if (!ok) fail(404, 'Not found.'); return { file: { name: f.name, mime: f.mime, base64: f.data, inline: true } };
  });

  // The account customers pay into. Only the owner (or the Super Admin acting for them) can change it.
  on('GET /op/account', 'owner', async c => ({ bank_name: c.op.bank_name, account_name: c.op.account_name, account_number: c.op.bank_account }));
  on('POST /op/account', 'owner', async c => { const f = bankFields(c.body, true); await c.db.update('operators', { id: c.op.id }, f); await X.audit(c.db, c, 'operator.account_updated', 'operator', c.op.id, { bank_name: c.op.bank_name, account_name: c.op.account_name, bank_account: c.op.bank_account }, f, c.op.id); return { ok: true }; });
}
export const CHARTER_STATES = CH;
