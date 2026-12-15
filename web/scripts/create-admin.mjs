// Creates the first admin account, or makes an existing account an admin again with a new
// temporary password. The person must choose their own password at first sign-in.
// On the server (as deploy, in /home/deploy/projects/thesistrack):
//   ./dc run --rm migrate node scripts/create-admin.mjs you@example.com Your.Name
// The temporary password is printed once, to your terminal only. Same hashing as
// src/lib/server/password.ts (PBKDF2-SHA256, 260,000 iterations, "salthex$digesthex").
import { pbkdf2 as pbkdf2Cb, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import postgres from 'postgres';

const [email, displayName] = process.argv.slice(2).map((v) => v?.trim());
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !displayName) {
	console.error('Usage: node scripts/create-admin.mjs <email> <Display.Name>');
	process.exit(2);
}
if (!process.env.DATABASE_URL) {
	console.error('DATABASE_URL is not set');
	process.exit(2);
}

const alphabet = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRTUVWXYZ23456789';
const raw = [...randomBytes(12)].map((b) => alphabet[b % alphabet.length]).join('');
const temporary = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
const salt = randomBytes(16);
const digest = await promisify(pbkdf2Cb)(temporary, salt, 260_000, 32, 'sha256');
const hash = `${salt.toString('hex')}$${digest.toString('hex')}`;

const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
try {
	const [row] = await sql`
		insert into public.users (email, password_hash, role, is_active, display_name, must_change_password)
		values (${email.toLowerCase()}, ${hash}, 'admin', true, ${displayName}, true)
		on conflict (email) do update set password_hash = excluded.password_hash, role = 'admin',
			is_active = true, must_change_password = true
		returning id, email, (xmax = 0) as created`;
	// Signs the account out everywhere, so only the new password works.
	await sql`delete from public.sessions where user_id = ${row.id}`;
	console.log(`${row.created ? 'Created' : 'Reset'} admin ${row.email} (id ${row.id}).`);
	console.log(`Temporary password: ${temporary}`);
	console.log('Sign in with it; you will be asked to choose your own password.');
} finally {
	await sql.end({ timeout: 5 });
}
