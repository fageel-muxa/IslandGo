// First-run data: the island directory always, demo operators only when demo mode is on.
import { uid, nowIso, hashPassword, mvDate, addDays, addMin } from './lib.js';
import * as X from './services.js';
import { loadSettings, saveSetting } from './settings.js';

const ISLANDS = {
  'Haa Alifu': 'Dhidhdhoo, Kelaa, Hoarafushi, Ihavandhoo, Utheemu, Filladhoo, Baarah, Muraidhoo, Thakandhoo, Thuraakunu, Uligamu, Vashafaru, Maarandhoo, Molhadhoo',
  'Haa Dhaalu': 'Kulhudhuffushi, Hanimaadhoo, Nolhivaranfaru, Nolhivaram, Nellaidhoo, Neykurendhoo, Kurinbi, Kumundhoo, Finey, Naivaadhoo, Hirimaradhoo, Vaikaradhoo, Makunudhoo',
  'Shaviyani': 'Funadhoo, Milandhoo, Komandoo, Maroshi, Foakaidhoo, Feydhoo, Bileffahi, Lhaimagu, Kanditheemu, Goidhoo, Noomaraa, Narudhoo, Maaungoodhoo, Feevah',
  'Noonu': 'Manadhoo, Velidhoo, Holhudhoo, Kendhikulhudhoo, Landhoo, Miladhoo, Magoodhoo, Maafaru, Lhohi, Kudafaree, Henbadhoo, Foddhoo, Maalhendhoo',
  'Raa': 'Ungoofaaru, Dhuvaafaru, Hulhudhuffaaru, Alifushi, Vaadhoo, Rasgetheemu, Angolhitheemu, Rasmaadhoo, Innamaadhoo, Maduvvaree, Inguraidhoo, Fainu, Meedhoo, Kinolhas, Maakurathu',
  'Baa': 'Eydhafushi, Thulhaadhoo, Dharavandhoo, Hithaadhoo, Kendhoo, Kamadhoo, Kihaadhoo, Kudarikilu, Maalhos, Dhonfanu, Fehendhoo, Fulhadhoo, Goidhoo',
  'Lhaviyani': 'Naifaru, Hinnavaru, Kurendhoo, Olhuvelifushi', 'Kaafu': 'Maafushi, Guraidhoo, Gulhi, Himmafushi, Huraa, Thulusdhoo, Dhiffushi, Gaafaru, Kaashidhoo',
  'Alif Alifu': 'Rasdhoo, Ukulhas, Thoddoo, Bodufolhudhoo, Mathiveri, Feridhoo, Maalhos, Himandhoo', 'Alif Dhaalu': 'Mahibadhoo, Maamigili, Dhigurah, Dhangethi, Dhidhdhoo, Fenfushi, Hangnaameedhoo, Omadhoo, Kunburudhoo, Mandhoo',
  'Vaavu': 'Felidhoo, Keyodhoo, Thinadhoo, Fulidhoo, Rakeedhoo', 'Meemu': 'Muli, Kolhufushi, Dhiggaru, Maduvvaree, Mulah, Naalaafushi, Raiymandhoo, Veyvah',
  'Faafu': 'Nilandhoo, Magoodhoo, Feeali, Bileddhoo, Dharanboodhoo', 'Dhaalu': 'Kudahuvadhoo, Meedhoo, Bandidhoo, Rinbudhoo, Hulhudheli, Maaenboodhoo',
  'Thaa': 'Veymandoo, Thimarafushi, Vilufushi, Guraidhoo, Kinbidhoo, Hirilandhoo, Omadhoo, Madifushi, Dhiyamigili, Kandoodhoo, Burunee, Buruni, Gaadhiffushi', 'Laamu': 'Fonadhoo, Gan, Maavah, Isdhoo, Dhanbidhoo, Kunahandhoo, Hithadhoo, Mundoo, Kalaidhoo, Maamendhoo, Maabaidhoo',
  'Gaafu Alifu': 'Villingili, Dhaandhoo, Gemanafushi, Kolamaafushi, Maamendhoo, Nilandhoo, Kondey, Dhevvadhoo, Kanduhulhudhoo', 'Gaafu Dhaalu': 'Thinadhoo, Gadhdhoo, Fiyoaree, Faresmaathodaa, Hoandeddhoo, Madaveli, Nadella, Rathafandhoo, Vaadhoo',
};
ISLANDS.Thaa = ISLANDS.Thaa.replace(', Buruni,', ',');
const MAIN = [['Malé', 'މާލެ', 'Malé City', 'city'], ['Hulhumalé', 'ހުޅުމާލެ', 'Malé City', 'city'], ['Villimalé', 'ވިލިމާލެ', 'Malé City', 'city'], ['Velana International Airport', 'ވެލާނާ އިންޓަރނޭޝަނަލް އެއަރޕޯޓް', 'Malé City', 'airport'], ['Hulhumalé Ferry Terminal', null, 'Malé City', 'terminal'], ['Addu City', 'އައްޑޫ ސިޓީ', 'Addu', 'city'], ['Fuvahmulah City', 'ފުވައްމުލައް ސިޓީ', 'Gnaviyani', 'city'], ['Hanimaadhoo International Airport', null, 'Haa Dhaalu', 'airport'], ['Gan International Airport', null, 'Addu', 'airport']];
const DV = { 'Kaafu/Maafushi': 'މާފުށި', 'Kaafu/Guraidhoo': 'ގުރައިދޫ', 'Kaafu/Thulusdhoo': 'ތުލުސްދޫ', 'Kaafu/Dhiffushi': 'ދިއްފުށި', 'Alif Alifu/Rasdhoo': 'ރަސްދޫ', 'Alif Alifu/Ukulhas': 'އުކުޅަސް', 'Alif Alifu/Thoddoo': 'ތޮއްޑޫ' };

