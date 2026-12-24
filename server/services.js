// Booking rules. Everything that touches seats or money runs inside a database transaction.
import { nowIso, nowMs, addMin, addDays, mvDate, mvTime, mvIso, weekday, niceDate, mvr, uid, randCode, randToken, sha256, fail, int, str, email, phone, personName } from './lib.js';
import { loadSettings, saveSetting } from './settings.js';
import { ticketPdf } from './pdf.js';

export const seatsOf = layout => layout.flat().filter(Boolean);
const LIVE = ['published', 'delayed'];
const ACTIVE_LEG = ['held', 'confirmed'];

export const audit = (t, ctx, action, entity, entity_id, before, after, operator_id) =>
  t.insert('audit_log', { id: uid('log'), at: nowIso(), user_id: ctx.user?.id || null, actor: ctx.user ? `${ctx.user.name} (${ctx.user.email})` : ctx.actor || 'System', operator_id: operator_id || null, action, entity, entity_id: entity_id || null, before: before ?? null, after: after ?? null });

// ---------- notifications ----------
export async function notify(t, ctx, to, template, vars, booking_id) {
  if (!to) return;
  const S = ctx.S || await loadSettings(t), tpl = S.templates[template];
  const fill = s => s.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
  await t.insert('notifications', { id: uid('ntf'), to_email: to, template, subject: fill(tpl.subject).replace(/[\r\n]+/g, ' '), body: fill(tpl.body), booking_id: booking_id || null, status: 'queued', tries: 0, created_at: nowIso() });
}
export async function flushMail(db, env, limit = 8) {
  for (const n of await db.find('notifications', { status: 'queued', tries: { lt: 5 } }, { order: [['created_at', 'asc']], limit })) {
    if (!env.sendMail) { await db.update('notifications', { id: n.id, status: 'queued' }, { status: 'test' }); continue; }
    if (!await db.update('notifications', { id: n.id, status: 'queued', tries: n.tries }, { tries: n.tries + 1 })) continue; // another worker has it
    try {
      let attachments;
      if (['ticket', 'change'].includes(n.template) && n.booking_id) attachments = [{ filename: `ticket-${(await db.one('bookings', { id: n.booking_id })).ref}.pdf`, content: await bookingPdf(db, env, n.booking_id) }];
      await env.sendMail({ to: n.to_email, subject: n.subject, text: n.body, attachments, key: n.id });
      await db.update('notifications', { id: n.id }, { status: 'sent' });
    } catch (e) { await db.update('notifications', { id: n.id }, { status: n.tries >= 4 ? 'failed' : 'queued', error: String(e.message).slice(0, 300) }); }
  }
}

// ---------- trips ----------
export async function makeTrip(t, { route, boat, date, time, schedule_id = null, status = 'published' }) {
  const stops = await t.find('route_stops', { route_id: route.id }, { order: [['pos', 'asc']] });
  const fares = await t.find('fares', { route_id: route.id, enabled: true });
  if (stops.length < 2) fail(400, 'This route needs at least two stops.');
  if (!fares.length) fail(400, 'Set at least one fare on this route before adding trips.');
  const start = mvIso(date, time);
  const trip = await t.insert('trips', { id: uid('trp'), operator_id: route.operator_id, route_id: route.id, boat_id: boat.id, schedule_id, service_date: date, departs_at: start, layout: boat.layout, blocked: boat.blocked, fares: fares.map(f => ({ f: f.from_pos, t: f.to_pos, a: f.amount })), status, delay_min: 0, created_at: nowIso() });
  await t.insertMany('trip_stops', stops.map(s => stopRow(trip.id, start, s)));
  return trip;
}
export const stopRow = (trip_id, start, s) => ({ id: uid('tst'), trip_id, pos: s.pos, location_id: s.location_id, boarding_point: s.boarding_point, arrives_at: addMin(start, s.arrive_min), departs_at: addMin(start, s.depart_min), report_at: addMin(start, s.depart_min - s.report_min) });

export async function generateTrips(db, schedule, horizon) {
  return db.tx(async t => {
    const s = await t.lock('schedules', schedule.id); if (s?.status !== 'active') return 0;
    const op = await t.one('operators', { id: s.operator_id }), boat = await t.one('boats', { id: s.boat_id }), route = await t.one('routes', { id: s.route_id });
    if (op.status !== 'approved' || boat.status !== 'active' || route.status !== 'active') return 0;
    const today = mvDate(nowIso()), last = addDays(today, horizon); let n = 0;
    const have = new Set((await t.find('trips', { schedule_id: s.id })).map(x => x.service_date));
    for (let d = s.start_date > today ? s.start_date : today; d <= last && (!s.end_date || d <= s.end_date); d = addDays(d, 1))
      if (s.days.includes(weekday(d)) && !have.has(d) && mvIso(d, s.depart_time) > nowIso()) { await makeTrip(t, { route, boat, date: d, time: s.depart_time, schedule_id: s.id }); n++; }
    return n;
  });
}

const overlap = (r, f, to) => r.from_seg < to && f < r.to_seg;
const alive = r => r.kind === 'booked' || r.expires_at > nowIso();
export const freeSeats = (trip, res, f, to) => { const used = new Set(res.filter(r => alive(r) && overlap(r, f, to)).map(r => r.seat)); return seatsOf(trip.layout).filter(s => !trip.blocked.includes(s) && !used.has(s)); };

export async function search(db, S, { from, to, date, pax }) {
  const starts = await db.find('trip_stops', { location_id: from, departs_at: { gte: mvIso(date, '00:00'), lt: mvIso(addDays(date, 1), '00:00') } });
  const near = addMin(nowIso(), S.booking.cutoff_minutes);
  const ids = [...new Set(starts.filter(s => s.departs_at > near).map(s => s.trip_id))];
  if (!ids.length) return [];
  const trips = await db.find('trips', { id: ids, status: LIVE });
  const [stops, res, ops, boats, locs] = await Promise.all([db.find('trip_stops', { trip_id: ids }, { order: [['pos', 'asc']] }), db.find('seat_reservations', { trip_id: ids }), db.find('operators', { status: 'approved' }), db.find('boats', { id: [...new Set(trips.map(t => t.boat_id))] }), db.find('locations')]);
  const L = Object.fromEntries(locs.map(l => [l.id, l])), out = [];
  for (const trip of trips) {
    const op = ops.find(o => o.id === trip.operator_id), boat = boats.find(b => b.id === trip.boat_id); if (!op || boat?.status !== 'active') continue;
    const ss = stops.filter(s => s.trip_id === trip.id);
    for (const a of ss.filter(s => s.location_id === from && s.departs_at > near && mvDate(s.departs_at) === date)) {
      const b = ss.find(s => s.pos > a.pos && s.location_id === to); if (!b) continue;
      const fare = trip.fares.find(f => f.f === a.pos && f.t === b.pos); if (!fare) continue;
      const free = freeSeats(trip, res.filter(r => r.trip_id === trip.id), a.pos, b.pos).length;
      out.push({ trip_id: trip.id, from_pos: a.pos, to_pos: b.pos, operator: op.name, demo: op.demo, boat: boat.name, boat_kind: boat.kind, photo_id: boat.photo_id, from: L[from].name, to: L[to].name, boarding_point: a.boarding_point, arrival_point: b.boarding_point, departs_at: a.departs_at, arrives_at: b.arrives_at, report_at: a.report_at, duration_min: Math.round((Date.parse(b.arrives_at) - Date.parse(a.departs_at)) / 60000), via: ss.filter(s => s.pos > a.pos && s.pos < b.pos).map(s => L[s.location_id].name), seats_free: free, enough: free >= pax, fare_each: fare.a, fare_total: fare.a * pax, status: trip.status, delay_min: trip.delay_min, note: trip.note });
    }
  }
  return out.sort((x, y) => x.departs_at < y.departs_at ? -1 : 1);
}

