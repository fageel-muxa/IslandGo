// Boat directory, boat pages with their weekly timetable, charters, and the slip check progress.
import { h, raw, $, S, store, api, toBlob, readFile, nice, mvr, plural, place, loc, toast, field, icon } from './ui.js';
import { pickPlace } from './passenger.js';
export const V = {}, A = {}, F = {}; let go; export const init = g => go = g;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const tel = p => String(p || '').replace(/[^\d+]/g, '');
const loadBoats = async () => (S.boats ||= await api('GET', '/boats'));
export const daysText = d => d.length === 7 ? 'Every day' : d.length === 6 ? 'Every day except ' + DOW[[0, 1, 2, 3, 4, 5, 6].find(x => !d.includes(x))] : d.map(x => DOW[x]).join(', ');
const dow = d => h`<div class="dow" aria-label="${daysText(d)}">${DOW.map((n, i) => h`<span class="${d.includes(i) ? 'on' : ''}" aria-hidden="true">${n}</span>`)}</div>`;
const boatImg = (b, cls) => b.photo_id ? h`<img class="${cls}" data-photo="${b.photo_id}" alt="">` : h`<span class="${cls}">${icon(b.kind === 'ferry' ? 'ferry' : 'speedboat')}</span>`;

// ---- the speedboat that crosses the screen while trips load ----
const BOAT = '<svg class="boat" viewBox="0 0 74 40" aria-hidden="true"><g class="boat-in"><path d="M4 9h9M1 15h7" stroke="var(--teal-hi)" stroke-width="2.6" stroke-linecap="round"/><path d="M22 22l6-10h13l8 10z" fill="var(--teal)"/><path d="M30 14.5h9.4l5 6h-18z" fill="var(--surface)" opacity=".85"/><path d="M8 22h45l13-4c-2.6 8-8.6 12.6-17 13.6H16.6C12.4 31.6 9.6 27.6 8 22z" fill="var(--pri-bg)"/><path d="M12 26.6h48" stroke="var(--amber)" stroke-width="2.4"/></g></svg>';
const WAVES = cls => `<svg class="waves ${cls}" viewBox="0 0 400 34" preserveAspectRatio="none" aria-hidden="true"><path d="M0 14q25-12 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0V34H0z" fill="var(--teal-hi)" opacity=".35"/></svg>`;
export function sailing(from, to) {
  const d = document.createElement('div'); d.className = 'sailing'; d.setAttribute('role', 'status');
  d.innerHTML = h`<div class="card"><div class="sea">${raw(WAVES('back'))}${raw(BOAT)}${raw(WAVES(''))}</div><b>Finding boats${from && to ? h` from ${from} to ${to}` : ''}</b><p>Checking timetables and free seats…</p></div>`.html;
  document.body.append(d); const t0 = Date.now();
  return async () => { const wait = 1200 - (Date.now() - t0); if (wait > 0) await new Promise(r => setTimeout(r, wait)); d.remove(); };
}

// ---- directory: search, atoll and place filters ----
const matches = (b, f) => (!f.atoll || b.atolls.includes(f.atoll)) && (!f.place || b.places.includes(f.place)) && (!f.q || norm(b.name + ' ' + b.operator.name).includes(norm(f.q)) || b.places.some(p => norm(loc(p)?.name).includes(norm(f.q))));
const nextDeparture = b => { const s = b.schedules[0]; return s ? `${daysText(s.days)}. From ${s.stops[0]?.name} ${s.depart_time}` : 'No regular timetable listed'; };
const card = (b, charter) => h`<article class="bcard"><div class="top-row">${boatImg(b, 'bimg')}<div><h3>${b.name}</h3><div class="meta">${b.kind === 'ferry' ? 'Ferry' : 'Speedboat'}, ${plural(b.seats, 'seat')}. ${b.operator.name}</div></div></div>
  <div class="small">${icon('clock')} ${nextDeparture(b)}</div>${b.places.length > 0 && h`<div class="chipline">${b.places.slice(0, 7).map(p => h`<span class="${p === S.bf?.place ? 'on' : ''}">${loc(p)?.name}</span>`)}${b.places.length > 7 && h`<span>+${b.places.length - 7}</span>`}</div>`}
  <div class="row"><button class="btn sm ${charter ? '' : 'pri'}" data-go="boat/${b.id}">${icon('info')}Timetable and contacts</button><button class="btn sm ${charter ? 'pri' : ''}" data-go="hire/${b.id}">${icon('speedboat')}Charter</button></div></article>`;
