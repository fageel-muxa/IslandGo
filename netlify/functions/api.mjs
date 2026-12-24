import pg from 'pg';
import { pgDb } from '../../server/db-pg.js'; import { makeEnv, setup } from '../../server/env.js'; import { serve } from '../../server/http.js';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 5000, ssl: { rejectUnauthorized: false } });
pool.on('error', e => console.error('pool', e.message));
const db = pgDb(pool), env = makeEnv(process.env); let ready;
export default async (req, context) => {
  try { await (ready ||= setup(pool, db, env)); } catch (e) { ready = null; console.error('setup', e); return Response.json({ error: 'The database is not connected yet. Check DATABASE_URL.' }, { status: 503 }); }
  return serve(db, env, req, context.ip);
};
export const config = { path: '/api/*' };