// ---------- holding seats ----------
const purge = (t, trip_id) => t.remove('seat_reservations', { trip_id, kind: 'held', expires_at: { lte: nowIso() } });

export async function createHold(db, ctx, body) {
  const S = ctx.S, pax = int(body.pax, 'Passengers', 1, S.booking.max_pax);
  const legs = Array.isArray(body.legs) ? body.legs : [];
  if (legs.length < 1 || legs.length > 2) fail(400, 'Choose a trip first.');
  if (body.replace?.ref) await releaseHold(db, ctx, body.replace.ref, body.replace.token).catch(() => {});
  if (ctx.ip && (await db.find('bookings', { ip_hash: ctx.ip, status: 'held', hold_expires_at: { gt: nowIso() } })).length >= 20) fail(429, 'Too many open bookings from this connection. Finish or cancel one first.', 'rate');
  const token = randToken();
  try {
    return await db.tx(async t => {
      const trips = {};
      for (const id of [...new Set(legs.map(l => String(l.trip_id)))].sort()) { trips[id] = await t.lock('trips', id) || fail(404, 'That trip is no longer available.', 'trip_gone'); await purge(t, id); }
      const rows = [], expires = addMin(nowIso(), S.booking.hold_minutes);
      for (const [i, l] of legs.entries()) {
        const trip = trips[l.trip_id], op = await t.one('operators', { id: trip.operator_id }), boat = await t.one('boats', { id: trip.boat_id });
        if (!LIVE.includes(trip.status) || op.status !== 'approved' || boat.status !== 'active') fail(409, 'That trip is no longer on sale.', 'trip_gone');
        const stops = await t.find('trip_stops', { trip_id: trip.id }), a = stops.find(s => s.pos === l.from_pos), b = stops.find(s => s.pos === l.to_pos);
        const fare = a && b && a.pos < b.pos && trip.fares.find(f => f.f === a.pos && f.t === b.pos);
        if (!fare) fail(400, 'That boarding and drop-off pair is not sold on this trip.', 'invalid');
        if (a.departs_at <= addMin(nowIso(), S.booking.cutoff_minutes)) fail(409, 'Booking for this trip has closed.', 'closed');
        const seats = Array.isArray(l.seats) ? l.seats.map(String) : [];
        if (seats.length !== pax || new Set(seats).size !== pax) fail(400, `Choose ${pax} seat${pax > 1 ? 's' : ''}.`, 'invalid');
        const free = freeSeats(trip, await t.find('seat_reservations', { trip_id: trip.id }), a.pos, b.pos);
        const taken = seats.filter(s => !free.includes(s));
        if (taken.length) fail(409, `Seat ${taken.join(', ')} was just taken. Choose another.`, 'seat_taken', { leg: i, seats: taken });
        rows.push({ trip, op, a, b, fare, seats });
      }
      if (rows[1] && rows[1].a.departs_at <= rows[0].b.arrives_at) fail(400, 'The return trip must leave after you arrive.', 'invalid');
      const fare_total = rows.reduce((n, r) => n + r.fare.a * pax, 0);
      const fee_total = S.fees.per_passenger * pax * rows.length + Math.round(fare_total * S.fees.percent / 100);
      const b = await t.insert('bookings', { id: uid('bkg'), ref: randCode(6), user_id: ctx.user?.role === 'customer' ? ctx.user.id : null, pax, status: 'held', payment_status: 'unpaid', hold_expires_at: expires, fare_total, fee_total, total: fare_total + fee_total, terms: S.cancel, ip_hash: ctx.ip || null, demo: rows.some(r => r.op.demo) || ctx.env.gateway.name === 'test', created_at: nowIso() });
      await t.insert('booking_access', { token_hash: await sha256(token), booking_id: b.id, created_at: nowIso() });
      for (const [i, r] of rows.entries()) {
        const leg = await t.insert('booking_legs', { id: uid('leg'), booking_id: b.id, trip_id: r.trip.id, operator_id: r.trip.operator_id, direction: i ? 'return' : 'outbound', from_pos: r.a.pos, to_pos: r.b.pos, seats: r.seats, fare_each: r.fare.a, fare_total: r.fare.a * pax, commission_pct: r.op.commission_pct ?? S.fees.commission_pct, refunded_fare: 0, service_date: mvDate(r.a.departs_at), status: 'held' });
        for (const [p, seat] of r.seats.entries()) await t.insert('seat_reservations', { id: uid('sr'), trip_id: r.trip.id, seat, from_seg: r.a.pos, to_seg: r.b.pos, booking_id: b.id, leg_id: leg.id, pax_pos: p, kind: 'held', expires_at: expires });
      }
      return { ref: b.ref, token, expires_at: expires };
    });
  } catch (e) { if (e.code === '23P01') fail(409, 'One of those seats was just taken. Choose another.', 'seat_taken'); throw e; }
}

export async function access(db, ctx, ref, token) {
  const b = await db.one('bookings', { ref: String(ref || '').toUpperCase() });
  const no = () => fail(404, 'We could not find that booking.', 'not_found');
  if (!b) no();
  if (ctx.user && (ctx.user.id === b.user_id || ['super_admin', 'platform_staff'].includes(ctx.user.role))) return b;
  if (token && await db.one('booking_access', { token_hash: await sha256(String(token)), booking_id: b.id })) return b;
  no();
}
export async function expireBooking(t, b, status = 'expired') {
  await t.remove('seat_reservations', { booking_id: b.id });
  await t.update('booking_legs', { booking_id: b.id, status: ACTIVE_LEG }, { status: status === 'expired' ? 'expired' : 'cancelled' });
  await t.update('bookings', { id: b.id }, { status });
}
export async function releaseHold(db, ctx, ref, token) {
  const b0 = await access(db, ctx, ref, token);
  return db.tx(async t => { const b = await t.lock('bookings', b0.id); if (b.status === 'held') await expireBooking(t, b); return { ok: true }; });
}
const stillHeld = b => { if (b.status !== 'held' || b.hold_expires_at <= nowIso()) fail(409, 'The time to finish this booking ran out and the seats were released. Search again to choose new seats.', 'expired'); };