function results() {
  const f = S.bf, list = S.boats.filter(b => matches(b, f)), n = norm(f.q).trim();
  const places = n ? S.locs.filter(l => norm(l.name).includes(n) || norm(l.atoll).includes(n)).filter(l => S.boats.some(b => b.places.includes(l.id))).slice(0, 6) : [];
  return h`${places.length > 0 && h`<div class="presults">${places.map(l => h`<button data-a="bplace:${l.id}"><span class="tint ${l.kind === 'resort' ? 'amber' : ''}">${icon(l.kind === 'resort' ? 'star' : 'pin')}</span><span><b>${l.name}</b><small>${l.kind === 'resort' ? 'Resort' : l.kind === 'island' ? 'Island' : l.kind === 'airport' ? 'Airport' : 'City'}, ${l.atoll}${l.atoll.includes('City') ? '' : ' Atoll'}. ${plural(S.boats.filter(b => b.places.includes(l.id)).length, 'boat')}</small></span></button>`)}</div>`}
  <p class="small mute">${plural(list.length, 'boat')}${f.place ? ' stopping at ' + loc(f.place)?.name : f.atoll ? ' in ' + f.atoll : ''}</p>
  ${list.length ? h`<div class="boats">${list.map(b => card(b, S.bf.charter))}</div>` : h`<div class="empty"><span class="tint">${icon('speedboat')}</span><p class="mute">No boats match. Try another island or clear the filters.</p><button class="btn" data-a="bclear">Clear filters</button></div>`}`;
}
V.boats = async mode => {
  await loadBoats(); S.bf ||= { q: '', atoll: '', place: '' }; S.bf.charter = mode === 'charter';
  const atolls = [...new Set(S.boats.flatMap(b => b.atolls))].sort((a, b) => (b === 'Malé City') - (a === 'Malé City') || a.localeCompare(b));
  const places = [...new Set(S.boats.flatMap(b => b.places))].map(loc).filter(l => l && (!S.bf.atoll || l.atoll === S.bf.atoll)).sort((a, b) => a.name.localeCompare(b.name));
  const opt = (v, l, cur) => h`<option value="${v}" ${v === cur ? raw('selected') : ''}>${l}</option>`;
  return h`<div class="bar"><div class="wrap"><h1>${S.bf.charter ? 'Charter a speedboat' : 'Speedboats and ferries'}</h1><p>${S.bf.charter ? 'Choose a boat, send your date and route, and the operator replies with a price.' : 'Every listed boat with its weekly timetable and phone numbers.'}</p></div></div>
  <div class="wrap page stack"><label class="searchbar">${icon('search')}<input type="search" id="bq" value="${S.bf.q}" placeholder="Search a boat, island or resort" aria-label="Search boats, islands and resorts" autocomplete="off"></label>
  <div class="filters"><label class="field"><span>${icon('wave')}Atoll</span><select id="batoll"><option value="">All atolls</option>${atolls.map(a => opt(a, a === 'Malé City' ? 'Malé' : a + ' Atoll', S.bf.atoll))}</select></label><label class="field"><span>${icon('pin')}Island or resort</span><select id="bplace"><option value="">All islands and resorts</option>${places.map(l => opt(l.id, l.name + (l.kind === 'resort' ? ' (resort)' : ''), S.bf.place))}</select></label></div>
  <div id="bres" class="stack">${results()}</div></div>`;
};
// Typing filters in place, so the search box keeps focus.
document.addEventListener('input', e => { if (e.target.id !== 'bq' || !S.boats) return; S.bf.q = e.target.value; $('#bres').innerHTML = results().html; loadPhotos(); });
document.addEventListener('change', e => { if (!S.bf) return; if (e.target.id === 'batoll') { S.bf.atoll = e.target.value; S.bf.place = ''; go(null, { keep: true }); } if (e.target.id === 'bplace') { S.bf.place = e.target.value; if (S.bf.place) S.bf.atoll = loc(S.bf.place).atoll; go(null, { keep: true }); } });
A.bplace = id => { S.bf.place = id; S.bf.atoll = loc(id).atoll; S.bf.q = ''; go(null, { keep: true }); };
A.bclear = () => { S.bf = { q: '', atoll: '', place: '', charter: S.bf.charter }; go(null, { keep: true }); };
F.bsearch = v => { S.bf = { q: v.q || '', atoll: '', place: '' }; go('boats'); };
const loadPhotos = () => { for (const i of document.querySelectorAll('#bres [data-photo]:not([src])')) api('GET', '/photo/' + i.dataset.photo).then(r => { const f = new FileReader(); f.onload = () => i.src = f.result; f.readAsDataURL(toBlob(r.file)); }).catch(() => i.remove()); };

