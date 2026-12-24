// Payment providers. Each has create() and fetch(). fetch() is the only source of truth for "paid".
import { uid } from './lib.js';

// Built-in test gateway: no real money. The customer picks an outcome on a test page.
export const testGateway = {
  name: 'test',
  async create(db, p) { const g = await db.insert('test_gateway', { id: uid('tgw'), payment_id: p.id, amount: p.amount, state: 'pending' }); return { provider_ref: g.id, url: '/#/testpay/' + p.id }; },
  async fetch(db, ref) { const g = await db.one('test_gateway', { id: ref }); return { state: g.state, amount: g.amount, local_id: g.payment_id }; },
};

// Bank of Maldives (BML) Connect. Amounts are in laari. Written from published integration notes;
// run a sandbox payment with your own key before going live.
export function bmlGateway({ apiKey, sandbox, fetchFn = fetch }) {
  const base = sandbox ? 'https://api.uat.merchants.bankofmaldives.com.mv/public/v2' : 'https://api.merchants.bankofmaldives.com.mv/public/v2';
  const call = async (path, opt = {}) => { const r = await fetchFn(base + path, { ...opt, headers: { Authorization: apiKey, Accept: 'application/json', 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(`BML answered ${r.status}`); return r.json(); };
  return {
    name: 'bml',
    async create(db, p) { const r = await call('/transactions', { method: 'POST', body: JSON.stringify({ amount: p.amount, currency: 'MVR', localId: p.id, customerReference: p.ref, redirectUrl: p.returnUrl, webhook: p.returnUrl.split('/#/')[0] + '/api/webhook/bml' }) }); if (!r.id || !/^https:\/\//.test(r.url || '')) throw new Error('BML gave no payment page'); return { provider_ref: r.id, url: r.url }; },
    async fetch(db, ref) { const r = await call('/transactions/' + encodeURIComponent(ref)); return { state: r.state === 'CONFIRMED' ? 'confirmed' : ['CANCELLED', 'FAILED', 'EXPIRED'].includes(r.state) ? 'failed' : 'pending', amount: r.currency === 'MVR' ? r.amount : -1, local_id: r.localId }; },
  };
}