export async function saveDetails(db, ctx, ref, token, body) {
  const b0 = await access(db, ctx, ref, token);
  const contact = { contact_name: str(body.contact?.name, 'Your name', { min: 2, max: 80 }), phone: phone(body.contact?.phone), email: email(body.contact?.email) };
  const names = (Array.isArray(body.passengers) ? body.passengers : []).map(personName);
  if (names.length !== b0.pax) fail(400, `Enter a name for all ${b0.pax} passengers.`, 'invalid');
  return db.tx(async t => {
    const b = await t.lock('bookings', b0.id); stillHeld(b);
    await t.update('bookings', { id: b.id }, contact);
    await t.remove('passengers', { booking_id: b.id });
    for (const [i, name] of names.entries()) await t.insert('passengers', { id: uid('pax'), booking_id: b.id, pos: i, name });
    return { ok: true };
  });
}

// ---------- paying ----------
async function extendHold(t, b, minutes) {
  const until = addMin(nowIso(), minutes); if (until <= b.hold_expires_at) return b.hold_expires_at;
  await t.update('bookings', { id: b.id }, { hold_expires_at: until });
  await t.update('seat_reservations', { booking_id: b.id, kind: 'held' }, { expires_at: until });
  return until;
}
const vars = (ctx, b, extra) => ({ ref: b.ref, name: b.contact_name || 'traveller', total: mvr(b.total), link: ctx.env.baseUrl + '/#/find/' + b.ref, ...extra });

export async function startPayment(db, ctx, ref, token, body) {
  const S = ctx.S, method = body.method, b0 = await access(db, ctx, ref, token);
  if (!body.accept_terms) fail(400, 'Accept the cancellation terms to continue.', 'terms');
  if (!(method === 'online' ? S.payments.online_enabled : method === 'bank_transfer' && S.payments.transfer_enabled)) fail(400, 'That payment method is not available.');
  const pay = await db.tx(async t => {
    const b = await t.lock('bookings', b0.id); stillHeld(b);
    if ((await t.find('passengers', { booking_id: b.id })).length !== b.pax || !b.email) fail(400, 'Add the passenger details first.', 'invalid');
    const before = await t.find('payments', { booking_id: b.id });
    // The checkout clock is only extended once per method, so a seat can't be held forever by retrying.
    if (!before.some(p => p.method === method)) await extendHold(t, b, method === 'online' ? S.booking.pay_minutes : S.booking.transfer_minutes);
    if (method === 'bank_transfer') { const open = before.find(p => p.method === method && p.status === 'created'); if (open) return open; }
    await t.update('bookings', { id: b.id }, { payment_status: 'pending' });
    return t.insert('payments', { id: uid('pay'), booking_id: b.id, method, provider: method === 'online' ? ctx.env.gateway.name : 'bank', amount: b.total, status: 'created', created_at: nowIso() });
  });
  if (method === 'bank_transfer') return { method, bank: S.payments, amount: pay.amount };
  try {
    const made = await ctx.env.gateway.create(db, { id: pay.id, amount: pay.amount, ref: b0.ref, returnUrl: `${ctx.env.baseUrl}/#/paid/${pay.id}` });
    await db.update('payments', { id: pay.id }, { provider_ref: made.provider_ref, checkout_url: made.url });
    return { method, payment_id: pay.id, url: made.url, test: ctx.env.gateway.name === 'test' };
  } catch (e) { await db.update('payments', { id: pay.id }, { status: 'failed', note: String(e.message).slice(0, 200) }); await db.update('bookings', { id: b0.id, status: 'held' }, { payment_status: 'failed' }); console.error('gateway', e.message); fail(502, 'The payment page could not be opened. Try again, or choose bank transfer.', 'gateway'); }
}

// Moves a booking to confirmed. Must run with the booking row locked. Returns false when the seats are gone.
async function finalize(t, ctx, b, p, by) {
  const legs = await t.find('booking_legs', { booking_id: b.id }, { order: [['direction', 'asc']] });
  const n = await t.update('seat_reservations', { booking_id: b.id }, { kind: 'booked', expires_at: null });
  if (n !== legs.length * b.pax) { await t.remove('seat_reservations', { booking_id: b.id }); return false; }
  const pax = await t.find('passengers', { booking_id: b.id }, { order: [['pos', 'asc']] });
  await t.update('booking_legs', { booking_id: b.id }, { status: 'confirmed' });
  await t.update('bookings', { id: b.id }, { status: 'confirmed', payment_status: 'paid', verify_deadline: null });
  await t.update('payments', { id: p.id }, { status: 'verified', verified_at: nowIso(), verified_by: by });
  for (const leg of legs) for (const q of pax) await t.insert('tickets', { id: uid('tkt'), code: `${b.ref}-${randCode(4)}`, token: randCode(22), booking_id: b.id, leg_id: leg.id, trip_id: leg.trip_id, operator_id: leg.operator_id, passenger_id: q.id, seat: leg.seats[q.pos], status: 'valid', created_at: nowIso() });
  const token = randToken(); await t.insert('booking_access', { token_hash: await sha256(token), booking_id: b.id, created_at: nowIso() });
  const view = await legViews(t, legs);
  await notify(t, ctx, b.email, 'ticket', vars(ctx, b, { link: `${ctx.env.baseUrl}/#/b/${b.ref}/${token}`, route: view.map(v => `${v.from} to ${v.to}`).join(' and back, '), trips: view.map(v => `${v.from} to ${v.to}\n${niceDate(v.departs_at)}, be at ${v.boarding_point} by ${mvTime(v.report_at)}, departs ${mvTime(v.departs_at)}\nSeats ${v.seats.join(', ')}, ${v.operator} (${v.operator_phone})`).join('\n\n') }), b.id);
  await audit(t, ctx, 'payment.verified', 'booking', b.id, { status: b.status, payment_status: b.payment_status }, { ref: b.ref, amount: p.amount, method: p.method, by });
  return true;
}
async function toReview(t, ctx, b, p, note) {
  await t.update('payments', { id: p.id }, { status: 'review', note });
  if (b.payment_status !== 'paid') await t.update('bookings', { id: b.id }, { payment_status: 'review' });
  await notify(t, ctx, b.email, 'payment_review', vars(ctx, b), b.id);
  await audit(t, ctx, 'payment.sent_to_review', 'booking', b.id, null, { ref: b.ref, note });
}

