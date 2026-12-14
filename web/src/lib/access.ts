import type { SessionUser } from './auth';
import { guestMayCallApi, guestMayOpenPage, lockedFeatureForPath } from './guest';

// The whole access policy in one pure function, so every rule is unit-tested and the hook that
// enforces it stays a thin wrapper. Anything not listed as public needs a signed-in user.

export type AccessDecision = 'allow' | 'login' | 'forbidden' | 'change-password' | 'locked';

/** /api/cron/* checks its own CRON_SECRET (the production cron container calls it without a session); the Telegram webhook
 *  checks its own X-Telegram-Bot-Api-Secret-Token (Telegram's servers have no session either). */
const PUBLIC_PATHS = ['/login', '/logout', '/api/auth/login', '/api/auth/guest', '/api/health', '/api/cron', '/api/telegram/webhook'];

/** Pages only an admin may open (they edit shared configuration or manage people). */
const ADMIN_PAGE_PREFIXES = ['/admin', '/valuation/sectors'];

/** API areas whose WRITES are admin-only (reads stay open to every signed-in user). */
const ADMIN_WRITE_API_PREFIXES = [
	'/api/valuation/sectors',
	'/api/valuation/sector-rotation-import',
	'/api/valuation/breadth/backfill'
];

/** API areas that are admin-only entirely, reads included. */
const ADMIN_API_PREFIXES = ['/api/admin'];

/** Thesis APIs also accept a script's X-API-Key or Bearer token instead of a browser session;
 *  their handlers check that credential themselves. Everything else needs a real session. */
const SESSION_ONLY_API_PREFIXES = ['/api/valuation', '/api/admin', '/api/account'];

/** Each person's own display preferences (layout, remembered filters, last visit). Writing them
 *  changes nothing anyone else sees, so read-only accounts may write them too. */
const PERSONAL_API_PREFIXES = [
	'/api/valuation/me',
	'/api/valuation/strength/prefs',
	'/api/valuation/tracking',
	'/api/valuation/push'
];

/** Reachable while the password still has to be changed. */
const CHANGE_PASSWORD_ALLOWED = ['/account/password', '/api/account/password', '/logout', '/api/auth/me'];

const startsWithPath = (pathname: string, prefix: string) =>
	pathname === prefix || pathname.startsWith(prefix + '/');

const isRead = (method: string) => method === 'GET' || method === 'HEAD';

export function decideAccess(input: {
	pathname: string;
	method: string;
	user: SessionUser | null;
	/** The request carries an API key or bearer token (scripts, the LLM import pipeline). */
	hasApiCredential?: boolean;
}): AccessDecision {
	const { pathname, method, user } = input;
	// A path with a ".." segment is never treated as public, even though the URL parser normally
	// collapses it before we see it - the guard shouldn't depend on that.
	const traversal = pathname.split('/').includes('..');
	if (!traversal && PUBLIC_PATHS.some((p) => startsWithPath(pathname, p))) return 'allow';

	if (!user) {
		if (
			!traversal &&
			input.hasApiCredential &&
			isApiPath(pathname) &&
			!SESSION_ONLY_API_PREFIXES.some((p) => startsWithPath(pathname, p))
		) {
			return 'allow';
		}
		return 'login';
	}

	// A guest (no account, see lib/guest.ts) is read only and sees only the showcase: every write
	// is refused, APIs are deny-by-default, locked features open their preview, other pages
	// send the person to sign in.
	if (user.role === 'guest') {
		if (!isRead(method)) return 'forbidden';
		if (isApiPath(pathname)) return guestMayCallApi(pathname, method) ? 'allow' : 'forbidden';
		if (lockedFeatureForPath(pathname)) return 'locked';
		return guestMayOpenPage(pathname) ? 'allow' : 'login';
	}

	if (
		user.mustChangePassword &&
		!CHANGE_PASSWORD_ALLOWED.some((p) => startsWithPath(pathname, p))
	) {
		return 'change-password';
	}

	if (user.role !== 'admin') {
		if (ADMIN_PAGE_PREFIXES.some((p) => startsWithPath(pathname, p))) return 'forbidden';
		if (ADMIN_API_PREFIXES.some((p) => startsWithPath(pathname, p))) return 'forbidden';
		if (!isRead(method) && ADMIN_WRITE_API_PREFIXES.some((p) => startsWithPath(pathname, p))) {
			return 'forbidden';
		}
	}
	// Read-only accounts look at everything and change nothing in the valuation tools. (Thesis
	// API handlers already refuse their writes with requireWrite.)
	if (
		user.role === 'read_only' &&
		!isRead(method) &&
		startsWithPath(pathname, '/api/valuation') &&
		!PERSONAL_API_PREFIXES.some((p) => startsWithPath(pathname, p))
	) {
		return 'forbidden';
	}
	return 'allow';
}

export const isApiPath = (pathname: string) => startsWithPath(pathname, '/api');
