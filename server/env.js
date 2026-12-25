// Builds the environment (payments, email, demo switch) from server settings. Shared by local and Netlify.
import { testGateway, bmlGateway } from './gateways.js';
import { seed, demoBookings } from './seed.js';
import { SCHEMA, MIGRATIONS } from './schema.js';
import { slipReader } from './slip.js';
export function makeEnv(v) {
  const env = { demo: v.DEMO_MODE === '1', baseUrl: (v.SITE_URL || v.URL || 'http://localhost:8080').replace(/\/$/, ''), salt: v.APP_SECRET || '', testGateway, admin: { email: v.ADMIN_EMAIL, password: v.ADMIN_PASSWORD } };
  if (env.demo) env.demoBookings = demoBookings;
  env.gateway = v.BML_API_KEY ? bmlGateway({ apiKey: v.BML_API_KEY, sandbox: v.BML_MODE !== 'live' }) : testGateway;
  if (v.RESEND_API_KEY && v.MAIL_FROM) env.sendMail = async m => { const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + v.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': m.key }, body: JSON.stringify({ from: v.MAIL_FROM, to: [m.to], subject: m.subject, text: m.text, attachments: m.attachments }), signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('Email service answered ' + r.status); };
  if (v.ANTHROPIC_API_KEY) env.readSlip = slipReader(v.ANTHROPIC_API_KEY, v.SLIP_MODEL);
  return env;
}
export async function setup(pool, db, env) { // creates tables and first-run data once, even if two servers start together
  const c = await pool.connect();
  try { await c.query('begin'); await c.query('select pg_advisory_xact_lock(7420011)'); const { rows } = await c.query("select to_regclass('public.audit_log') is not null as ok"); if (!rows[0].ok) await c.query(SCHEMA); await c.query(MIGRATIONS); await c.query('commit'); }
  catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  await seed(db, env);
}