// The only way an online payment becomes "paid": ask the provider directly, then act once.
export async function verifyOnline(db, ctx, payment_id) {
  const p0 = await db.one('payments', { id: payment_id }); if (!p0 || p0.method !== 'online') fail(404, 'Payment not found.');
  if (p0.status !== 'created' && p0.status !== 'failed') return p0.status;
  if (!p0.provider_ref) return p0.status;
  const remote = await ctx.env.gateway.fetch(db, p0.provider_ref);
  return db.tx(async t => {
    const b = await t.lock('bookings', p0.booking_id), p = await t.lock('payments', p0.id);
    if (p.status !== 'created' && p.status !== 'failed') return p.status; // a second notification changes nothing
    if (remote.state === 'confirmed') {
      const c = { ...ctx, user: null, actor: `Payment provider (${p.provider})` };
      if (remote.amount !== p.amount || remote.local_id !== p.id) { await toReview(t, c, b, p, 'The provider reported a different amount or reference.'); return 'review'; }
      if (b.status !== 'held') { await toReview(t, c, b, p, b.status === 'confirmed' ? 'Paid twice. The booking was already confirmed.' : 'Paid after the seats were released.'); return 'review'; }
      if (!await finalize(t, c, b, p, p.provider)) { await expireBooking(t, b); await toReview(t, c, b, p, 'Paid after the seats were released.'); return 'review'; }
      return 'verified';
    }
    if (remote.state === 'failed' && p.status !== 'failed') { await t.update('payments', { id: p.id }, { status: 'failed' }); if (b.payment_status === 'pending') await t.update('bookings', { id: b.id }, { payment_status: 'failed' }); }
    return remote.state === 'failed' ? 'failed' : 'created';
  });
}

export async function submitTransfer(db, ctx, ref, token, body, file) {
  const S = ctx.S, b0 = await access(db, ctx, ref, token), reference = str(body.reference, 'Transfer reference', { min: 3, max: 60 });
  return db.tx(async t => {
    const b = await t.lock('bookings', b0.id), p = (await t.find('payments', { booking_id: b.id, method: 'bank_transfer', status: 'created' }))[0];
    if (!p) fail(409, 'There is no transfer waiting for this booking.', 'state');
    const f = await t.insert('files', { id: uid('fil'), kind: 'receipt', ...file, booking_id: b.id, uploaded_by: b.email, created_at: nowIso() });
    await t.update('payments', { id: p.id }, { status: 'submitted', transfer_ref: reference, receipt_id: f.id });
    const legs = await t.find('booking_legs', { booking_id: b.id }), firstStop = (await t.find('trip_stops', { trip_id: legs[0].trip_id, pos: legs[0].from_pos }))[0];
    let deadline = addMin(nowIso(), S.booking.verify_hours * 60); if (firstStop.departs_at < deadline) deadline = firstStop.departs_at;
    const n = b.status === 'held' && b.hold_expires_at > nowIso() ? await t.update('seat_reservations', { booking_id: b.id, kind: 'held' }, { expires_at: deadline }) : 0;
    if (n !== legs.length * b.pax) { await expireBooking(t, b); await toReview(t, ctx, b, { ...p }, 'Transfer details arrived after the seats were released.'); return { late: true }; }
    await t.update('bookings', { id: b.id }, { status: 'pending_verification', payment_status: 'pending', verify_deadline: deadline, hold_expires_at: null });
    await notify(t, ctx, b.email, 'transfer_received', vars(ctx, b, { deadline: `${niceDate(deadline)} ${mvTime(deadline)}` }), b.id);
    return { late: false, deadline };
  });
}
export async function decideTransfer(db, ctx, payment_id, approve, reason) {
  const p0 = await db.one('payments', { id: payment_id }) || fail(404, 'Payment not found.');
  return db.tx(async t => {
    const b = await t.lock('bookings', p0.booking_id), p = await t.lock('payments', p0.id);
    if (p.status !== 'submitted') fail(409, 'This transfer has already been handled.', 'state');
    if (approve) {
      const late = b.status !== 'pending_verification' || b.verify_deadline <= nowIso();
      if (late || !await finalize(t, ctx, b, p, ctx.user.name)) { await expireBooking(t, b); await toReview(t, ctx, b, p, 'Approved after the verification deadline. The seats had been released.'); return { status: 'review' }; }
      return { status: 'verified' };
    }
    reason = str(reason, 'Reason', { min: 3, max: 300 });
    await t.update('payments', { id: p.id }, { status: 'failed', note: reason, verified_by: ctx.user.name });
    await expireBooking(t, b, 'cancelled'); await t.update('bookings', { id: b.id }, { payment_status: 'failed' });
    await notify(t, ctx, b.email, 'transfer_rejected', vars(ctx, b, { reason }), b.id);
    await audit(t, ctx, 'transfer.rejected', 'booking', b.id, null, { ref: b.ref, reason });
    return { status: 'failed' };
  });
}
export async function resolveReview(db, ctx, payment_id, action, note) {
  const p0 = await db.one('payments', { id: payment_id }) || fail(404, 'Payment not found.'); oneOf(action, ['accept', 'refund', 'not_received']);
  return db.tx(async t => {
    const legs = await t.find('booking_legs', { booking_id: p0.booking_id });
    const trips = {}; for (const id of [...new Set(legs.map(l => l.trip_id))].sort()) { trips[id] = await t.lock('trips', id); await purge(t, id); }
    const b = await t.lock('bookings', p0.booking_id), p = await t.lock('payments', p0.id);
    if (p.status !== 'review') fail(409, 'This payment has already been handled.', 'state');
    if (action === 'accept') {
      if (b.status === 'confirmed') fail(409, 'This booking is already confirmed, so the extra payment should be refunded.', 'state');
      const moved = [];
      for (const l of legs) {
        const trip = trips[l.trip_id], from = (await t.find('trip_stops', { trip_id: trip.id, pos: l.from_pos }))[0];
        if (!LIVE.includes(trip.status) || from.departs_at <= nowIso()) fail(409, 'The trip has left or is no longer running. Refund the payment instead.', 'state');
        const free = freeSeats(trip, await t.find('seat_reservations', { trip_id: trip.id }), l.from_pos, l.to_pos), seats = [];
        for (const s of l.seats) if (free.includes(s)) { seats.push(s); free.splice(free.indexOf(s), 1); } else seats.push(null);
        for (const i in seats) if (!seats[i]) { seats[i] = free.shift() || fail(409, 'There are not enough free seats left on this trip. Refund the payment instead.', 'full'); moved.push(`${l.seats[i]} to ${seats[i]}`); }
        await t.update('booking_legs', { id: l.id }, { seats, status: 'held' });
        for (const [i, seat] of seats.entries()) await t.insert('seat_reservations', { id: uid('sr'), trip_id: trip.id, seat, from_seg: l.from_pos, to_seg: l.to_pos, booking_id: b.id, leg_id: l.id, pax_pos: i, kind: 'held', expires_at: addMin(nowIso(), 5) });
      }
      await finalize(t, ctx, b, p, ctx.user.name);
      return { status: 'verified', moved };
    }
    if (action === 'refund') { await addRefund(t, ctx, b, p, p.amount, note || 'Payment could not be matched to a seat.', null); await t.update('payments', { id: p.id }, { status: 'verified', verified_at: nowIso(), verified_by: ctx.user.name, note: 'Received, being refunded' }); return { status: 'refund' }; }
    await t.update('payments', { id: p.id }, { status: 'failed', note: note || 'Payment was not received.', verified_by: ctx.user.name });
    if (b.payment_status === 'review') await t.update('bookings', { id: b.id }, { payment_status: 'failed' });
    await audit(t, ctx, 'review.not_received', 'booking', b.id, null, { ref: b.ref });
    return { status: 'failed' };
  });
}
const oneOf = (v, l) => l.includes(v) || fail(400, 'Choose a valid action.');

