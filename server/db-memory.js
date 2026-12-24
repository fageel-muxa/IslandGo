// In-memory store used by the browser preview. Same interface as db-pg.js, including the
// rule that one seat can't be reserved twice on overlapping parts of a trip.
export function memoryDb(initial, onChange) {
  const T = initial || {};
  const tab = n => T[n] || (T[n] = []);
  const test = (v, c) => {
    if (c === null || c === undefined) return v == null;
    if (Array.isArray(c)) return c.includes(v);
    if (typeof c === 'object') return Object.entries(c).every(([op, x]) => op === 'ne' ? (x === null ? v != null : v !== x) : v == null ? false : op === 'gt' ? v > x : op === 'gte' ? v >= x : op === 'lt' ? v < x : op === 'lte' ? v <= x : false);
    return v === c;
  };
  const match = w => r => Object.entries(w).every(([k, c]) => test(r[k], c));
  const guard = (t, row, self) => {
    const clash = (cond) => { if (cond) throw Object.assign(new Error('conflict in ' + t), { code: t === 'seat_reservations' ? '23P01' : '23505' }); };
    const rows = tab(t).filter(r => r !== self);
    if (t === 'seat_reservations') clash(rows.some(r => r.trip_id === row.trip_id && r.seat === row.seat && r.from_seg < row.to_seg && row.from_seg < r.to_seg));
    if (t === 'users') clash(rows.some(r => r.email === row.email));
    if (t === 'bookings') clash(rows.some(r => r.ref === row.ref));
    if (t === 'trips' && row.schedule_id) clash(rows.some(r => r.schedule_id === row.schedule_id && r.service_date === row.service_date));
    if (t === 'tickets') clash(rows.some(r => r.code === row.code || (r.leg_id === row.leg_id && r.passenger_id === row.passenger_id)));
  };
  let queue = Promise.resolve();
  const make = undo => {
    const api = {
      async find(t, w = {}, o = {}) {
        let r = tab(t).filter(match(w));
        for (const [c, dir] of [...(o.order || [])].reverse()) r = [...r].sort((a, b) => (a[c] === b[c] ? 0 : (a[c] ?? '') < (b[c] ?? '') ? -1 : 1) * (dir === 'desc' ? -1 : 1));
        if (o.limit) r = r.slice(0, o.limit);
        return structuredClone(r);
      },
      async one(t, w) { return structuredClone(tab(t).find(match(w))) || null; },
      async insert(t, row) { guard(t, row); const r = structuredClone(row); tab(t).push(r); undo?.push(() => tab(t).splice(tab(t).indexOf(r), 1)); if (!undo) onChange?.(T); return structuredClone(r); },
      async insertMany(t, rows) { for (const r of rows) await api.insert(t, r); },
      async update(t, w, p) { const rs = tab(t).filter(match(w)); for (const r of rs) { const next = { ...r, ...structuredClone(p) }; guard(t, next, r); const old = { ...r }; Object.assign(r, next); undo?.push(() => { for (const k in r) delete r[k]; Object.assign(r, old); }); } if (!undo && rs.length) onChange?.(T); return rs.length; },
      async remove(t, w) { const rs = tab(t).filter(match(w)); if (rs.length) { const before = tab(t); T[t] = before.filter(r => !rs.includes(r)); undo?.push(() => { T[t] = before; }); if (!undo) onChange?.(T); } return rs.length; },
      lock(t, id) { return api.one(t, { id }); },
      tx(fn) {
        if (undo) return fn(api);
        const run = queue.then(async () => { const u = []; try { const r = await fn(make(u)); onChange?.(T); return r; } catch (e) { u.reverse().forEach(f => f()); throw e; } });
        queue = run.catch(() => {}); return run;
      },
    };
    return api;
  };
  return make(null);
}
