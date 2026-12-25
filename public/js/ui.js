// Rendering, translation, dates and talking to the server.
import { icon } from './icons.js'; export { icon };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const out = v => v == null || v === false || v === true ? '' : Array.isArray(v) ? v.map(out).join('') : v.html !== undefined ? v.html : esc(v);
export const h = (s, ...v) => ({ html: s.reduce((a, x, i) => a + out(v[i - 1]) + x) }); // every value is escaped unless it came from h``
export const raw = html => ({ html });
export const $ = (q, r = document) => r.querySelector(q);
export const S = { cfg: null, locs: [], user: null, q: { mode: 'one', pax: 1 }, lang: 'en', op: null };
export const store = { get(k) { try { return JSON.parse(localStorage.getItem('kandu.' + k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('kandu.' + k) : localStorage.setItem('kandu.' + k, JSON.stringify(v)); } catch {} } };

// ---- server ----
export const local = globalThis.KANDU_LOCAL; // set only in the browser preview
export async function api(m, p, body, token) {
  let r; if (S.op && p.startsWith('/op/')) p += (p.includes('?') ? '&' : '?') + 'op=' + S.op.id;
  if (local) r = await local(m, p, body, token);
  else { let x; try { x = await fetch('/api' + p, { method: m, headers: { ...(m === 'POST' ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'X-Booking-Token': token } : {}) }, body: m === 'POST' ? JSON.stringify(body || {}) : undefined }); } catch { throw Object.assign(new Error(t('No connection. Check your internet and try again.')), { code: 'net' }); }
    const ct = x.headers.get('content-type') || ''; r = { status: x.status, body: ct.includes('application/json') ? await x.json() : { file: { name: /filename="([^"]+)"/.exec(x.headers.get('content-disposition') || '')?.[1] || 'file', blob: await x.blob() } } }; }
  if (r.status !== 200) throw Object.assign(new Error(r.body.error), r.body);
  return r.body;
}
export const toBlob = f => f.blob || new Blob([f.text != null ? f.text : Uint8Array.from(atob(f.base64), c => c.charCodeAt(0))], { type: f.mime });
export async function saveFile(f) {
  const blob = toBlob(f);
  if (local) { const d = await globalThis.claude?.use?.('downloads'); if (!d) throw new Error('Downloads are not available in this preview.'); try { await d.save({ filename: f.name, data: blob }); } catch { toast('The file was not saved.', true); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const readFile = async (file, label) => { // photos are shrunk before upload
  if (!file || !file.size) throw new Error(label + ' is required.');
  const asUrl = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
  if (file.type.startsWith('image/')) try { const im = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = Object.assign(document.createElement('canvas'), { width: im.width * k, height: im.height * k }); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return { name: file.name.replace(/\.\w+$/, '') + '.jpg', data: c.toDataURL('image/jpeg', .82) }; } catch { throw new Error('This photo could not be read. Use a JPG or PNG.'); }
  if (file.size > 3e6) throw new Error('Keep the file under 3 MB.'); return { name: file.name, data: await asUrl(file) };
};

// ---- dates (always Maldives time) ----
const MV = 5 * 36e5, D3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], M3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mv = iso => new Date(Date.parse(iso) + MV);
export const hm = iso => mv(iso).toISOString().slice(11, 16), day = iso => mv(iso).toISOString().slice(0, 10), localInput = iso => mv(iso).toISOString().slice(0, 16);
export const nice = d => { const x = new Date(d.slice(0, 10) + 'T00:00:00Z'); return `${D3[x.getUTCDay()]} ${x.getUTCDate()} ${M3[x.getUTCMonth()]}`; };
export const niceAt = iso => iso ? `${nice(day(iso))}, ${hm(iso)}` : '';
export const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const mvr = l => 'MVR ' + (l / 100).toLocaleString('en-US', { minimumFractionDigits: l % 100 ? 2 : 0, maximumFractionDigits: 2 });
export const dur = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---- languages: the site is English only for now. The Dhivehi words stay here so a language switch can come back later. ----
const DV = { 'Where are you going?': 'ކޮންތާކަށް ދަނީ؟', 'One way': 'އެއްކޮޅަށް', 'Return': 'ދެކޮޅަށް', 'From': 'ފުރާ ތަން', 'To': 'ދާ ތަން', 'Choose a place': 'ތަނެއް ހޮވާ', 'Departure date': 'ފުރާ ތާރީޚް', 'Return date': 'އެނބުރި އަންނަ ތާރީޚް', 'Passengers': 'ދަތުރުވެރިން', 'Search trips': 'ދަތުރު ހޯދާ', 'Find booking': 'ބުކިންގ ހޯދާ', 'Sign in': 'ލޮގިން', 'Sign out': 'ލޮގްއައުޓް', 'My bookings': 'މަގޭ ބުކިންގްތައް', 'Seats': 'ސީޓުތައް', 'Seat': 'ސީޓު', 'Choose seats': 'ސީޓު ހޮވާ', 'Continue': 'ކުރިއަށް', 'Back': 'ފަހަތަށް', 'Your name': 'ނަން', 'Mobile number': 'މޯބައިލް ނަންބަރު', 'Email address': 'އީމެއިލް', 'Passenger': 'ދަތުރުވެރިޔާ', 'Total': 'ޖުމްލަ', 'Pay': 'ފައިސާ ދައްކާ', 'Ticket': 'ޓިކެޓް', 'Departure': 'ފުރާ ގަޑި', 'Price': 'އަގު', 'Duration': 'ދިގުމިން', 'Available': 'ހުސް', 'Selected': 'ހޮވާފައި', 'Booked': 'ބުކްކޮށްފައި', 'Download ticket': 'ޓިކެޓް ޑައުންލޯޑް', 'Search': 'ހޯދާ' };
export const t = s => S.lang === 'dv' && DV[s] || s;
export const place = l => S.lang === 'dv' && l?.name_dv || l?.name;
export const between = (a, b) => S.lang === 'dv' ? `${place(a)} - ${place(b)}` : `${place(a)} to ${place(b)}`;
export const loc = id => S.locs.find(l => l.id === id);

// ---- feedback and dialogs ----
let tt; export const toast = (m, bad) => { const e = $('#toast'), k = bad === 'warn' ? 'warn' : bad ? 'bad' : 'ok'; e.innerHTML = icon(k === 'warn' ? 'alert' : k).html + '<span></span>'; e.lastChild.textContent = m; e.className = 'on' + (k === 'ok' ? '' : ' ' + k); clearTimeout(tt); tt = setTimeout(() => e.className = '', k === 'ok' ? 3500 : 6500); };
export function sheet(content, onclose) { const d = document.createElement('dialog'); d.innerHTML = content.html; d.addEventListener('close', () => { d.remove(); onclose?.(); }); d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-x]')) d.close(); }); document.body.append(d); d.showModal(); return d; }
export const field = f => f.type === 'check' ? h`<label class="check"><input type="checkbox" name="${f.name}" ${f.value ? raw('checked') : ''}><span>${f.label}</span></label>`
  : h`<label class="field"><span>${f.label}</span>${f.type === 'select' ? h`<select name="${f.name}">${f.options.map(([v, l]) => h`<option value="${v}" ${String(v) === String(f.value) ? raw('selected') : ''}>${l}</option>`)}</select>` : f.type === 'area' ? h`<textarea name="${f.name}" rows="${f.rows || 4}">${f.value}</textarea>` : h`<input name="${f.name}" type="${f.type || 'text'}" value="${f.value ?? ''}" ${raw(['min', 'max', 'step', 'autocomplete', 'inputmode', 'placeholder', 'accept', 'maxlength'].filter(k => f[k] !== undefined).map(k => `${k}="${esc(f[k])}"`).join(' '))} ${f.opt ? '' : raw('required')}>`}${f.help && h`<em>${f.help}</em>`}</label>`;
export const values = form => { const o = {}; for (const e of form.elements) if (e.name) { if (e.type === 'checkbox') o[e.name] = e.checked; else if (e.type === 'radio') { if (e.checked) o[e.name] = e.value; } else if (e.type === 'file') o[e.name] = e.files[0]; else o[e.name] = e.value; } return o; };
// A small form in a dialog. run() receives the values; the dialog closes when it succeeds.
export function ask({ title, note, fields = [], button, danger, run }) {
  return new Promise(res => { let done = false; const d = sheet(h`<form><h2>${title}</h2>${note && h`<p class="mute">${note}</p>`}${fields.map(field)}<p class="note e" hidden></p><div class="row"><button class="btn ${danger ? 'danger' : 'pri'}">${button}</button><button type="button" class="btn" data-x>Close</button></div></form>`, () => res(done));
    $('form', d).addEventListener('submit', async e => { e.preventDefault(); const b = $('button', e.target.querySelector('.row')), er = $('.note.e', d); b.disabled = true; er.hidden = true; try { await run(values(e.target)); done = true; d.close(); } catch (x) { er.textContent = x.message; er.hidden = false; b.disabled = false; } }); });
}

// ---- seat map ----
export const seatMap = (layout, state, { sel = [], act = 'seat', edit = false, all = false } = {}) => h`<div class="hull ${edit ? 'edit' : ''}">${layout.map((r, i) => h`<div class="r">${r.map((s, j) => s == null ? h`<span class="${edit && r.some((x, k) => x && k > j) === false ? 'void' : 'gap'}"></span>` : (st => h`<button type="button" class="seat ${sel.includes(s) ? 'sel' : st}" data-a="${act}:${s}" aria-pressed="${String(sel.includes(s))}" aria-label="Seat ${s}, ${sel.includes(s) ? 'selected' : st === 'held' ? 'being booked by someone else' : st}" ${!edit && !all && st !== 'available' && !sel.includes(s) ? raw('disabled') : ''}>${s}</button>`)(state[s] || 'available'))}</div>`)}</div>`;
export const LOGO_SVG = '<rect width="32" height="32" rx="9" fill="#1d4ed8"/><g class="wake"><path d="M-2 24c1.6 1.1 3.2 1.1 4.8 0s3.2-1.1 4.8 0 3.2 1.1 4.8 0 3.2-1.1 4.8 0 3.2 1.1 4.8 0 3.2-1.1 4.8 0 3.2 1.1 4.8 0 3.2-1.1 4.8 0" fill="none" stroke="#7dd3fc" stroke-width="1.8" stroke-linecap="round"/></g><g class="boat"><path d="M3 12.6h4.2M2 15h2.6" stroke="#7dd3fc" stroke-width="1.5" stroke-linecap="round"/><path d="M10.5 15.9l2.6-4.4h5.4l3.4 4.4z" fill="#fff"/><path d="M13.7 12.6h4.2l2.3 2.9h-8.2z" fill="#0b3b8f"/><path d="M4.6 15.9h18.7l4.7-1.7c-1 3.3-3.4 5.3-6.8 5.7H8.3c-1.6 0-3-1.6-3.7-4z" fill="#fff"/><path d="M6.2 17.7h18.6" stroke="#0ea5e9" stroke-width="1.3"/></g>';
export const LOGO = raw('<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><defs><clipPath id="lgc"><rect width="32" height="32" rx="9"/></clipPath></defs><g clip-path="url(#lgc)">' + LOGO_SVG + '</g></svg>');