// ---------- cancelling and refunds ----------
async function addRefund(t, ctx, b, p, amount, reason, operator_id) {
  if (amount <= 0) return;
  await t.insert('refunds', { id: uid('rfd'), booking_id: b.id, payment_id: p?.id || null, operator_id, amount, reason, status: 'pending', created_at: nowIso() });
  await t.update('bookings', { id: b.id }, { payment_status: 'refund_pending' });
  await audit(t, ctx, 'refund.created', 'booking', b.id, null, { ref: b.ref, amount, reason }, operator_id);
}
async function cancelLeg(t, ctx, b, leg, { fareRefund, feeRefund, reason }) {
  await t.remove('seat_reservations', { leg_id: leg.id });
  await t.update('tickets', { leg_id: leg.id }, { status: 'cancelled' });
  await t.update('booking_legs', { id: leg.id }, { status: 'cancelled', refunded_fare: fareRefund });
  const p = (await t.find('payments', { booking_id: b.id, status: 'verified' }))[0];
  if (!(await t.find('booking_legs', { booking_id: b.id, status: 'confirmed' })).length) await t.update('bookings', { id: b.id }, { status: 'cancelled' });
  await addRefund(t, ctx, b, p, fareRefund + feeRefund, reason, leg.operator_id);
  return fareRefund + feeRefund;
}
export async function cancelQuote(db, b) {
  const T = b.terms, out = [];
  if (b.status === 'confirmed') for (const leg of await db.find('booking_legs', { booking_id: b.id, status: 'confirmed' })) {
    const stop = (await db.find('trip_stops', { trip_id: leg.trip_id, pos: leg.from_pos }))[0], trip = await db.one('trips', { id: leg.trip_id });
    const boarded = (await db.find('tickets', { leg_id: leg.id, status: 'boarded' })).length, h = (Date.parse(stop.departs_at) - nowMs()) / 36e5;
    if (h <= 0 || boarded) continue;
    const pct = trip.delay_min >= T.delay_refund_min ? 100 : h >= T.full_hours ? 100 : h >= T.part_hours ? T.part_pct : 0;
    out.push({ leg_id: leg.id, direction: leg.direction, pct, refund: Math.round(leg.fare_total * pct / 100) });
  }
  return { legs: out, refund: out.reduce((n, l) => n + l.refund, 0) };
}
export async function cancelBooking(db, ctx, b0, { pct } = {}) {
  return db.tx(async t => {
    const b = await t.lock('bookings', b0.id), q = await cancelQuote(t, b);
    if (!q.legs.length) fail(409, 'This booking can no longer be cancelled.', 'state');
    let total = 0;
    for (const l of q.legs) { const leg = await t.one('booking_legs', { id: l.leg_id }); total += await cancelLeg(t, ctx, b, leg, { fareRefund: pct == null ? l.refund : Math.round(leg.fare_total * pct / 100), feeRefund: 0, reason: ctx.user && ctx.user.id !== b.user_id ? 'Cancelled by the platform' : 'Cancelled by the customer' }); }
    await notify(t, ctx, b.email, 'booking_cancelled', vars(ctx, b, { refund: mvr(total) }), b.id);
    await audit(t, ctx, 'booking.cancelled', 'booking', b.id, { status: b.status }, { ref: b.ref, refund: total });
    return { refund: total };
  });
}
export async function closeRefund(db, ctx, id, paid, reference) {
  return db.tx(async t => {
    const r0 = await t.one('refunds', { id }) || fail(404, 'Refund not found.'), b = await t.lock('bookings', r0.booking_id), r = await t.lock('refunds', id);
    if (r.status !== 'pending') fail(409, 'This refund is already closed.', 'state');
    reference = str(reference, paid ? 'Refund transfer reference' : 'Reason', { min: 3 });
    await t.update('refunds', { id }, { status: paid ? 'paid' : 'rejected', reference, closed_at: nowIso(), closed_by: ctx.user.name });
    const all = await t.find('refunds', { booking_id: b.id }), sum = all.filter(x => x.status === 'paid').reduce((n, x) => n + x.amount, 0);
    const got = (await t.find('payments', { booking_id: b.id, status: ['verified', 'refunded'] })).reduce((n, p) => n + p.amount, 0);
    if (!all.some(x => x.status === 'pending')) await t.update('bookings', { id: b.id }, { payment_status: sum >= got && sum ? 'refunded' : b.status === 'confirmed' && got - sum >= b.total ? 'paid' : sum ? 'partially_refunded' : 'paid' });
    if (sum >= got) await t.update('payments', { booking_id: b.id, status: 'verified' }, { status: 'refunded' });
    if (paid) await notify(t, ctx, b.email, 'refund_paid', vars(ctx, b, { refund: mvr(r.amount) }), b.id);
    await audit(t, ctx, paid ? 'refund.paid' : 'refund.rejected', 'booking', b.id, null, { ref: b.ref, amount: r.amount, reference }, r.operator_id);
    return { ok: true };
  });
}
const feeShare = async (t, b) => Math.floor(b.fee_total / (await t.find('booking_legs', { booking_id: b.id })).length);
async function tripMail(t, ctx, trip, leg, b, template, extra) {
  const [v] = await legViews(t, [leg]);
  await notify(t, ctx, b.email, template, vars(ctx, b, { route: `${v.from} to ${v.to}`, date: niceDate(v.departs_at), departs: `${niceDate(v.departs_at)} ${mvTime(v.departs_at)}`, boarding: v.boarding_point, seats: v.seats.join(', '), ...extra }), b.id);
}
export async function cancelTrip(db, ctx, trip_id, reason) {
  reason = str(reason, 'Reason', { min: 3, max: 300 });
  return db.tx(async t => {
    const trip = await t.lock('trips', trip_id); if (trip.status === 'cancelled') fail(409, 'This trip is already cancelled.', 'state');
    await t.update('trips', { id: trip.id }, { status: 'cancelled', note: reason }); let people = 0;
    for (const leg of await t.find('booking_legs', { trip_id, status: ACTIVE_LEG }, { order: [['booking_id', 'asc']] })) {
      const b = await t.lock('bookings', leg.booking_id);
      if (b.status === 'held') { await expireBooking(t, b); continue; }
      people += b.pax; let refund = 0;
      if (b.status === 'pending_verification') { const p = (await t.find('payments', { booking_id: b.id, status: 'submitted' }))[0]; await expireBooking(t, b, 'cancelled'); await toReview(t, ctx, b, p, 'The operator cancelled the trip before this transfer was checked.'); }
      else refund = await cancelLeg(t, ctx, b, leg, { fareRefund: leg.fare_total, feeRefund: await feeShare(t, b), reason: 'Trip cancelled by the operator' });
      await tripMail(t, ctx, trip, leg, b, 'trip_cancelled', { reason, refund: mvr(refund) });
    }
    await t.update('trip_changes', { trip_id, status: 'pending' }, { status: 'discarded' });
    await audit(t, ctx, 'trip.cancelled', 'trip', trip_id, { status: trip.status }, { reason, passengers: people }, trip.operator_id);
    return { passengers: people };
  });
}

