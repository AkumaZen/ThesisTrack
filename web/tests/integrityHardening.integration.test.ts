// DB-backed checks of migration 0038 (integrity hardening) and of the role setup in
// scripts/db-roles.mjs. Seeds its own rows and removes them.
import { afterAll, describe, expect, it } from 'vitest';
import { eq, inArray, sql } from 'drizzle-orm';
import { db } from '../src/lib/server/db';
import { users } from '../src/lib/server/db/schema';
import { watchlists } from '../src/lib/server/db/valuationSchema';
import { dbReachable } from './dbReachable';

const dbUp = await dbReachable();
const RUN = Date.now();
const listIds: number[] = [];
let userId = 0;

const rows = async <T>(query: ReturnType<typeof sql>) => (await db.execute(query)) as unknown as T[];

describe.skipIf(!dbUp)('schema integrity (migration 0038)', () => {
	afterAll(async () => {
		if (listIds.length) await db.delete(watchlists).where(inArray(watchlists.id, listIds));
		if (userId) await db.delete(users).where(eq(users.id, userId));
	});

	it('every table has created_at and updated_at', async () => {
		const missing = await rows<{ t: string }>(sql`
			select n.nspname || '.' || c.relname as t
			from pg_class c join pg_namespace n on n.oid = c.relnamespace
			where c.relkind = 'r' and n.nspname in ('public', 'valuation') and c.relname <> 'schema_migrations'
			  and (not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'created_at' and not a.attisdropped)
			    or not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'updated_at' and not a.attisdropped))`);
		expect(missing.map((r) => r.t)).toEqual([]);
	});

	it('every foreign key has an index on its leading column', async () => {
		const unindexed = await rows<{ fk: string }>(sql`
			select k.conrelid::regclass::text || ' ' || k.conname as fk
			from pg_constraint k join pg_namespace n on n.oid = k.connamespace
			where k.contype = 'f' and n.nspname in ('public', 'valuation')
			  and not exists (select 1 from pg_index i where i.indrelid = k.conrelid and (i.indkey::int2[])[0] = k.conkey[1])`);
		expect(unindexed.map((r) => r.fk)).toEqual([]);
	});

	it('links a person written as text to their account, by email or display name', async () => {
		[{ id: userId }] = await db
			.insert(users)
			.values({ email: `vt-int-${RUN}@example.test`, passwordHash: 'x', displayName: `VtInt.${RUN}` })
			.returning({ id: users.id });
		const now = Date.now();
		const made = await db
			.insert(watchlists)
			.values([
				{ name: `byname ${RUN}`, createdBy: `vtint.${RUN}`, createdAt: now },
				{ name: `byemail ${RUN}`, createdBy: ` VT-INT-${RUN}@EXAMPLE.TEST `, createdAt: now },
				{ name: `nobody ${RUN}`, createdBy: `nobody-${RUN}`, createdAt: now }
			])
			.returning({ id: watchlists.id });
		listIds.push(...made.map((m) => m.id));
		const linked = await rows<{ uid: number | null }>(sql`
			select created_by_user_id as uid from valuation.watchlists where id in ${made.map((m) => m.id)} order by id`);
		expect(linked.map((r) => r.uid)).toEqual([userId, userId, null]);

		// Changing the text re-links it.
		await db.execute(sql`update valuation.watchlists set created_by = ${`VtInt.${RUN}`} where id = ${made[2].id}`);
		const [relinked] = await rows<{ uid: number }>(sql`select created_by_user_id as uid from valuation.watchlists where id = ${made[2].id}`);
		expect(relinked.uid).toBe(userId);
	});

	it('keeps updated_at current unless the update sets it', async () => {
		await db.execute(sql`update public.users set updated_at = '2000-01-01T00:00:00Z' where id = ${userId}`);
		const [kept] = await rows<{ y: number }>(sql`select extract(year from updated_at)::int as y from public.users where id = ${userId}`);
		expect(kept.y).toBe(2000);
		await db.execute(sql`update public.users set display_name = ${`VtInt2.${RUN}`} where id = ${userId}`);
		const [bumped] = await rows<{ fresh: boolean }>(sql`select updated_at > now() - interval '1 minute' as fresh from public.users where id = ${userId}`);
		expect(bumped.fresh).toBe(true);
	});

	it('has CHECK constraints on the values the app defines', async () => {
		const checks = await rows<{ name: string }>(sql`
			select conname as name from pg_constraint
			where conname in ('company_cache_basis_check', 'concall_guidance_basis_check') order by 1`);
		expect(checks.map((c) => c.name)).toEqual(['company_cache_basis_check', 'concall_guidance_basis_check']);
	});

	it('the app role, when set up, reads and writes rows but cannot change the schema', async () => {
		const [role] = await rows<{ ok: boolean }>(sql`select exists (select 1 from pg_roles where rolname = 'thesis_app') as ok`);
		if (!role.ok) return; // db-roles.mjs has not run against this database
		const [p] = await rows<Record<string, boolean>>(sql`
			select has_schema_privilege('thesis_app', 'public', 'CREATE') as create_public,
			       has_schema_privilege('thesis_app', 'valuation', 'CREATE') as create_valuation,
			       has_table_privilege('thesis_app', 'public.users', 'INSERT,UPDATE,DELETE') as write_users,
			       has_table_privilege('thesis_app', 'public.schema_migrations', 'INSERT') as write_migrations,
			       has_table_privilege('thesis_app', 'public.schema_migrations', 'SELECT') as read_migrations`);
		expect(p).toEqual({ create_public: false, create_valuation: false, write_users: true, write_migrations: false, read_migrations: true });
	});
});
