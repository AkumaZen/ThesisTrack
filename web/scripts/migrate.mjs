// Applies the SQL migrations in web/drizzle/ that the database has not seen yet, in file order,
// each in its own transaction, and records them in public.schema_migrations (name + checksum).
// Production runs it as the `migrate` service before the new app starts (deploy/deploy.sh); CI
// and local runs use it on a fresh database.
//
//   node scripts/migrate.mjs                    apply pending migrations
//   node scripts/migrate.mjs --status           list applied and pending, change nothing
//   node scripts/migrate.mjs --baseline 0037    record 0000..0037 as applied without running them
//                                               (only for a database restored from a dump that
//                                               already has them, before anything was recorded)
//
// Safety rules:
// - An empty database (no public.users) is only migrated from scratch with MIGRATE_ALLOW_EMPTY=1.
//   Production must never silently start empty: that means the data was not restored or the volume
//   was lost, and creating a fresh schema there would make the restore collide later.
// - A database that has tables but no migration records refuses until it is baselined.
// - A recorded migration whose file changed fails the run: never edit an applied migration.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const directory = fileURLToPath(new URL('../drizzle/', import.meta.url));
const args = process.argv.slice(2);
const statusOnly = args.includes('--status');
const baselineIndex = args.indexOf('--baseline');
const baseline = baselineIndex >= 0 ? args[baselineIndex + 1] : null;
if (baselineIndex >= 0 && !/^\d{4}$/.test(baseline ?? '')) {
	console.error('--baseline needs a four-digit migration number, for example --baseline 0037');
	process.exit(2);
}

const url = process.env.DATABASE_URL;
if (!url) {
	console.error('DATABASE_URL is not set');
	process.exit(2);
}

const files = (await readdir(directory)).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
// Checksums ignore line endings, so a Windows checkout and the Linux image agree.
const migrations = await Promise.all(
	files.map(async (name) => {
		const text = (await readFile(directory + name, 'utf8')).replace(/\r\n/g, '\n');
		return { name, text, checksum: createHash('sha256').update(text).digest('hex') };
	})
);

const sql = postgres(url, {
	max: 1,
	connect_timeout: 15,
	ssl: url.includes('sslmode=require') ? 'require' : undefined,
	onnotice: () => {}
});

try {
	// One runner at a time, even if two deploys overlap.
	await sql`select pg_advisory_lock(hashtext('thesistrack.schema_migrations'))`;
	const [{ tracked }] = await sql`select to_regclass('public.schema_migrations') is not null as tracked`;
	const [{ populated }] = await sql`select to_regclass('public.users') is not null as populated`;

	if (!tracked && !statusOnly) {
		if (populated && !baseline) {
			throw new Error(
				'The database has tables but no migration records. Run once with --baseline NNNN, where NNNN is the last migration it already has.'
			);
		}
		if (!populated && process.env.MIGRATE_ALLOW_EMPTY !== '1') {
			throw new Error(
				'The database is empty. Restore the data first (deploy/scripts/restore-from-neon.sh), or set MIGRATE_ALLOW_EMPTY=1 to build a fresh schema on purpose.'
			);
		}
		await sql`create table public.schema_migrations (
			name text primary key,
			checksum text not null,
			applied_at timestamptz not null default now(),
			baseline boolean not null default false
		)`;
	}

	const applied = tracked || !statusOnly ? await sql`select name, checksum from public.schema_migrations` : [];
	const known = new Map(applied.map((row) => [row.name, row.checksum]));

	if (baseline) {
		if (known.size) throw new Error('--baseline is only for a database with no migration records yet.');
		const upTo = migrations.filter((m) => m.name.slice(0, 4) <= baseline);
		if (!upTo.length) throw new Error(`No migration files up to ${baseline}.`);
		await sql.begin(async (tx) => {
			for (const m of upTo) {
				await tx`insert into public.schema_migrations (name, checksum, baseline) values (${m.name}, ${m.checksum}, true)`;
				known.set(m.name, m.checksum);
			}
		});
		console.log(`Baselined ${upTo.length} migrations through ${upTo.at(-1).name} (recorded, not run).`);
	}

	const changed = migrations.filter((m) => known.has(m.name) && known.get(m.name) !== m.checksum);
	if (changed.length) {
		throw new Error(`Applied migrations were edited: ${changed.map((m) => m.name).join(', ')}. Never edit an applied migration; add a new one.`);
	}

	const pending = migrations.filter((m) => !known.has(m.name));
	if (statusOnly) {
		console.log(`Applied: ${known.size}. Pending: ${pending.length ? pending.map((m) => m.name).join(', ') : 'none'}.`);
	} else {
		for (const m of pending) {
			const started = Date.now();
			await sql.begin(async (tx) => {
				// Wait at most 10 s for a lock the running app holds, instead of queueing every query behind us.
				await tx`set local lock_timeout = '10s'`;
				await tx.unsafe(m.text);
				await tx`insert into public.schema_migrations (name, checksum) values (${m.name}, ${m.checksum})`;
			});
			console.log(`Applied ${m.name} in ${Date.now() - started} ms`);
		}
		console.log(pending.length ? `Done: ${pending.length} migration(s) applied.` : 'Database is up to date.');
	}
} catch (error) {
	console.error(`Migration failed: ${error instanceof Error ? error.message : error}`);
	process.exitCode = 1;
} finally {
	await sql.end({ timeout: 5 });
}