// ---- one boat: weekly timetable, route, phone numbers ----
V.boat = async id => {
  const b = await api('GET', '/boats/' + id), call = (ic, label, name, p) => p && h`<a href="tel:${tel(p)}"><span class="tint">${icon(ic)}</span><span><small>${label}</small><b>${name ? name + ', ' : ''}${p}</b></span></a>`;
  return h`<div class="wrap page stack"><button class="link" data-go="boats" style="justify-self:start">All boats</button>
  <div class="bhead">${b.photo_id ? h`<img class="photo" data-photo="${b.photo_id}" alt="${b.name}">` : h`<div class="photo">${icon(b.kind === 'ferry' ? 'ferry' : 'speedboat')}</div>`}<div class="stack"><div><h1>${b.name}</h1><p class="mute">${b.kind === 'ferry' ? 'Ferry' : 'Speedboat'}, ${plural(b.seats, 'seat')}. Run by ${b.operator.name}.</p></div>${b.about && h`<p>${b.about}</p>`}
  <div class="row"><button class="btn go" data-a="bookBoat">${icon('ticket')}Book a seat</button><button class="btn" data-go="hire/${b.id}">${icon('speedboat')}Charter this boat</button></div></div></div>
  <h2>Weekly timetable</h2>${b.schedules.length ? b.schedules.map(s => h`<section class="sched"><div class="when"><span class="big">${s.depart_time}</span><b>Departs ${s.stops[0]?.name}</b><span class="mute small">${daysText(s.days)}${s.end_date ? ', until ' + nice(s.end_date) : ''}</span></div>${dow(s.days)}
    <ol class="stops">${s.stops.map((x, i) => h`<li><b>${i ? x.arrives : x.departs}</b><i></i><span>${x.name}<span class="small mute">${x.kind === 'resort' ? ' (resort)' : ''}${i && i < s.stops.length - 1 ? `, leaves ${x.departs}` : ''}</span></span></li>`)}</ol>
    <p class="small mute">Route: ${s.stops.map(x => x.name).join(', ')}</p></section>`) : h`<p class="note">This boat has no regular timetable listed. Call the operator for times, or ask for a charter.</p>`}
  <h2>Phone numbers</h2><div class="contacts">${call('building', 'Operator', b.operator.name, b.operator.phone)}${call('speedboat', 'Boat', b.name, b.phone)}${b.agents.map(a => call('user', 'Agent', a.name, a.phone))}</div>
  <p class="small mute">Times are the operator's usual timetable. The exact departure for your date is on your ticket.</p></div>`;
};
// Book: go to the booking form and put the cursor on "Choose a place".
A.bookBoat = async () => { await go('home'); const p = $('.pick.from'); if (p) { p.scrollIntoView({ block: 'center' }); p.focus(); } };

