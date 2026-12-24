// Runs every minute: releases expired seats, checks transfer deadlines, adds upcoming trips and sends queued email.
import pg from 'pg';
import { pgDb } from '../../server/db-pg.js'; import { makeEnv, setup } from '../../server/env.js'; import { sweep } from '../../server/services.js';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1, idleTimeoutMillis: 5000, ssl: { rejectUnauthorized: false } });
pool.on('error', e => console.error('pool', e.message));
const db = pgDb(pool), env = makeEnv(process.env); let ready;
export default async () => { await (ready ||= setup(pool, db, env).catch(e => { ready = null; throw e; })); console.log(await sweep(db, env)); };
export const config = { schedule: '* * * * *' };
