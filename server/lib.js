// Small shared helpers. Runs unchanged in Node, Netlify Functions and the browser preview.
export const clock = { offsetMs: 0 };
export const nowMs = () => Date.now() + clock.offsetMs;
export const nowIso = () => new Date(nowMs()).toISOString();
export const addMin = (iso, m) => new Date(Date.parse(iso) + m * 60000).toISOString();

export class AppError extends Error {
  constructor(status, message, code, extra) { super(message); this.status = status; this.code = code || 'error'; this.extra = extra; }
}
export const fail = (status, message, code, extra) => { throw new AppError(status, message, code, extra); };

// ---- Maldives time (UTC+5, no daylight saving) ----
const MV = 5 * 3600 * 1000;
export const mvDate = iso => new Date(Date.parse(iso) + MV).toISOString().slice(0, 10);
export const mvTime = iso => new Date(Date.parse(iso) + MV).toISOString().slice(11, 16);
export const mvIso = (date, time) => new Date(`${date}T${time}:00+05:00`).toISOString();
export const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const weekday = date => new Date(date + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
export const niceDate = iso => {
  const d = new Date(Date.parse(iso) + MV);
  return `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getUTCDay()]} ${d.getUTCDate()} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
export const mvr = laari => 'MVR ' + (laari / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---- randomness and hashing (WebCrypto) ----
const C = globalThis.crypto;
const ALPHA = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O/1/I/L
export const randCode = n => { let s = ''; while (s.length < n) for (const b of C.getRandomValues(new Uint8Array(n * 2))) if (b < 248 && s.length < n) s += ALPHA[b % 31]; return s; };
export const uid = p => `${p}_${randCode(14).toLowerCase()}`;
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const randToken = () => hex(C.getRandomValues(new Uint8Array(24)));
export const sha256 = async s => hex(await C.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function pbkdf2(pw, saltHex, iter) {
  const key = await C.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
  return hex(await C.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt, iterations: iter }, key, 256));
}
const ITER = 210000;
export const hashPassword = async pw => { const salt = randToken().slice(0, 32); return `p2$${ITER}$${salt}$${await pbkdf2(pw, salt, ITER)}`; };
export const safeEq = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
export const checkPassword = async (pw, stored) => { const [, it, salt, h] = String(stored).split('$'); return !!h && safeEq(await pbkdf2(pw, salt, +it), h); };

// ---- input checks ----
export const str = (v, label, { min = 1, max = 200, opt = false } = {}) => {
  v = v == null ? '' : String(v).trim();
  if (!v && opt) return '';
  if (v.length < min) fail(400, `${label} is required.`, 'invalid');
  if (v.length > max) fail(400, `${label} is too long.`, 'invalid');
  return v;
};
export const email = v => { v = str(v, 'Email address', { max: 120 }).toLowerCase(); if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v)) fail(400, 'Enter a valid email address.', 'invalid'); return v; };
export const phone = v => { v = str(v, 'Mobile number', { max: 20 }).replace(/[\s-]/g, ''); if (!/^\+?\d{7,15}$/.test(v)) fail(400, 'Enter a valid mobile number, for example 7771234.', 'invalid'); return v; };
export const int = (v, label, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label} must be a whole number from ${min} to ${max}.`, 'invalid'); return n; };
export const oneOf = (v, label, list) => { if (!list.includes(v)) fail(400, `${label} is not valid.`, 'invalid'); return v; };
export const dateStr = (v, label = 'Date') => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '') || isNaN(Date.parse(v)) || new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) !== v) fail(400, `${label} is not a valid date.`, 'invalid'); return v; };
export const timeStr = (v, label = 'Time') => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '')) fail(400, `${label} must look like 08:30.`, 'invalid'); return v; };
export const personName = v => { v = str(v, 'Passenger name', { min: 2, max: 60 }); if (!/^[\p{Script=Latin}\p{M} .'’-]+$/u.test(v)) fail(400, 'Write each passenger name in English letters, as on their ID card.', 'invalid'); return v; };

export function csv(rows) {
  const cell = v => { v = v == null ? '' : String(v); if (/^[=+\-@\t]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n');
}
