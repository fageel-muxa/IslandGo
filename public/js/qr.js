// QR code, version 3, error correction M, byte mode (up to 42 bytes). Tickets always fit.
const EXP = [], LOG = []; { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 285; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > 42) throw new Error('QR text too long');
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map(b => b.toString(2).padStart(8, '0')).join('') + '0000';
  while (bits.length % 8) bits += '0';
  const data = bits.match(/.{8}/g).map(b => parseInt(b, 2));
  for (let i = 0; data.length < 44; i++) data.push(i % 2 ? 17 : 236);
  let gen = [1];
  for (let i = 0; i < 26; i++) { const n = Array(gen.length + 1).fill(0); gen.forEach((g, j) => { n[j] ^= g; n[j + 1] ^= mul(g, EXP[i]); }); gen = n; }
  const rem = [...data, ...Array(26).fill(0)];
  for (let i = 0; i < 44; i++) { const f = rem[i]; if (f) gen.forEach((g, j) => rem[i + j] ^= mul(g, f)); }
  const code = [...data, ...rem.slice(44)].map(b => b.toString(2).padStart(8, '0')).join('') + '0000000';
  const N = 29, m = Array.from({ length: N }, () => Array(N).fill(null));
  const finder = (r, c) => { for (let i = -1; i < 8; i++) for (let j = -1; j < 8; j++) if (m[r + i]?.[c + j] !== undefined) m[r + i][c + j] = i >= 0 && i < 7 && j >= 0 && j < 7 && (i % 6 === 0 || j % 6 === 0 || (i > 1 && i < 5 && j > 1 && j < 5)) ? 1 : 0; };
  finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
  for (let i = 8; i < N - 8; i++) m[6][i] = m[i][6] = i % 2 ? 0 : 1;
  for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) m[22 + i][22 + j] = Math.max(Math.abs(i), Math.abs(j)) === 1 ? 0 : 1;
  const fmt = '101010000010010'; // level M, mask 0
  for (let i = 0; i < 15; i++) {
    const b = +fmt[i];
    if (i < 6) m[8][i] = b; else if (i === 6) m[8][7] = b; else if (i === 7) m[8][8] = b; else if (i === 8) m[7][8] = b; else m[14 - i][8] = b;
    if (i < 7) m[N - 1 - i][8] = b; else m[8][N - 15 + i] = b;
  }
  m[N - 8][8] = 1;
  let k = 0, up = true;
  for (let c = N - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let i = 0; i < N; i++) { const r = up ? N - 1 - i : i; for (const cc of [c, c - 1]) if (m[r][cc] === null) m[r][cc] = +code[k++] ^ ((r + cc) % 2 === 0 ? 1 : 0); }
    up = !up;
  }
  return m;
}
export function qrSvg(text) {
  const m = qrMatrix(text); let d = '';
  m.forEach((row, r) => row.forEach((v, c) => { if (v) d += `M${c + 4} ${r + 4}h1v1h-1z`; }));
  return `<svg viewBox="0 0 37 37" shape-rendering="crispEdges" role="img" aria-label="Ticket QR code"><path fill="#fff" d="M0 0h37v37H0z"/><path fill="#000" d="${d}"/></svg>`;
}
