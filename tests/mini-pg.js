import net from 'node:net';
const DEC = { 16: v => v === 't', 23: Number, 20: Number, 21: Number, 3802: JSON.parse, 114: JSON.parse, 1184: v => new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')) };
const arr = a => '{' + a.map(x => '"' + String(x).replace(/(["\\])/g, '\\$1') + '"').join(',') + '}';
function connect(o) { return new Promise((ok, no) => {
  const s = net.connect(o); let buf = Buffer.alloc(0), cur = null, q = [];
  const msg = (t, ...p) => { const b = Buffer.concat(p.map(x => typeof x === 'string' ? Buffer.from(x + '\0') : x)); const h = Buffer.alloc(t ? 5 : 4); if (t) h.write(t); h.writeInt32BE(b.length + 4, t ? 1 : 0); return Buffer.concat([h, b]); };
  const i16 = n => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; }, i32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
  const v = i32(196608); s.write(msg('', v, 'user', o.user, 'database', o.database, Buffer.from([0])));
  const c = { query(text, a) { return new Promise((res, rej) => { q.push({ text, a, res, rej, rows: [], n: 0 }); next(); }); }, end: () => s.end() };
  const next = () => { if (cur || !q.length || !c.ready) return; cur = q.shift(); if (!cur.a?.length) return s.write(msg('Q', cur.text)); const vals = cur.a.map(x => x === null || x === undefined ? i32(-1) : (b => Buffer.concat([i32(b.length), b]))(Buffer.from(Array.isArray(x) ? arr(x) : String(x)))); s.write(Buffer.concat([msg('P', '', cur.text, i16(0)), msg('B', '', '', i16(0), i16(vals.length), ...vals, i16(0)), msg('D', Buffer.from('P'), ''), msg('E', '', i32(0)), msg('S')])); };
  s.on('error', no); s.on('data', d => { buf = Buffer.concat([buf, d]); while (buf.length >= 5) { const len = buf.readInt32BE(1); if (buf.length < len + 1) break; const t = String.fromCharCode(buf[0]), b = buf.subarray(5, len + 1); buf = buf.subarray(len + 1);
    if (t === 'T') { let p = 2; cur.cols = []; for (let i = b.readInt16BE(0); i--;) { const e = b.indexOf(0, p); cur.cols.push([b.toString('utf8', p, e), b.readInt32BE(e + 7)]); p = e + 19; } }
    else if (t === 'D') { let p = 2; const r = {}; for (const [n, oid] of cur.cols) { const l = b.readInt32BE(p); p += 4; if (l < 0) r[n] = null; else { const x = b.toString('utf8', p, p + l); p += l; r[n] = DEC[oid] ? DEC[oid](x) : x; } } cur.rows.push(r); }
    else if (t === 'C') cur.n = +(b.toString().match(/(\d+)\0$/)?.[1] || 0);
    else if (t === 'E') { const f = {}; for (const x of b.toString().split('\0')) f[x[0]] = x.slice(1); const e = Object.assign(new Error(f.M), { code: f.C, constraint: f.n }); if (cur) cur.err = e; else no(e); }
    else if (t === 'Z') { if (!c.ready) { c.ready = true; ok(c); } if (cur) { const x = cur; cur = null; x.err ? x.rej(x.err) : x.res({ rows: x.rows, rowCount: x.n }); } next(); } } });
}); }
export class Pool { constructor(o) { this.o = o; this.free = []; this.wait = []; this.n = 0; }
  async connect() { let c = this.free.pop(); if (!c) { if (this.n >= 15) c = await new Promise(r => this.wait.push(r)); else { this.n++; c = await connect(this.o); } } c.release = () => { const w = this.wait.shift(); w ? w(c) : this.free.push(c); }; return c; }
  async query(t, a) { const c = await this.connect(); try { return await c.query(t, a); } finally { c.release(); } } async end() { this.free.forEach(c => c.end()); } }
