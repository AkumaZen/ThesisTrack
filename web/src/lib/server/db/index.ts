// Mirrors app/db.py: same DATABASE_URL convention ("postgres://" or "postgresql://"). One database
// for the whole app: thesis tables in `public`, the valuation tools' tables in
// the `valuation` schema (valuationSchema.ts).
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { env } from '$env/dynamic/private';
import { building } from '$app/environment';
import * as schema from './schema';
import * as valuationSchema from './valuationSchema';

const connectionString = env.DATABASE_URL;
// `vite build` imports server modules to analyse them, possibly with no database around. The
// client connects lazily, so skipping the check while building is safe.
if (!building && !connectionString) throw new Error('DATABASE_URL is not set');

// Production is one long-running Node process on the VPS talking straight to its own Postgres
// container (deploy/docker-compose.prod.yml): a small persistent pool with prepared statements.
// (Neon's transaction pooler needed prepared statements off; there is no pooler any more.)
const client = postgres(connectionString ?? '', {
	max: Number(env.DATABASE_POOL_MAX) || 10,
	idle_timeout: 30,
	max_lifetime: 10 * 60,
	connect_timeout: 15,
	ssl: connectionString?.includes('sslmode=require') ? 'require' : undefined,
	onnotice: () => {}
});
export const db = drizzle(client, { schema: { ...schema, ...valuationSchema } });