// ---- charter: request, quote, pay the operator, upload the slip ----
const chTokens = () => store.get('charters') || {};
V.hire = async id => {
  const b = await api('GET', '/boats/' + id), c = S.ch?.boat === id ? S.ch : (S.ch = { boat: id, from: b.places[0] || null, to: null, date: S.cfg.today, pax: 1 }), u = S.user?.role === 'customer' ? S.user : {};
  const pick = (k, l) => h`<button type="button" class="pick ${k}" data-a="chPick:${k}"><small>${icon('pin')}${l}</small><b class="${c[k] ? '' : 'none'}">${c[k] ? place(loc(c[k])) : 'Choose a place'}</b></button>`;
  return h`<div class="wrap page stack narrow"><button class="link" data-go="boat/${id}" style="justify-self:start">${b.name}</button><h1>Charter ${b.name}</h1><p class="mute">Send your trip details. ${b.operator.name} replies with a price, then you pay them directly and upload the slip.</p>
  <form class="stack" data-f="hire" data-keep="ch"><div class="places">${pick('from', 'From')}${pick('to', 'To')}</div><div class="two">${field({ name: 'date', label: 'Date', type: 'date', min: S.cfg.today, value: c.date })}${field({ name: 'time', label: 'Time, if you know it', type: 'time', value: c.time, opt: true })}</div>
  ${field({ name: 'pax', label: 'Passengers', type: 'number', min: 1, max: b.seats, value: c.pax })}${field({ name: 'note', label: 'Anything the operator should know', type: 'area', rows: 3, value: c.note, opt: true })}
  <h2>Your details</h2>${field({ name: 'name', label: 'Your name', value: c.name ?? u.name, autocomplete: 'name' })}${field({ name: 'phone', label: 'Mobile number', type: 'tel', value: c.phone ?? u.phone, autocomplete: 'tel' })}${field({ name: 'email', label: 'Email address', type: 'email', value: c.email ?? u.email, autocomplete: 'email' })}
  <button class="btn go wide">Send charter request</button></form></div>`;
};
A.chPick = k => pickPlace(k === 'from' ? 'Charter from' : 'Charter to', id => { S.ch[k] = id; go(null, { keep: true }); });
F.hire = async v => { const c = S.ch; if (!c.from) return A.chPick('from'); if (!c.to) return A.chPick('to'); const r = await api('POST', '/charters', { boat_id: c.boat, from: c.from, to: c.to, ...v }); store.set('charters', { ...chTokens(), [r.ref]: r.token }); S.ch = null; toast('Charter request sent'); go('charter/' + r.ref); };
const CHS = { requested: ['Waiting for a price', 'a'], quoted: ['Price ready, waiting for payment', 'a'], paid: ['Slip sent, operator checking', 'a'], confirmed: ['Confirmed', 'g'], declined: ['Declined', 'r'], cancelled: ['Cancelled', 'r'] };
export const acctBox = (a, amount, ref) => h`<div class="acct"><div class="who"><span class="tint">${icon('building')}</span><span>Pay ${a.operator}${amount != null ? h` <span class="mute">${mvr(amount)}</span>` : ''}</span></div><div class="facts"><div><small>Bank</small><b>${a.bank_name}</b></div><div><small>Account name</small><b>${a.account_name}</b></div><div><small>Account number</small><b>${a.account_number}</b></div>${ref && h`<div><small>Write in remarks</small><b>${ref}</b></div>`}</div><button type="button" class="btn sm" data-a="copy:${a.account_number}" style="justify-self:start">Copy account number</button></div>`;
V.charter = async ref => {
  S.chRef = ref; const c = await api('GET', '/charters/' + ref, null, chTokens()[ref]), st = CHS[c.status];
  return h`<div class="wrap page stack narrow"><h1>Charter ${c.ref}</h1><div class="row"><span class="tag ${st[1]}">${st[0]}</span></div>
  <div class="list"><div><b>${c.from} to ${c.to}</b><div class="small">${nice(c.travel_date)}${c.travel_time ? ' at ' + c.travel_time : ''}, ${plural(c.pax, 'passenger')}</div><div class="small mute">${c.boat}, ${c.operator}. Call ${c.operator_phone}</div>${c.note && h`<div class="small mute">${c.note}</div>`}</div></div>
  ${c.status === 'requested' && h`<p class="note">The operator has your request and will reply with a price. Keep this page: it is saved on this device.</p>`}
  ${c.price != null && !['declined', 'cancelled'].includes(c.status) && h`<div class="sum"><div class="tot"><span>Charter price</span><span>${mvr(c.price)}</span></div></div>${c.quote_note && h`<p class="note small">${c.quote_note}</p>`}`}
  ${c.status === 'declined' && h`<p class="note e"><b>The operator cannot take this charter.</b> ${c.quote_note}</p>`}
  ${c.status === 'quoted' && h`<h2>Pay the operator</h2><p>Transfer ${mvr(c.price)} today to this account, then upload the slip. We check the account name, the amount and the date.</p>${acctBox(c.account, c.price, c.ref)}
    <div id="slipbox"><form class="stack" data-f="chSlip">${field({ name: 'reference', label: 'Transfer reference number', maxlength: 60, opt: true, autocomplete: 'off' })}${field({ name: 'receipt', label: 'Transfer slip, photo or PDF', type: 'file', accept: 'image/*,application/pdf' })}<button class="btn go wide">Upload slip and check</button></form></div>`}
  ${c.status === 'paid' && h`<p class="note w">Your slip is with ${c.operator}. They confirm the charter once they see the money.${c.slip_check && !c.slip_check.ok ? ' ' + (c.slip_check.reason || 'Some details on the slip did not match, so a person will check it.') : ''}</p>`}
  ${c.status === 'confirmed' && h`<p class="note"><b>Your charter is confirmed.</b> Call ${c.operator_phone} on the day if you need to reach the boat.</p>`}
  ${['requested', 'quoted'].includes(c.status) && h`<button class="link" data-a="chCancel:${c.ref}" style="justify-self:start">Cancel this request</button>`}</div>`;
};
A.chCancel = async ref => { await api('POST', `/charters/${ref}/cancel`, {}, chTokens()[ref]); toast('Charter cancelled'); go(); };
F.chSlip = async v => { const ref = S.chRef, token = chTokens()[ref], receipt = await readFile(v.receipt, 'The slip');
  const r = await slipFlow($('#slipbox'), () => api('POST', `/charters/${ref}/slip`, { reference: v.reference, receipt }, token), () => api('POST', `/charters/${ref}/slipcheck`, {}, token));
  if (r) $('#slipbox').insertAdjacentHTML('beforeend', h`<button class="btn pri wide" data-go="charter/${ref}">Open my charter</button>`.html); };

