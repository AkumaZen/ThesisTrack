// Database roles and their limits. Runs as the owner (the migration role) after every migration
// run, so new tables are always covered. Idempotent.
//
//   thesis           owner: creates and changes the schema (migrations only)
//   thesis_app       the web app and the concall service: read and write rows, no schema changes
//   thesis_readonly  reports, ad-hoc queries, future backups: read only
//
// Passwords come from APP_DB_PASSWORD and READONLY_DB_PASSWORD (hex only, so they are safe to put
// in a role statement and in a connection URL). READONLY_DB_PASSWORD is optional.
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
const appPassword = process.env.APP_DB_PASSWORD;
const readonlyPassword = process.env.READONLY_DB_PASSWORD;
const hex = /^[0-9a-f]{32,128}$/;
if (!url) throw new Error('DATABASE_URL is not set');
if (!appPassword || !hex.test(appPassword)) throw new Error('APP_DB_PASSWORD must be 32 to 128 lowercase hex characters');
if (readonlyPassword && !hex.test(readonlyPassword)) throw new Error('READONLY_DB_PASSWORD must be 32 to 128 lowercase hex characters');

const SCHEMAS = ['public', 'valuation'];
const sql = postgres(url, { max: 1, onnotice: () => {} });

async function ensureRole(name, password) {
	const [exists] = await sql`select 1 from pg_roles where rolname = ${name}`;
	// Validated hex above, so inlining the password literal is safe.
	await sql.unsafe(`${exists ? 'alter' : 'create'} role ${name} with login password '${password}' nosuperuser nocreatedb nocreaterole noinherit`);
}

try {
	const [{ owner, db }] = await sql`select current_user as owner, current_database() as db`;
	await sql`create extension if not exists pg_stat_statements`.catch(() => {
		console.warn('pg_stat_statements is not preloaded; skipped (set shared_preload_libraries).');
	});

	await ensureRole('thesis_app', appPassword);
	await sql.unsafe(`grant connect on database ${db} to thesis_app`);
	// Long jobs (price refresh, breadth backfill) stay well under two minutes per statement.
	await sql.unsafe(`alter role thesis_app set statement_timeout = '120s'`);
	await sql.unsafe(`alter role thesis_app set idle_in_transaction_session_timeout = '60s'`);
	await sql.unsafe(`alter role thesis_app set lock_timeout = '15s'`);
	for (const schema of SCHEMAS) {
		await sql.unsafe(`grant usage on schema ${schema} to thesis_app`);
		await sql.unsafe(`grant select, insert, update, delete on all tables in schema ${schema} to thesis_app`);
		await sql.unsafe(`grant usage, select, update on all sequences in schema ${schema} to thesis_app`);
		await sql.unsafe(`grant execute on all functions in schema ${schema} to thesis_app`);
		await sql.unsafe(`alter default privileges for role ${owner} in schema ${schema} grant select, insert, update, delete on tables to thesis_app`);
		await sql.unsafe(`alter default privileges for role ${owner} in schema ${schema} grant usage, select, update on sequences to thesis_app`);
		await sql.unsafe(`alter default privileges for role ${owner} in schema ${schema} grant execute on functions to thesis_app`);
	}
	// The migration record belongs to the migration role alone.
	await sql`revoke insert, update, delete, truncate on public.schema_migrations from thesis_app`.catch(() => {});

	if (readonlyPassword) {
		await ensureRole('thesis_readonly', readonlyPassword);
		await sql.unsafe(`grant connect on database ${db} to thesis_readonly`);
		await sql.unsafe(`grant pg_read_all_stats to thesis_readonly`);
		await sql.unsafe(`alter role thesis_readonly set default_transaction_read_only = on`);
		await sql.unsafe(`alter role thesis_readonly set statement_timeout = '300s'`);
		for (const schema of SCHEMAS) {
			await sql.unsafe(`grant usage on schema ${schema} to thesis_readonly`);
			await sql.unsafe(`grant select on all tables in schema ${schema} to thesis_readonly`);
			await sql.unsafe(`alter default privileges for role ${owner} in schema ${schema} grant select on tables to thesis_readonly`);
		}
	}

	// Nobody but the owner creates objects in these schemas.
	for (const schema of SCHEMAS) await sql.unsafe(`revoke create on schema ${schema} from public`);
	console.log(`Roles ready: thesis_app${readonlyPassword ? ', thesis_readonly' : ''} (owner ${owner}).`);
} catch (error) {
	console.error(`Role setup failed: ${error instanceof Error ? error.message : error}`);
	process.exitCode = 1;
} finally {
	await sql.end({ timeout: 5 });
}