export const grid = (rows, left, right, bench = 0) => { let n = 0; const s = () => String(++n).padStart(2, '0'); const out = Array.from({ length: rows }, () => [...Array.from({ length: left }, s), null, ...Array.from({ length: right }, s)]); if (bench) out.push(Array.from({ length: bench }, s)); return out; };

export async function seed(db, env) {
  await db.tx(async t => {
    if (t.raw) await t.raw('select pg_advisory_xact_lock(7420012)', []);
    if (await t.one('settings', { key: 'seeded' })) return;
    await saveSetting(t, 'seeded', { at: nowIso() });
    await t.insertMany('locations', MAIN.map(([name, name_dv, atoll, kind]) => ({ id: uid('loc'), name, name_dv, atoll, kind, status: 'active' })));
    await t.insertMany('locations', Object.entries(ISLANDS).flatMap(([atoll, list]) => list.split(', ').map(name => ({ id: uid('loc'), name, name_dv: DV[atoll + '/' + name] || null, atoll, kind: 'island', status: 'active' }))));
    if (env.admin?.email && env.admin?.password) await t.insert('users', { id: uid('usr'), email: env.admin.email.toLowerCase(), name: 'Super Admin', phone: null, password_hash: await hashPassword(env.admin.password), role: 'super_admin', operator_id: null, status: 'active', created_at: nowIso() });
    if (env.demo) await demo(t);
  });
  if (env.demo) await db.tx(async t => { // sample announcements, added once, also to demo sites created before announcements existed
    if (t.raw) await t.raw('select pg_advisory_xact_lock(7420013)', []);
    if (await t.one('settings', { key: 'seeded_promo' })) return;
    await saveSetting(t, 'seeded_promo', { at: nowIso() });
    const a = (sort, kind, message, link = null) => t.insert('announcements', { id: uid('ann'), kind, message, link, starts_at: null, ends_at: null, active: true, sort, created_at: nowIso() });
    await a(1, 'news', 'Welcome to IslandGo. This is demo data: no real money moves and tickets are not valid for travel.');
    await a(2, 'route', 'New route: Malé to Ukulhas, daily speedboat departures.');
    await a(3, 'advisory', 'Rough sea expected this weekend in Kaafu Atoll. Check your booking page before you travel.');
    await a(4, 'offer', 'Demo offer: this is where operators and partners can promote special fares.');
  });
  if (env.demo) { // second update: deposit accounts, agents, sample resorts and a Faafu speedboat with a weekly timetable
    const made = await db.tx(async t => {
      if (t.raw) await t.raw('select pg_advisory_xact_lock(7420014)', []);
      if (await t.one('settings', { key: 'seeded_v3' })) return [];
      await saveSetting(t, 'seeded_v3', { at: nowIso() });
      const ops = await t.find('operators', { demo: true }, { order: [['created_at', 'asc']] }); if (!ops.length) return [];
      for (const [i, o] of ops.entries()) await t.update('operators', { id: o.id }, { bank_name: i ? 'MIB' : 'BML', account_name: o.name.toUpperCase(), bank_account: i ? '90101480000000' + i : '7730000000' + i });
      for (const b of await t.find('boats', { operator_id: ops.map(o => o.id) })) await t.update('boats', { id: b.id }, { agents: [{ name: 'Demo agent, Malé', phone: '+9607000001' }, { name: 'Demo agent, island office', phone: '+9607000002' }], about: 'Demo boat. Covered cabin, life jackets for every seat and luggage space at the back.' });
      for (const [name, atoll] of [['Demo Coral Island Resort', 'Kaafu'], ['Demo Lagoon Villas Resort', 'Kaafu'], ['Demo Sandbank Resort', 'Alif Alifu'], ['Demo Reef Edge Resort', 'Faafu']]) if (!await t.one('locations', { name, atoll })) await t.insert('locations', { id: uid('loc'), name, name_dv: null, atoll, kind: 'resort', status: 'active' });
      const P = async n => (await t.one('locations', { name: n, atoll: 'Faafu' }))?.id, male = (await t.one('locations', { name: 'Malé', atoll: 'Malé City' }))?.id, F = { nil: await P('Nilandhoo'), dhar: await P('Dharanboodhoo'), mag: await P('Magoodhoo'), bil: await P('Bileddhoo'), fee: await P('Feeali') };
      if (!male || Object.values(F).some(v => !v)) return [];
      const o = ops[0], boat = await t.insert('boats', { id: uid('bot'), operator_id: o.id, name: 'Real King', reg_no: 'DEMO-RKING', kind: 'speedboat', phone: '+9607000003', capacity: 28, layout: grid(6, 2, 2, 4), blocked: [], agents: [{ name: 'Demo agent, Nilandhoo', phone: '+9607000004' }, { name: 'Demo agent, Malé', phone: '+9607000005' }], about: 'Demo daily speedboat between Faafu Atoll and Malé.', status: 'active', created_at: nowIso() });
      const route = async (name, stops) => { const r = await t.insert('routes', { id: uid('rte'), operator_id: o.id, name, status: 'active', created_at: nowIso() }); for (const [pos, [location_id, bp, arrive_min, depart_min]] of stops.entries()) await t.insert('route_stops', { id: uid('rst'), route_id: r.id, pos, location_id, boarding_point: bp, arrive_min, depart_min, report_min: 20 }); for (let f = 0; f < stops.length - 1; f++) for (let to = f + 1; to < stops.length; to++) await t.insert('fares', { id: uid('far'), route_id: r.id, from_pos: f, to_pos: to, amount: (to === stops.length - 1 || f === 0 ? 450 : 100 * (to - f)) * 100, enabled: true }); return r; };
      const h = n => n + ' harbour', M = 'Demo jetty 9, Malé';
      const up = await route("Nilandhoo, Dharanboodhoo, Magoodhoo, Bileddhoo, Feeali, Malé", [[F.nil, h('Nilandhoo'), 0, 0], [F.dhar, h('Dharanboodhoo'), 15, 20], [F.mag, h('Magoodhoo'), 35, 40], [F.bil, h('Bileddhoo'), 55, 60], [F.fee, h('Feeali'), 75, 80], [male, M, 200, 200]]);
      const down = await route("Malé, Feeali, Bileddhoo, Magoodhoo, Dharanboodhoo, Nilandhoo", [[male, M, 0, 0], [F.fee, h('Feeali'), 120, 125], [F.bil, h('Bileddhoo'), 140, 145], [F.mag, h('Magoodhoo'), 160, 165], [F.dhar, h('Dharanboodhoo'), 180, 185], [F.nil, h('Nilandhoo'), 200, 200]]);
      const today = mvDate(nowIso()), days = [0, 1, 2, 3, 4, 6];
      return Promise.all([[up, '06:50'], [down, '11:00']].map(([r, depart_time]) => t.insert('schedules', { id: uid('sch'), operator_id: o.id, route_id: r.id, boat_id: boat.id, days, depart_time, start_date: today, end_date: null, status: 'active', created_at: nowIso() })));
    });
    const S = await loadSettings(db); for (const s of made) await X.generateTrips(db, s, S.booking.horizon_days);
  }
}
async function demo(t) {
  const hash = await hashPassword('demo1234'), user = (email, name, role, operator_id = null) => t.insert('users', { id: uid('usr'), email, name, phone: '+9600000000', password_hash: hash, role, operator_id, status: 'active', created_at: nowIso() });
  await user('admin@demo.test', 'Demo Super Admin', 'super_admin'); await user('finance@demo.test', 'Demo Platform Staff', 'platform_staff'); await user('guest@demo.test', 'Demo Customer', 'customer');
  const place = async (name, atoll) => (await t.one('locations', { name, atoll })).id;
  const P = { male: await place('Malé', 'Malé City'), air: await place('Velana International Airport', 'Malé City'), maaf: await place('Maafushi', 'Kaafu'), gur: await place('Guraidhoo', 'Kaafu'), thul: await place('Thulusdhoo', 'Kaafu'), dhif: await place('Dhiffushi', 'Kaafu'), ras: await place('Rasdhoo', 'Alif Alifu'), uku: await place('Ukulhas', 'Alif Alifu') };
  const op = (name, email, pct) => t.insert('operators', { id: uid('opr'), name, reg_no: 'DEMO-' + name.slice(0, 4).toUpperCase(), phone: '+960 000 0000', email, address: 'Demo address, Malé', status: 'approved', commission_pct: pct, demo: true, created_at: nowIso() });
  const boat = (o, name, kind, layout, blocked = []) => t.insert('boats', { id: uid('bot'), operator_id: o.id, name, reg_no: 'DEMO-' + name.replace(/\W/g, '').slice(0, 5).toUpperCase(), kind, phone: '+960 000 0000', capacity: X.seatsOf(layout).length, layout, blocked, status: 'active', created_at: nowIso() });
  const route = async (o, name, stops, fares) => { const r = await t.insert('routes', { id: uid('rte'), operator_id: o.id, name, status: 'active', created_at: nowIso() }); for (const [pos, [location_id, boarding_point, arrive_min, depart_min]] of stops.entries()) await t.insert('route_stops', { id: uid('rst'), route_id: r.id, pos, location_id, boarding_point, arrive_min, depart_min, report_min: 20 }); for (const [f, to, a] of fares) await t.insert('fares', { id: uid('far'), route_id: r.id, from_pos: f, to_pos: to, amount: a * 100, enabled: true }); return r; };
  const today = mvDate(nowIso()), sched = (o, r, b, times, days = [0, 1, 2, 3, 4, 5, 6]) => Promise.all(times.map(depart_time => t.insert('schedules', { id: uid('sch'), operator_id: o.id, route_id: r.id, boat_id: b.id, days, depart_time, start_date: today, end_date: null, status: 'active', created_at: nowIso() })));
  const A = await op('Demo Blue Lagoon Speedboats', 'blue@demo.test', null), B = await op('Demo Atoll Link Ferries', 'link@demo.test', 8);
  await user('blue@demo.test', 'Demo Blue Lagoon Owner', 'operator_owner', A.id); await user('crew@demo.test', 'Demo Boat Crew', 'operator_staff', A.id); await user('link@demo.test', 'Demo Atoll Link Owner', 'operator_owner', B.id);
  const a1 = await boat(A, 'Kanbulo Express', 'speedboat', grid(5, 2, 2, 4), ['01']), a2 = await boat(A, 'Masveriya 2', 'speedboat', grid(6, 2, 2)), b1 = await boat(B, 'Fonimagu', 'ferry', grid(10, 2, 3)), b2 = await boat(B, 'Hiyala Link', 'speedboat', grid(5, 1, 2, 4));
  const M = 'Demo jetty 5, north harbour', out = await route(A, 'Malé, Maafushi, Guraidhoo', [[P.male, M, 0, 0], [P.maaf, 'Maafushi main harbour', 45, 55], [P.gur, 'Guraidhoo harbour', 70, 70]], [[0, 1, 350], [0, 2, 400], [1, 2, 100]]);
  const back = await route(A, 'Guraidhoo, Maafushi, Malé', [[P.gur, 'Guraidhoo harbour', 0, 0], [P.maaf, 'Maafushi main harbour', 15, 25], [P.male, M, 70, 70]], [[0, 1, 100], [0, 2, 400], [1, 2, 350]]);
  await sched(A, out, a1, ['08:00', '16:30']); await sched(A, back, a1, ['10:00', '18:30']);
  const r3 = await route(A, 'Velana Airport, Thulusdhoo, Dhiffushi', [[P.air, 'Airport speedboat jetty', 0, 0], [P.thul, 'Thulusdhoo harbour', 35, 45], [P.dhif, 'Dhiffushi harbour', 60, 60]], [[0, 1, 300], [0, 2, 350], [1, 2, 120]]); await sched(A, r3, a2, ['13:00', '17:00']);
  const f1 = await route(B, 'Malé, Maafushi ferry', [[P.male, 'Demo ferry terminal', 0, 0], [P.maaf, 'Maafushi ferry jetty', 95, 95]], [[0, 1, 60]]), f2 = await route(B, 'Maafushi, Malé ferry', [[P.maaf, 'Maafushi ferry jetty', 0, 0], [P.male, 'Demo ferry terminal', 95, 95]], [[0, 1, 60]]); await sched(B, f1, b1, ['15:00'], [0, 1, 2, 3, 4, 6]); await sched(B, f2, b1, ['07:30'], [0, 1, 2, 3, 4, 6]);
  const f3 = await route(B, 'Malé, Rasdhoo, Ukulhas', [[P.male, 'Demo jetty 2, north harbour', 0, 0], [P.ras, 'Rasdhoo harbour', 60, 70], [P.uku, 'Ukulhas harbour', 95, 95]], [[0, 1, 550], [0, 2, 600], [1, 2, 200]]); await sched(B, f3, b2, ['09:00', '16:00']);
}
export async function demoBookings(db, env) {
  const S = await loadSettings(db), ctx = { db, env, S };
  const from = addDays(mvDate(nowIso()), 0), names = ['Aminath Demo', 'Ibrahim Demo', 'Mariyam Demo', 'Hassan Demo', 'Aishath Demo', 'Ali Demo', 'Fathimath Demo'];
  const trips = (await db.find('trips', { departs_at: { gt: addMin(nowIso(), 60) }, service_date: { gte: from, lte: addDays(from, 5) } }, { order: [['departs_at', 'asc']] }));
  let k = 0, made = 0;
  for (const trip of trips) for (const f of trip.fares) {
    if (++k % 2) continue;
    const pax = 1 + k % 3, free = X.freeSeats(trip, await db.find('seat_reservations', { trip_id: trip.id }), f.f, f.t); if (free.length < pax + 4 || made >= 40) continue; made++;
    const at = (k * 7) % (free.length - pax), h = await X.createHold(db, ctx, { pax, legs: [{ trip_id: trip.id, from_pos: f.f, to_pos: f.t, seats: free.slice(at, at + pax) }] }), people = Array.from({ length: pax }, (_, i) => names[(k + i) % 7]);
    await X.saveDetails(db, ctx, h.ref, h.token, { contact: { name: people[0], phone: '+9600000000', email: 'passenger@demo.test' }, passengers: people });
    const p = await X.startPayment(db, { ...ctx, env: { ...env, gateway: env.testGateway } }, h.ref, h.token, { method: 'online', accept_terms: true });
    const pay = await db.one('payments', { id: p.payment_id }); await db.update('test_gateway', { id: pay.provider_ref }, { state: 'confirmed' }); await X.verifyOnline(db, { ...ctx, env: { ...env, gateway: env.testGateway } }, p.payment_id);
  }
  await db.update('notifications', { status: 'queued' }, { status: 'test' });
}