// ---- slip upload with a progress bar and the three checks ----
const CHECKS = [['name', 'Account name matches'], ['amount', 'Amount matches'], ['date', 'Paid today']];
export async function slipFlow(box, upload, check) {
  box.innerHTML = h`<div class="progress" role="status" aria-live="polite"><b class="pl">Uploading your slip</b><div class="track"><div class="fill busy"></div></div><ul class="checks">${CHECKS.map(([k, l]) => h`<li class="wait" data-k="${k}">${icon('clock')}<span>${l}</span></li>`)}</ul><p class="small mute pn">Keep this page open. This takes a few seconds.</p></div>`.html;
  const fill = $('.fill', box), label = $('.pl', box); let pct = 4; const to = p => { pct = p; fill.style.width = p + '%'; };
  requestAnimationFrame(() => to(18));
  try { await upload(); } catch (e) { go(null, { keep: true }); throw e; }
  to(38); label.textContent = 'Reading the slip';
  const creep = setInterval(() => to(Math.min(92, pct + (92 - pct) * 0.1)), 350); let r;
  try { r = await check(); } catch { r = { check: { ok: false, skipped: true, reason: 'The slip could not be checked automatically.' } }; } finally { clearInterval(creep); }
  to(100); fill.classList.remove('busy'); const c = r?.check;
  for (const li of box.querySelectorAll('[data-k]')) { const ok = c?.checks?.[li.dataset.k], state = !c?.checks ? 'wait' : ok ? 'ok' : 'no'; li.className = state; li.innerHTML = icon(state === 'ok' ? 'ok' : state === 'no' ? 'bad' : 'clock').html + `<span>${li.textContent}</span>`; }
  label.textContent = c?.ok ? 'Payment matched' : c?.checks ? 'Some details did not match' : 'Slip received';
  $('.pn', box).textContent = c?.ok ? 'Everything on the slip matches. You are confirmed.' : c?.checks ? `The operator will check it by hand.${c.read ? ` We read: ${c.read.name || 'no name'}, ${c.read.currency || ''} ${c.read.amount ?? ''}, ${c.read.date || 'no date'}.` : ''}` : `${c?.reason || 'We could not read it automatically.'} The operator will check it by hand.`;
  return r;
}
