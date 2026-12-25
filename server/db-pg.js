// PostgreSQL store (Supabase in production). `pool` is a pg Pool or anything with the same connect/query shape.
const JSON_COLS = { settings: ['value'], boats: ['layout', 'blocked', 'agents'], payments: ['slip_check'], charters: ['slip_check'], trips: ['layout', 'blocked', 'fares'], schedules: ['days'], booking_legs: ['seats'], trip_changes: ['payload', 'affected'], audit_log: ['before', 'after'], bookings: ['terms'] };
const id = s => { if (!/^[a-z_]+$/.test(s)) throw new Error('Bad identifier ' + s); return `"${s}"`; };
const norm = r => { for (const k in r) if (r[k] instanceof Date) r[k] = r[k].toISOString(); return r; };
const enc = (t, k, v) => v === undefined ? null : v !== null && JSON_COLS[t]?.includes(k) ? JSON.stringify(v) : v;
export function pgDb(pool) {
  const make = (q, inTx) => {
    const where = (w, args) => {
      const parts = Object.entries(w).map(([k, c]) => {
        if (c === null || c === undefined) return `${id(k)} is null`;
        if (Array.isArray(c)) { args.push(c); return `${id(k)} = any($${args.length})`; }
        if (typeof c === 'object') return Object.entries(c).map(([op, x]) => { if (op === 'ne' && x === null) return `${id(k)} is not null`; args.push(x); return `${id(k)} ${{ ne: 'is distinct from', gt: '>', gte: '>=', lt: '<', lte: '<=' }[op]} $${args.length}`; }).join(' and ');
        args.push(c); return `${id(k)} = $${args.length}`;
      });
      return parts.length ? ' where ' + parts.join(' and ') : '';
    };
    const api = {
      async find(t, w = {}, o = {}) { const a = []; let s = `select * from ${id(t)}${where(w, a)}`; if (o.order) s += ' order by ' + o.order.map(([c, d]) => `${id(c)} ${d === 'desc' ? 'desc' : 'asc'}`).join(', '); if (o.limit) s += ` limit ${o.limit | 0}`; return (await q(s, a)).rows.map(norm); },
      async one(t, w) { return (await api.find(t, w, { limit: 1 }))[0] || null; },
      async insert(t, row) { const ks = Object.keys(row).filter(k => row[k] !== undefined); const a = ks.map(k => enc(t, k, row[k])); return norm((await q(`insert into ${id(t)} (${ks.map(id)}) values (${ks.map((_, i) => '$' + (i + 1))}) returning *`, a)).rows[0]); },
      async insertMany(t, rows) { if (!rows.length) return; const ks = Object.keys(rows[0]), a = []; await q(`insert into ${id(t)} (${ks.map(id)}) values ${rows.map(r => '(' + ks.map(k => '$' + a.push(enc(t, k, r[k]))) + ')')}`, a); },
      async update(t, w, p) { const ks = Object.keys(p); const a = ks.map(k => enc(t, k, p[k])); const set = ks.map((k, i) => `${id(k)} = $${i + 1}`).join(', '); return (await q(`update ${id(t)} set ${set}${where(w, a)}`, a)).rowCount; },
      async remove(t, w) { const a = []; return (await q(`delete from ${id(t)}${where(w, a)}`, a)).rowCount; },
      async lock(t, key) { return norm((await q(`select * from ${id(t)} where id = $1 for update`, [key])).rows[0] || null); },
      async tx(fn) {
        if (inTx) return fn(api);
        const c = await pool.connect();
        try { await c.query('begin'); const r = await fn(make((s, a) => c.query(s, a), true)); await c.query('commit'); return r; }
        catch (e) { try { await c.query('rollback'); } catch {} throw e; } finally { c.release(); }
      },
      raw: q,
    };
    return api;
  };
  return make((s, a) => pool.query(s, a), false);
}