// ---------- delays and changes ----------
export async function delayTrip(db, ctx, trip_id, minutes, reason) {
  minutes = int(minutes, 'Delay in minutes', 5, 720); reason = str(reason, 'Reason', { min: 3, max: 300 });
  return db.tx(async t => {
    const trip = await t.lock('trips', trip_id); if (!LIVE.includes(trip.status)) fail(409, 'Only a published trip can be delayed.', 'state');
    const now = nowIso(); let n = 0;
    for (const s of await t.find('trip_stops', { trip_id })) if (s.departs_at > now) await t.update('trip_stops', { id: s.id }, { arrives_at: s.pos === 0 || s.arrives_at > now ? addMin(s.arrives_at, minutes) : s.arrives_at, departs_at: addMin(s.departs_at, minutes), report_at: addMin(s.report_at, minutes) });
    await t.update('trips', { id: trip_id }, { status: 'delayed', delay_min: trip.delay_min + minutes, note: reason, departs_at: trip.departs_at > now ? addMin(trip.departs_at, minutes) : trip.departs_at });
    for (const leg of await t.find('booking_legs', { trip_id, status: 'confirmed' })) { await tripMail(t, ctx, trip, leg, await t.one('bookings', { id: leg.booking_id }), 'delay', { reason }); n++; }
    await audit(t, ctx, 'trip.delayed', 'trip', trip_id, { delay_min: trip.delay_min }, { delay_min: trip.delay_min + minutes, reason, bookings_notified: n }, trip.operator_id);
    return { notified: n };
  });
}
const sameStop = (a, b) => a.departs_at === b.departs_at && a.arrives_at === b.arrives_at && a.boarding_point === b.boarding_point && a.report_at === b.report_at;
async function affectedBy(t, trip, payload) {
  const layout = payload.layout || trip.layout, blocked = payload.blocked || trip.blocked, ok = new Set(seatsOf(layout).filter(s => !blocked.includes(s)));
  const old = await t.find('trip_stops', { trip_id: trip.id }), next = pos => ({ ...old.find(s => s.pos === pos), ...(payload.stops || []).find(s => s.pos === pos) });
  const out = [];
  for (const leg of await t.find('booking_legs', { trip_id: trip.id, status: ACTIVE_LEG })) {
    const b = await t.one('bookings', { id: leg.booking_id }); if (b.status === 'held' && b.hold_expires_at <= nowIso()) continue;
    const bad = leg.seats.filter(s => !ok.has(s)), a0 = old.find(s => s.pos === leg.from_pos), a1 = next(leg.from_pos), z0 = old.find(s => s.pos === leg.to_pos), z1 = next(leg.to_pos);
    const timing = a0.departs_at !== a1.departs_at || z0.arrives_at !== z1.arrives_at || a0.report_at !== a1.report_at, place = a0.boarding_point !== a1.boarding_point;
    if (!bad.length && !timing && !place) continue;
    out.push({ leg_id: leg.id, ref: b.ref, held: b.status === 'held', pending: b.status === 'pending_verification', contact: b.contact_name, phone: b.phone, passengers: (await t.find('passengers', { booking_id: b.id }, { order: [['pos', 'asc']] })).map(p => p.name), seats: leg.seats, bad_seats: bad, from_pos: leg.from_pos, to_pos: leg.to_pos, old_time: a0.departs_at, new_time: a1.departs_at, old_point: a0.boarding_point, new_point: a1.boarding_point, action: null, new_seats: null });
  }
  return out;
}
async function applyChange(t, trip, payload) {
  const p = { }; for (const k of ['boat_id', 'layout', 'blocked']) if (payload[k]) p[k] = payload[k];
  for (const s of payload.stops || []) await t.update('trip_stops', { trip_id: trip.id, pos: s.pos }, { arrives_at: s.arrives_at, departs_at: s.departs_at, report_at: s.report_at, boarding_point: s.boarding_point });
  const first = (payload.stops || []).find(s => s.pos === 0); if (first) { p.departs_at = first.departs_at; p.service_date = trip.schedule_id ? trip.service_date : mvDate(first.departs_at); }
  if (Object.keys(p).length) await t.update('trips', { id: trip.id }, p);
}
// Applies a change straight away when nobody is affected. Otherwise it waits as a pending change.
export async function proposeChange(db, ctx, trip_id, payload) {
  return db.tx(async t => {
    const trip = await t.lock('trips', trip_id); if (['cancelled'].includes(trip.status)) fail(409, 'This trip is cancelled.', 'state');
    if (payload.stops) { const cur = await t.find('trip_stops', { trip_id }, { order: [['pos', 'asc']] }); payload.stops = payload.stops.filter(s => !sameStop(s, cur.find(c => c.pos === s.pos))); if (!payload.stops.length) delete payload.stops; }
    const affected = await affectedBy(t, trip, payload), real = affected.filter(a => !a.held);
    await t.update('trip_changes', { trip_id, status: 'pending' }, { status: 'discarded' });
    if (!real.length) {
      for (const a of affected) { const leg = await t.one('booking_legs', { id: a.leg_id }); await expireBooking(t, await t.lock('bookings', leg.booking_id)); }
      await applyChange(t, trip, payload); await audit(t, ctx, 'trip.changed', 'trip', trip_id, { boat_id: trip.boat_id, blocked: trip.blocked, departs_at: trip.departs_at }, payload, trip.operator_id);
      return { applied: true };
    }
    const c = await t.insert('trip_changes', { id: uid('chg'), trip_id, operator_id: trip.operator_id, payload, affected: real, status: 'pending', created_by: ctx.user?.name, created_at: nowIso() });
    await audit(t, ctx, 'trip.change_proposed', 'trip', trip_id, null, { affected_bookings: real.length }, trip.operator_id);
    return { applied: false, change_id: c.id, affected: real.length };
  });
}
export async function changeOptions(t, trip, change, leg_id) { // free seats for one booking under the new layout
  const layout = change.payload.layout || trip.layout, blocked = change.payload.blocked || trip.blocked, me = change.affected.find(a => a.leg_id === leg_id), used = new Set();
  for (const leg of await t.find('booking_legs', { trip_id: trip.id, status: ACTIVE_LEG })) {
    if (leg.id === leg_id || !(leg.from_pos < me.to_pos && me.from_pos < leg.to_pos)) continue;
    const a = change.affected.find(x => x.leg_id === leg.id); if (a?.action === 'refund') continue;
    (a?.new_seats || leg.seats.filter(s => !a?.bad_seats?.includes(s))).forEach(s => used.add(s));
  }
  return seatsOf(layout).filter(s => !blocked.includes(s) && !used.has(s));
}
export async function resolveChange(db, ctx, change, { leg_id, action, seats }) {
  return db.tx(async t => {
    const trip = await t.lock('trips', change.trip_id), c = await t.lock('trip_changes', change.id); if (c.status !== 'pending') fail(409, 'This change is already closed.', 'state');
    const targets = leg_id ? c.affected.filter(a => a.leg_id === leg_id) : c.affected.filter(a => !a.action);
    for (const a of targets) {
      if (action === 'refund') { a.action = 'refund'; a.new_seats = null; continue; }
      if (action !== 'keep') fail(400, 'Choose a valid action.');
      a.action = null; a.new_seats = null; const free = await changeOptions(t, trip, c, a.leg_id);
      let next = seats && leg_id ? seats.map(String) : a.seats.map(s => a.bad_seats.includes(s) ? null : s);
      next = next.map((s, i) => s || free.find(f => !next.includes(f) && !next.slice(0, i).includes(f)) || null);
      for (const i in next) if (next.indexOf(next[i]) !== +i) { const f = free.find(x => !next.includes(x)); next[i] = f || null; }
      if (next.length !== a.seats.length || next.some(s => !free.includes(s))) fail(409, `There are not enough free seats for booking ${a.ref}. Choose others or refund it.`, 'full');
      a.action = 'keep'; a.new_seats = next;
    }
    await t.update('trip_changes', { id: c.id }, { affected: c.affected });
    return { affected: c.affected };
  });
}
export async function publishChange(db, ctx, change) {
  try {
    return await db.tx(async t => {
      const trip = await t.lock('trips', change.trip_id), c = await t.lock('trip_changes', change.id); if (c.status !== 'pending') fail(409, 'This change is already closed.', 'state');
      const now = await affectedBy(t, trip, c.payload), done = Object.fromEntries(c.affected.map(a => [a.leg_id, a]));
      const open = now.filter(a => !a.held && !done[a.leg_id]?.action);
      if (open.length) { await t.update('trip_changes', { id: c.id }, { affected: now.filter(a => !a.held).map(a => done[a.leg_id] || a) }); return { published: false, open: open.length }; }
      const keep = [];
      for (const a of now) {
        const leg = await t.one('booking_legs', { id: a.leg_id }), b = await t.lock('bookings', leg.booking_id), r = done[a.leg_id];
        if (a.held) { await expireBooking(t, b); continue; }
        if (r.action === 'refund') {
          if (b.status === 'pending_verification') { const p = (await t.find('payments', { booking_id: b.id, status: 'submitted' }))[0]; await expireBooking(t, b, 'cancelled'); await toReview(t, ctx, b, p, 'The trip changed before this transfer was checked.'); }
          else { const refund = await cancelLeg(t, ctx, b, leg, { fareRefund: leg.fare_total, feeRefund: await feeShare(t, b), reason: 'Trip changed by the operator' }); await tripMail(t, ctx, trip, leg, b, 'trip_cancelled', { reason: 'The trip changed and you were offered a refund.', refund: mvr(refund) }); }
          continue;
        }
        keep.push([leg, b, r.new_seats]);
      }
      await applyChange(t, trip, c.payload);
      for (const [leg] of keep) await t.remove('seat_reservations', { leg_id: leg.id }); // clear first so passengers can swap seats
      for (const [leg, b, seats] of keep) {
        for (const [i, seat] of seats.entries()) await t.insert('seat_reservations', { id: uid('sr'), trip_id: trip.id, seat, from_seg: leg.from_pos, to_seg: leg.to_pos, booking_id: b.id, leg_id: leg.id, pax_pos: i, ...(b.status === 'confirmed' ? { kind: 'booked', expires_at: null } : { kind: 'held', expires_at: b.verify_deadline }) });
        await t.update('booking_legs', { id: leg.id }, { seats });
        for (const p of await t.find('passengers', { booking_id: b.id })) await t.update('tickets', { leg_id: leg.id, passenger_id: p.id }, { seat: seats[p.pos] });
        await tripMail(t, ctx, trip, { ...leg, seats }, b, 'change', {});
      }
      await t.update('trip_changes', { id: c.id }, { status: 'published' });
      await audit(t, ctx, 'trip.change_published', 'trip', trip.id, { boat_id: trip.boat_id, departs_at: trip.departs_at }, { payload: c.payload, kept: keep.length, refunded: c.affected.length - keep.length }, trip.operator_id);
      return { published: true };
    });
  } catch (e) { if (e.code === '23P01') fail(409, 'Two passengers ended up on the same seat. Check the new seats and publish again.', 'seat_taken'); throw e; }
}
export async function moveSeat(db, ctx, ticket, seat) {
  return db.tx(async t => {
    const trip = await t.lock('trips', ticket.trip_id), leg = await t.one('booking_legs', { id: ticket.leg_id }), pax = await t.one('passengers', { id: ticket.passenger_id });
    if (leg.status !== 'confirmed') fail(409, 'This ticket is not active.', 'state');
    await purge(t, trip.id);
    if (!freeSeats(trip, await t.find('seat_reservations', { trip_id: trip.id }), leg.from_pos, leg.to_pos).includes(String(seat))) fail(409, `Seat ${seat} is not free for this journey.`, 'seat_taken');
    await t.update('seat_reservations', { leg_id: leg.id, pax_pos: pax.pos }, { seat: String(seat) });
    const seats = [...leg.seats]; seats[pax.pos] = String(seat); await t.update('booking_legs', { id: leg.id }, { seats }); await t.update('tickets', { id: ticket.id }, { seat: String(seat) });
    await tripMail(t, ctx, trip, { ...leg, seats }, await t.one('bookings', { id: leg.booking_id }), 'change', {});
    await audit(t, ctx, 'seat.moved', 'ticket', ticket.id, { seat: ticket.seat }, { seat, passenger: pax.name }, trip.operator_id);
    return { ok: true };
  });
}

