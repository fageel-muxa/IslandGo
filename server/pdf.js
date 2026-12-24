// Writes the ticket PDF directly, one A5 page per ticket, with no outside library.
import { qrMatrix } from './qr.js';
const MAP = { '–': 150, '—': 151, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149 };
const esc = s => [...String(s ?? '')].map(ch => { const c = MAP[ch] ?? ch.codePointAt(0); const x = c > 255 || (c > 126 && c < 145) ? 63 : c; return x === 40 || x === 41 || x === 92 ? '\\' + String.fromCharCode(x) : String.fromCharCode(x); }).join('');
const fit = (s, size, max) => { const w = String(s ?? '').length * 0.56; return Math.min(size, max / Math.max(w, 1)); };
const wrap = (s, n) => { const out = ['']; for (const w of String(s).split(/\s+/)) { if ((out.at(-1) + ' ' + w).length > n) out.push(w); else out[out.length - 1] += (out.at(-1) ? ' ' : '') + w; } return out; };
function page(t) {
  const W = 420, H = 595; let o = '';
  const rect = (x, y, w, h, c) => o += `${c} rg ${x} ${H - y - h} ${w} ${h} re f\n`;
  const text = (x, y, s, size, bold, c = '0.04 0.13 0.25', max = W - x - 28) => o += `BT /F${bold ? 2 : 1} ${fit(s, size, max).toFixed(2)} Tf ${c} rg ${x} ${H - y} Td (${esc(s)}) Tj ET\n`;
  const lab = '0.33 0.42 0.52';
  rect(0, 0, W, 84, '0.04 0.13 0.25'); rect(0, 84, W, 5, '0.09 0.71 0.69');
  text(28, 38, t.site, 20, true, '1 1 1'); text(28, 60, 'Boarding ticket', 12, false, '0.75 0.93 0.93');
  text(262, 38, t.ref, 20, true, '1 1 1'); text(262, 60, 'Booking reference', 10, false, '0.75 0.93 0.93');
  text(28, 118, t.from, 19, true, undefined, 364); text(28, 141, 'to ' + t.to, 19, true, undefined, 364);
  text(28, 160, `${t.operator}, ${t.boat}`, 11, false, lab);
  const f = (x, y, l, v, s = 14, max = 170) => { text(x, y, l, 9, false, lab); text(x, y + 17, v, s, true, undefined, max); };
  f(28, 186, 'Passenger', t.passenger, 15, 220); f(28, 226, 'Travel date', t.date);
  f(28, 266, 'Be at the jetty by', t.report, 18, 100); f(140, 266, 'Departs', t.departs, 18, 100);
  f(28, 310, 'Boarding point', t.boarding, 12, 220); f(28, 348, 'Operator contact', t.contact, 12, 220);
  rect(262, 178, 130, 62, '0.88 0.96 0.96'); text(276, 196, 'Seat', 10, false, lab); text(276, 230, t.seat, 32, true, undefined, 100);
  const m = qrMatrix(t.qr), s = 130 / 29;
  m.forEach((r, i) => r.forEach((v, j) => { if (v) o += `0 0 0 rg ${(262 + j * s).toFixed(2)} ${(H - 256 - (i + 1) * s).toFixed(2)} ${(s + .05).toFixed(2)} ${(s + .05).toFixed(2)} re f\n`; }));
  text(262, 402, t.code, 12, true);
  rect(28, 420, 364, 1, '0.8 0.86 0.9');
  let y = 440; for (const line of wrap(t.terms, 78).slice(0, 7)) { text(28, y, line, 9, false, lab); y += 13; }
  text(28, 566, 'Times are Maldives local time. Show this ticket and an ID card when boarding.', 9, false, lab);
  if (t.demo) text(28, 550, 'DEMO TICKET. Not valid for travel.', 11, true, '0.75 0.15 0.1');
  return o;
}
export function ticketPdf(tickets) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const kids = [];
  for (const t of tickets) { const s = page(t); objs.push(`<< /Length ${s.length} >>\nstream\n${s}endstream`); objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 595] /Contents ${objs.length} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`); kids.push(`${objs.length} 0 R`); }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((b, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return btoa(out); // base64
}