// ---------- reading bookings ----------
export async function legViews(db, legs) {
  const ids = [...new Set(legs.map(l => l.trip_id))]; if (!ids.length) return [];
  const [trips, stops, locs, ops] = await Promise.all([db.find('trips', { id: ids }), db.find('trip_stops', { trip_id: ids }), db.find('locations'), db.find('operators')]);
  const boats = await db.find('boats', { id: trips.map(t => t.boat_id) }), L = Object.fromEntries(locs.map(l => [l.id, l.name]));
  return legs.map(l => { const t = trips.find(x => x.id === l.trip_id), a = stops.find(s => s.trip_id === t.id && s.pos === l.from_pos), z = stops.find(s => s.trip_id === t.id && s.pos === l.to_pos), o = ops.find(x => x.id === l.operator_id), b = boats.find(x => x.id === t.boat_id);
    return { id: l.id, trip_id: t.id, direction: l.direction, status: l.status, seats: l.seats, from: L[a.location_id], to: L[z.location_id], departs_at: a.departs_at, arrives_at: z.arrives_at, report_at: a.report_at, boarding_point: a.boarding_point, arrival_point: z.boarding_point, operator: o.name, operator_phone: b.phone || o.phone, boat: b.name, fare_each: l.fare_each, fare_total: l.fare_total, trip_status: t.status, delay_min: t.delay_min, note: t.note }; });
}
export async function bookingView(db, b) {
  const [legs, pax, tickets, pays, refunds, disputes] = await Promise.all([db.find('booking_legs', { booking_id: b.id }, { order: [['direction', 'asc']] }), db.find('passengers', { booking_id: b.id }, { order: [['pos', 'asc']] }), db.find('tickets', { booking_id: b.id }), db.find('payments', { booking_id: b.id }, { order: [['created_at', 'desc']] }), db.find('refunds', { booking_id: b.id }), db.find('disputes', { booking_id: b.id })]);
  const gone = b.status === 'held' && b.hold_expires_at <= nowIso();
  return { id: b.id, ref: b.ref, status: gone ? 'expired' : b.status, payment_status: b.payment_status, pax: b.pax, contact: { name: b.contact_name, phone: b.phone, email: b.email }, hold_expires_at: b.hold_expires_at, verify_deadline: b.verify_deadline, fare_total: b.fare_total, fee_total: b.fee_total, total: b.total, terms: b.terms, demo: b.demo, created_at: b.created_at,
    legs: await legViews(db, legs), passengers: pax.map(p => ({ id: p.id, name: p.name, pos: p.pos })), tickets: tickets.map(t => ({ id: t.id, code: t.code, qr: 'KD1:' + t.token, leg_id: t.leg_id, passenger_id: t.passenger_id, seat: t.seat, status: t.status, boarded_at: t.boarded_at })),
    payments: pays.map(p => ({ id: p.id, method: p.method, status: p.status, amount: p.amount, transfer_ref: p.transfer_ref, created_at: p.created_at })), refunds: refunds.map(r => ({ amount: r.amount, status: r.status, reason: r.reason })), disputes: disputes.map(d => ({ message: d.message, status: d.status, resolution: d.resolution })) };
}
export const termsText = T => `Cancel ${T.full_hours} hours or more before departure for a full fare refund, or ${T.part_hours} to ${T.full_hours} hours before for ${T.part_pct}%. There is no refund within ${T.part_hours} hours of departure. Booking fees are not refunded when you cancel. If the operator cancels, you get everything back. If the boat is delayed by ${T.delay_refund_min} minutes or more, you may cancel for a full fare refund before it leaves.`;
export async function bookingPdf(db, env, booking_id, ticket_id) {
  const b = await db.one('bookings', { id: booking_id }), v = await bookingView(db, b), S = await loadSettings(db);
  const list = v.tickets.filter(t => t.status !== 'cancelled' && (!ticket_id || t.id === ticket_id)); if (!list.length) fail(404, 'There is no active ticket to download.');
  return ticketPdf(list.map(t => { const l = v.legs.find(x => x.id === t.leg_id); return { site: S.site.name, ref: b.ref, from: l.from, to: l.to, operator: l.operator, boat: l.boat, passenger: v.passengers.find(p => p.id === t.passenger_id).name, date: niceDate(l.departs_at), report: mvTime(l.report_at), departs: mvTime(l.departs_at), boarding: l.boarding_point, contact: l.operator_phone, seat: t.seat, qr: t.qr, code: t.code, terms: termsText(b.terms), demo: b.demo }; }));
}

// ---------- background work: runs every minute in production ----------
export async function sweep(db, env) {
  const S = await loadSettings(db), ctx = { S, env, actor: 'System' }, now = nowIso(), out = { expired: 0, late: 0 };
  for (const x of await db.find('bookings', { status: 'held', hold_expires_at: { lte: now } }, { limit: 200 })) await db.tx(async t => { const b = await t.lock('bookings', x.id); if (b.status === 'held' && b.hold_expires_at <= now) { await expireBooking(t, b); out.expired++; } });
  for (const x of await db.find('bookings', { status: 'pending_verification', verify_deadline: { lte: now } }, { limit: 200 })) await db.tx(async t => {
    const b = await t.lock('bookings', x.id); if (b.status !== 'pending_verification' || b.verify_deadline > now) return;
    const p = (await t.find('payments', { booking_id: b.id, status: 'submitted' }))[0]; await expireBooking(t, b); if (p) await toReview(t, ctx, b, p, 'Not verified before the deadline. The seats were released.'); out.late++;
  });
  for (const p of await db.find('payments', { method: 'online', status: 'created', created_at: { gt: addMin(now, -1440), lt: addMin(now, -3) } }, { limit: 10 })) await verifyOnline(db, ctx, p.id).catch(e => console.error('verify', e.message)); // catches lost notifications
  const day = mvDate(now), last = await db.one('settings', { key: 'last_generated' });
  if (last?.value?.day !== day) { for (const s of await db.find('schedules', { status: 'active' })) await generateTrips(db, s, S.booking.horizon_days); await saveSetting(db, 'last_generated', { day }); await db.remove('sessions', { expires_at: { lt: now } }); await db.remove('codes', { expires_at: { lt: now } }); await db.remove('attempts', { at: { lt: addMin(now, -1440) } }); }
  if (env.demoBookings && !await db.one('settings', { key: 'demo_bookings' })) { await saveSetting(db, 'demo_bookings', { at: now }); await env.demoBookings(db, env); }
  await flushMail(db, env);
  return out;
}
