import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loginLimiter, candlesLimiter, ltpLimiter, quoteLimiter } from './rateLimiter';

/**
 * Collapses concurrent identical requests (same function + same key, e.g. two things asking
 * for TCS's LTP at the same moment) into a single in-flight call that both awaiters share,
 * instead of each independently queuing through the rate limiter. Keyed per-function so LTP and
 * candle dedup pools never collide.
 */
function dedupe<T>(pool: Map<string, Promise<T>>, key: string, fn: () => Promise<T>): Promise<T> {
	const existing = pool.get(key);
	if (existing) return existing;
	const promise = fn().finally(() => pool.delete(key));
	pool.set(key, promise);
	return promise;
}

const ltpInFlight = new Map<string, Promise<number | null>>();
const dailyCandlesInFlight = new Map<string, Promise<Candle[] | null>>();
const marketDepthInFlight = new Map<string, Promise<MarketDepth | null>>();

// Angel One SmartAPI — https://smartapi.angelbroking.com/docs
// Auth: CLIENT_CODE + PIN + TOTP (generated from ANGEL_TOTP_SECRET) -> JWT session token.
// Verified against the official `smartapi-python` SDK source (angel-one/smartapi-python)
// for exact routes, headers and request/response shapes.
const ROOT_URL = 'https://apiconnect.angelone.in';
const LOGIN_PATH = '/rest/auth/angelbroking/user/v1/loginByPassword';
const LTP_PATH = '/rest/secure/angelbroking/order/v1/getLtpData';
const HISTORICAL_PATH = '/rest/secure/angelbroking/historical/v1/getCandleData';
const QUOTE_PATH = '/rest/secure/angelbroking/market/v1/quote';
const SCRIP_MASTER_URL =
	'https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json';

// Angel One documents a 1 request/second limit on the quote endpoint and similarly tight
// limits on historical data; both new fetchers below go through this so a page that needs
// several calls (e.g. sector rotation's 14 index lookups) doesn't get itself rate-limited.
// Per-endpoint pacing used to be one shared gate sized for the scarcest endpoint (candles),
// which over-throttled the much more generous LTP/quote endpoints. Each endpoint now has its
// own RateLimiter (rateLimiter.ts) enforcing Angel One's actual documented sec/min/hour caps at
// ~75% headroom — see requestWithAuthRetry below and each call site's `await <endpoint>Limiter.
// acquire()`. A real incident (concurrent watchlist row loads racing a single shared gate and
// bursting past the rate limit, silently dropping sparklines) is why RateLimiter serializes
// acquisitions through a promise chain rather than a naive read-wait-write check.

function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}

async function isInvalidTokenBody(res: Response): Promise<boolean> {
	try {
		const body = (await res.clone().json()) as { status?: boolean; message?: string; errorcode?: string };
		return !body.status && (/invalid token/i.test(body.message ?? '') || /^AG800[12]$/.test(body.errorcode ?? ''));
	} catch {
		return false;
	}
}

/**
 * Runs a request that needs a bearer token, retrying on failure — but 401 and 403 mean
 * different things and must not be handled the same way. A 401 means the token itself is
 * invalid/expired, so re-authenticating is the right fix. A 403 from Angel One's data/quote
 * endpoints is their rate-limit response ("Access denied because of exceeding access rate"),
 * not an auth failure — re-logging in does nothing to fix that and, worse, hammers the login
 * endpoint (which has its own, stricter rate limit) every time a data call gets rate-limited.
 * A real incident: sector-rotation's ~34 sequential candle calls occasionally hit a 403 on the
 * historical-data endpoint, each of which used to trigger a fresh login — enough repeated
 * logins in a short window to trip Angel One's login-rate-limit too, surfacing as
 * ANGEL_AUTH_FAILED even though nothing was actually wrong with the session.
 */
async function requestWithAuthRetry(
	makeRequest: (token: string) => Promise<Response>
): Promise<Response> {
	let token = await getAccessToken();
	let res = await makeRequest(token);

	// Angel answers an expired or replaced session with HTTP 200 and "Invalid Token" in the body (no 401),
	// which left the cached session dead for its whole 6h TTL. Treat it like a 401: log in again, retry once.
	if (res.ok && (await isInvalidTokenBody(res))) {
		cachedToken = null;
		token = await getAccessToken();
		return makeRequest(token);
	}

	if (res.status === 401) {
		cachedToken = null;
		token = await getAccessToken();
		res = await makeRequest(token);
		return res;
	}

	if (res.status === 403) {
		for (const backoffMs of [1000, 2000, 4000]) {
			await sleep(backoffMs);
			res = await makeRequest(token);
			if (res.status !== 403) break;
		}
	}

	return res;
}

// Read directly from the raw .env file rather than $env/dynamic/private: Vite's env loader
// runs every value through dotenv-expand, which treats bare `$` as variable-interpolation
// syntax and can silently mangle secrets that contain one (confirmed with the Groww secret
// this app used previously). A minimal, non-expanding parser avoids that class of bug.
// ENV_FILE names the file explicitly; otherwise it is the .env next to package.json. Where there
// is no file at all (the production container - secrets come from its environment, unexpanded), the process
// environment is used as-is.
let rawEnvCache: Record<string, string | undefined> | null = null;

function readRawEnvFile(): Record<string, string | undefined> {
	if (rawEnvCache) return rawEnvCache;

	const file = process.env.ENV_FILE || path.join(process.cwd(), '.env');
	if (!existsSync(file)) {
		rawEnvCache = process.env;
		return rawEnvCache;
	}
	const text = readFileSync(file, 'utf-8');
	const values: Record<string, string> = {};
	for (const line of text.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const eq = trimmed.indexOf('=');
		if (eq === -1) continue;
		const key = trimmed.slice(0, eq).trim();
		let value = trimmed.slice(eq + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		values[key] = value;
	}

	rawEnvCache = values;
	return values;
}

function base32Decode(input: string): Buffer {
	const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
	const clean = input.toUpperCase().replace(/=+$/, '');
	let bits = '';
	for (const char of clean) {
		const val = alphabet.indexOf(char);
		if (val === -1) throw new Error('ANGEL_TOTP_INVALID: bad base32 character');
		bits += val.toString(2).padStart(5, '0');
	}
	const bytes: number[] = [];
	for (let i = 0; i + 8 <= bits.length; i += 8) {
		bytes.push(parseInt(bits.slice(i, i + 8), 2));
	}
	return Buffer.from(bytes);
}

/** RFC 6238 TOTP: 30s step, 6 digits, SHA-1 — verified against `pyotp` for correctness. */
function generateTotp(secret: string): string {
	const key = base32Decode(secret);
	const counter = Math.floor(Date.now() / 1000 / 30);
	const counterBuf = Buffer.alloc(8);
	counterBuf.writeBigUInt64BE(BigInt(counter));

	const hmac = createHmac('sha1', key).update(counterBuf).digest();
	const offset = hmac[hmac.length - 1] & 0x0f;
	const binCode =
		((hmac[offset] & 0x7f) << 24) |
		((hmac[offset + 1] & 0xff) << 16) |
		((hmac[offset + 2] & 0xff) << 8) |
		(hmac[offset + 3] & 0xff);

	return (binCode % 1_000_000).toString().padStart(6, '0');
}

function buildHeaders(jwtToken: string | null, apiKey: string | undefined): HeadersInit {
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		Accept: 'application/json',
		'X-ClientLocalIP': '127.0.0.1',
		'X-ClientPublicIP': '106.193.147.98',
		'X-MACAddress': '00:00:00:00:00:00',
		'X-PrivateKey': apiKey ?? '',
		'X-UserType': 'USER',
		'X-SourceID': 'WEB'
	};
	if (jwtToken) headers['Authorization'] = `Bearer ${jwtToken}`;
	return headers;
}

interface CachedToken {
	token: string;
	expiresAt: number;
}

let cachedToken: CachedToken | null = null;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Angel One ends every session at midnight IST, so never cache past it (1 minute safety margin).
export function sessionExpiry(nowMs: number): number {
	const nextMidnightIst = Math.floor((nowMs + IST_OFFSET_MS) / DAY_MS) * DAY_MS + DAY_MS - IST_OFFSET_MS;
	return Math.min(nowMs + 6 * 60 * 60 * 1000, nextMidnightIst - 60 * 1000);
}

async function getAccessToken(): Promise<string> {
	if (cachedToken && Date.now() < cachedToken.expiresAt) {
		return cachedToken.token;
	}

	const env = readRawEnvFile();
	const clientCode = env.ANGEL_CLIENT_CODE;
	const pin = env.ANGEL_PIN;
	const totpSecret = env.ANGEL_TOTP_SECRET;
	const apiKey = env.ANGEL_API_KEY;
	if (!clientCode || !pin || !totpSecret || !apiKey) {
		throw new Error('ANGEL_CREDENTIALS_MISSING');
	}

	await loginLimiter.acquire();
	const res = await fetch(`${ROOT_URL}${LOGIN_PATH}`, {
		method: 'POST',
		headers: buildHeaders(null, apiKey),
		body: JSON.stringify({
			clientcode: clientCode,
			password: pin,
			totp: generateTotp(totpSecret)
		})
	});

	if (!res.ok) {
		throw new Error(`ANGEL_AUTH_FAILED: HTTP ${res.status} ${await res.text()}`);
	}

	const body = (await res.json()) as {
		status?: boolean;
		message?: string;
		data?: { jwtToken?: string };
	};
	if (!body.status || !body.data?.jwtToken) {
		throw new Error(`ANGEL_AUTH_FAILED: ${body.message ?? JSON.stringify(body)}`);
	}

	// "Session established via SmartAPI remains active till 12 midnight" per Angel One docs;
	// cache conservatively and re-login on any 401 regardless.
	cachedToken = { token: body.data.jwtToken, expiresAt: sessionExpiry(Date.now()) };
	return cachedToken.token;
}

export interface ScripEntry {
	token: string;
	symbol: string;
	name: string;
	exch_seg: string;
	instrumenttype?: string;
}

let scripIndex: Map<string, ScripEntry> | null = null;
let scripEntries: ScripEntry[] | null = null;
let scripIndexFetchedAt = 0;
const SCRIP_INDEX_TTL_MS = 24 * 60 * 60 * 1000;

/** NSE series we can read daily candles for, best first. EQ is the normal board; BE is
 *  trade-to-trade; SM is the SME board (SAHASRA-SM and friends); RR and IV are REITs and InvITs
 *  (EMBASSY-RR); BZ is a surveillance series some listed names sit in (RAJESHEXPO-BZ). */
const NSE_SERIES_RANK: Record<string, number> = { EQ: 0, BE: 1, SM: 2, RR: 3, IV: 3, BZ: 4 };

/** Maps a ticker to the one listing the app reads prices from: the best NSE series, and for a
 *  name Angel One lists only on BSE (SPICEJET, ASMTEC) that BSE equity listing. Exported so the
 *  resolution rules can be tested without the network. */
export function buildScripIndex(entries: ScripEntry[]): Map<string, ScripEntry> {
	const index = new Map<string, ScripEntry>();
	const rank = (symbol: string) => NSE_SERIES_RANK[symbol.split('-').pop() ?? ''] ?? -1;
	for (const entry of entries) {
		if (entry.exch_seg !== 'NSE' || !entry.symbol.includes('-')) continue;
		const r = rank(entry.symbol);
		if (r === -1) continue;
		const key = entry.name.toUpperCase();
		const existing = index.get(key);
		if (!existing || r < rank(existing.symbol)) index.set(key, entry);
	}
	// BSE only fills names with no NSE listing. A BSE equity row has no suffix and no instrument type.
	for (const entry of entries) {
		if (entry.exch_seg !== 'BSE' || entry.symbol.includes('-') || entry.instrumenttype) continue;
		if (entry.symbol !== entry.name) continue;
		const key = entry.name.toUpperCase();
		if (!index.has(key)) index.set(key, entry);
	}
	return index;
}

async function getScripIndex(): Promise<Map<string, ScripEntry>> {
	if (scripIndex && Date.now() - scripIndexFetchedAt < SCRIP_INDEX_TTL_MS) {
		return scripIndex;
	}

	const res = await fetch(SCRIP_MASTER_URL);
	if (!res.ok) {
		throw new Error(`ANGEL_SCRIP_MASTER_FAILED: HTTP ${res.status}`);
	}
	const entries = (await res.json()) as ScripEntry[];

	const index = buildScripIndex(entries);

	scripIndex = index;
	scripEntries = entries;
	scripIndexFetchedAt = Date.now();
	return index;
}

/** Every row of Angel One's instrument list (cached a day), for jobs that need the whole NSE
 *  universe rather than one ticker. */
export async function getScripEntries(): Promise<ScripEntry[]> {
	await getScripIndex();
	return scripEntries ?? [];
}

/** Daily candles between two dates for one instrument, through the shared candles limiter
 *  (the whole-market breadth backfill reads about 3,000 of these). */
export function fetchScripCandles(exchange: string, token: string, from: Date, to: Date): Promise<Candle[]> {
	return fetchCandlesByToken(exchange, token, formatDateForAngel(from), formatDateForAngel(to));
}

/** Whether Angel One's scrip master has a live NSE listing for `symbol` (i.e. whether charts and
 *  rotation data can actually be fetched for it). Used by the Sector Manager's verification. */
/** Which of these symbols Angel One lists, or null when its instrument list is not loaded within
 *  `waitMs` (a cold server downloads it first). The download carries on regardless, so the next
 *  call answers at once. For hints (a "no price chart" badge), never for a decision. */
export async function angelListings(symbols: string[], waitMs = 2500): Promise<Map<string, boolean> | null> {
	const loading = getScripIndex();
	loading.catch(() => {});
	const index = await Promise.race([
		loading,
		new Promise<null>((done) => setTimeout(() => done(null), waitMs))
	]).catch(() => null);
	if (!index) return null;
	return new Map(symbols.map((s) => [s.toUpperCase(), index.has(s.toUpperCase())]));
}

export async function isListedOnAngelOne(symbol: string): Promise<boolean> {
	const index = await getScripIndex();
	return index.has(symbol.toUpperCase());
}

/** Last traded price for an NSE-listed equity, or null if Angel One has no listing for the symbol. */
export function fetchLtp(symbol: string): Promise<number | null> {
	return dedupe(ltpInFlight, symbol.toUpperCase(), () => fetchLtpUncached(symbol));
}

async function fetchLtpUncached(symbol: string): Promise<number | null> {
	const index = await getScripIndex();
	const scrip = index.get(symbol.toUpperCase());
	if (!scrip) return null;

	const env = readRawEnvFile();
	const apiKey = env.ANGEL_API_KEY;

	const request = async (token: string) => {
		await ltpLimiter.acquire();
		return fetch(`${ROOT_URL}${LTP_PATH}`, {
			method: 'POST',
			headers: buildHeaders(token, apiKey),
			body: JSON.stringify({
				exchange: scrip.exch_seg,
				tradingsymbol: scrip.symbol,
				symboltoken: scrip.token
			})
		});
	};

	const res = await requestWithAuthRetry(request);

	if (!res.ok) {
		throw new Error(`ANGEL_LTP_FAILED: HTTP ${res.status} ${await res.text()}`);
	}

	const body = (await res.json()) as {
		status?: boolean;
		message?: string;
		data?: { ltp?: number | string };
	};
	if (!body.status) {
		throw new Error(`ANGEL_LTP_FAILED: ${body.message ?? JSON.stringify(body)}`);
	}

	const ltp = body.data?.ltp;
	if (ltp == null) return null;
	const price = typeof ltp === 'string' ? Number(ltp) : ltp;
	return Number.isFinite(price) ? price : null;
}

export interface Candle {
	date: string;
	open: number;
	high: number;
	low: number;
	close: number;
	volume: number;
	/** Built from a live quote while the session was still settling; the next refresh replaces it
	 *  with the exchange's final figures. Absent on candles that came from the history endpoint. */
	provisional?: true;
}

function formatDateForAngel(d: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 09:15`;
}

async function fetchCandlesByToken(
	exchange: string,
	symbolToken: string,
	fromDate: string,
	toDate: string
): Promise<Candle[]> {
	const env = readRawEnvFile();
	const apiKey = env.ANGEL_API_KEY;
	if (!apiKey) throw new Error('ANGEL_CREDENTIALS_MISSING');

	const request = async (token: string) => {
		await candlesLimiter.acquire();
		return fetch(`${ROOT_URL}${HISTORICAL_PATH}`, {
			method: 'POST',
			headers: buildHeaders(token, apiKey),
			body: JSON.stringify({
				exchange,
				symboltoken: symbolToken,
				interval: 'ONE_DAY',
				fromdate: fromDate,
				todate: toDate
			})
		});
	};

	const res = await requestWithAuthRetry(request);
	if (!res.ok) {
		throw new Error(`ANGEL_HISTORICAL_FAILED: HTTP ${res.status} ${await res.text()}`);
	}

	const body = (await res.json()) as {
		status?: boolean;
		message?: string;
		data?: (string | number)[][];
	};
	if (!body.status) {
		throw new Error(`ANGEL_HISTORICAL_FAILED: ${body.message ?? JSON.stringify(body)}`);
	}

	return (body.data ?? []).map((row) => ({
		date: String(row[0]),
		open: Number(row[1]),
		high: Number(row[2]),
		low: Number(row[3]),
		close: Number(row[4]),
		volume: Number(row[5])
	}));
}

/** Daily OHLCV candles for an NSE-listed equity, or null if Angel One has no listing for the
 *  symbol. `days` is calendar days of buffer requested from Angel One — expect somewhat fewer
 *  trading days back in the actual response. */
export function fetchDailyCandles(symbol: string, days = 320): Promise<Candle[] | null> {
	return dedupe(dailyCandlesInFlight, `${symbol.toUpperCase()}:${days}`, () =>
		fetchDailyCandlesUncached(symbol, days)
	);
}

async function fetchDailyCandlesUncached(symbol: string, days: number): Promise<Candle[] | null> {
	const index = await getScripIndex();
	const scrip = index.get(symbol.toUpperCase());
	if (!scrip) return null;

	const to = new Date();
	const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
	return fetchCandlesByToken(
		scrip.exch_seg,
		scrip.token,
		formatDateForAngel(from),
		formatDateForAngel(to)
	);
}

/** Daily OHLCV candles for an NSE index by its Angel One symbol token (see
 *  `sectorIndices.ts` for the confirmed token list — indices aren't equities so they don't
 *  appear in `getScripIndex()`'s -EQ/-BE filtered lookup). */
export async function fetchIndexCandles(token: string, days = 320): Promise<Candle[]> {
	const to = new Date();
	const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
	return fetchCandlesByToken('NSE', token, formatDateForAngel(from), formatDateForAngel(to));
}

export interface DepthLevel {
	price: number;
	quantity: number;
	orders: number;
}

export interface MarketDepth {
	ltp: number;
	open: number;
	high: number;
	low: number;
	close: number;
	totBuyQuan: number;
	totSellQuan: number;
	tradeVolume: number;
	depth: { buy: DepthLevel[]; sell: DepthLevel[] };
}

interface RawQuoteItem {
	ltp?: number | string;
	open?: number | string;
	high?: number | string;
	low?: number | string;
	close?: number | string;
	totBuyQuan?: number | string;
	totSellQuan?: number | string;
	tradeVolume?: number | string;
	depth?: {
		buy?: { price?: number | string; quantity?: number | string; orders?: number | string }[];
		sell?: { price?: number | string; quantity?: number | string; orders?: number | string }[];
	};
}

function num(v: number | string | undefined): number {
	if (v == null) return 0;
	const n = typeof v === 'string' ? Number(v) : v;
	return Number.isFinite(n) ? n : 0;
}

function mapDepthLevels(
	levels: { price?: number | string; quantity?: number | string; orders?: number | string }[] = []
): DepthLevel[] {
	return levels.map((l) => ({
		price: num(l.price),
		quantity: num(l.quantity),
		orders: num(l.orders)
	}));
}

/** Live 5-level bid/ask order book for an NSE-listed equity, via the quote endpoint's FULL
 *  mode (a plain REST call — Angel One's true WebSocket depth stream isn't needed for a
 *  point-in-time snapshot). Returns null if the symbol isn't listed on Angel One. */
export function fetchMarketDepth(symbol: string): Promise<MarketDepth | null> {
	return dedupe(marketDepthInFlight, symbol.toUpperCase(), () => fetchMarketDepthUncached(symbol));
}

async function fetchMarketDepthUncached(symbol: string): Promise<MarketDepth | null> {
	const index = await getScripIndex();
	const scrip = index.get(symbol.toUpperCase());
	if (!scrip) return null;

	const env = readRawEnvFile();
	const apiKey = env.ANGEL_API_KEY;
	if (!apiKey) throw new Error('ANGEL_CREDENTIALS_MISSING');

	const request = async (token: string) => {
		await quoteLimiter.acquire();
		return fetch(`${ROOT_URL}${QUOTE_PATH}`, {
			method: 'POST',
			headers: buildHeaders(token, apiKey),
			body: JSON.stringify({ mode: 'FULL', exchangeTokens: { [scrip.exch_seg]: [scrip.token] } })
		});
	};

	const res = await requestWithAuthRetry(request);
	if (!res.ok) {
		throw new Error(`ANGEL_QUOTE_FAILED: HTTP ${res.status} ${await res.text()}`);
	}

	const body = (await res.json()) as {
		status?: boolean;
		message?: string;
		data?: { fetched?: RawQuoteItem[]; unfetched?: unknown[] };
	};
	if (!body.status) {
		throw new Error(`ANGEL_QUOTE_FAILED: ${body.message ?? JSON.stringify(body)}`);
	}

	const item = body.data?.fetched?.[0];
	if (!item) return null;

	return {
		ltp: num(item.ltp),
		open: num(item.open),
		high: num(item.high),
		low: num(item.low),
		close: num(item.close),
		totBuyQuan: num(item.totBuyQuan),
		totSellQuan: num(item.totSellQuan),
		tradeVolume: num(item.tradeVolume),
		depth: {
			buy: mapDepthLevels(item.depth?.buy),
			sell: mapDepthLevels(item.depth?.sell)
		}
	};
}


/** The most tokens Angel One's quote endpoint accepts in one request. */
export const QUOTE_MAX_TOKENS = 50;

/** One symbol's session so far, from the quote endpoint's FULL mode. */
export interface DayQuote {
	symbol: string;
	/** Exchange date of the figures (IST, YYYY-MM-DD), from the exchange feed timestamp. */
	date: string;
	open: number;
	high: number;
	low: number;
	/** Last traded price: today's close once the market has shut. */
	ltp: number;
	/** The PREVIOUS session's official close (the quote's `close` field). */
	prevClose: number;
	volume: number;
}

const MONTHS: Record<string, string> = {
	Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
	Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12'
};

/** "17-Oct-2026 15:30:00" (the exchange timestamp format) -> "2026-10-17"; null when unreadable. */
export function quoteDate(stamp: unknown): string | null {
	if (typeof stamp !== 'string') return null;
	const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(stamp.trim());
	if (m) {
		const month = MONTHS[m[2][0].toUpperCase() + m[2].slice(1).toLowerCase()];
		return month ? `${m[3]}-${month}-${m[1].padStart(2, '0')}` : null;
	}
	const iso = /^(\d{4}-\d{2}-\d{2})/.exec(stamp.trim());
	return iso ? iso[1] : null;
}

/** Raw quote-endpoint call (FULL mode) for up to QUOTE_MAX_TOKENS tokens, grouped by exchange. */
export async function fetchQuoteItems(
	exchangeTokens: Record<string, string[]>
): Promise<{ fetched: Record<string, unknown>[]; unfetched: unknown[] }> {
	const apiKey = readRawEnvFile().ANGEL_API_KEY;
	if (!apiKey) throw new Error('ANGEL_CREDENTIALS_MISSING');
	const request = async (token: string) => {
		await quoteLimiter.acquire();
		return fetch(`${ROOT_URL}${QUOTE_PATH}`, {
			method: 'POST',
			headers: buildHeaders(token, apiKey),
			body: JSON.stringify({ mode: 'FULL', exchangeTokens })
		});
	};
	const res = await requestWithAuthRetry(request);
	if (!res.ok) throw new Error(`ANGEL_QUOTE_FAILED: HTTP ${res.status} ${await res.text()}`);
	const body = (await res.json()) as {
		status?: boolean;
		message?: string;
		data?: { fetched?: Record<string, unknown>[]; unfetched?: unknown[] };
	};
	if (!body.status) throw new Error(`ANGEL_QUOTE_FAILED: ${body.message ?? JSON.stringify(body)}`);
	return { fetched: body.data?.fetched ?? [], unfetched: body.data?.unfetched ?? [] };
}

/** Today's session figures for many symbols at once, one quote request per 50 symbols (against one
 *  candle request PER symbol). `unlisted` are symbols Angel One has no listing for; `missing` are
 *  listed symbols the quote answered nothing for. */
export async function fetchDayQuotes(
	symbols: string[]
): Promise<{ quotes: Map<string, DayQuote>; unlisted: string[]; missing: string[] }> {
	const index = await getScripIndex();
	const quotes = new Map<string, DayQuote>();
	const unlisted: string[] = [];
	const missing: string[] = [];
	const byToken = new Map<string, string>(); // "NSE:2885" -> RELIANCE
	const listed: { symbol: string; exch: string; token: string }[] = [];
	for (const raw of symbols) {
		const symbol = raw.toUpperCase();
		const scrip = index.get(symbol);
		if (!scrip) {
			unlisted.push(symbol);
			continue;
		}
		byToken.set(`${scrip.exch_seg}:${scrip.token}`, symbol);
		listed.push({ symbol, exch: scrip.exch_seg, token: scrip.token });
	}
	for (let i = 0; i < listed.length; i += QUOTE_MAX_TOKENS) {
		const chunk = listed.slice(i, i + QUOTE_MAX_TOKENS);
		const exchangeTokens: Record<string, string[]> = {};
		for (const l of chunk) (exchangeTokens[l.exch] ??= []).push(l.token);
		const { fetched } = await fetchQuoteItems(exchangeTokens);
		for (const item of fetched) {
			const symbol = byToken.get(`${item.exchange}:${item.symbolToken}`);
			if (!symbol) continue;
			const date = quoteDate(item.exchFeedTime) ?? quoteDate(item.exchTradeTime);
			const ltp = num(item.ltp as number | string | undefined);
			if (!date || !(ltp > 0)) continue;
			quotes.set(symbol, {
				symbol,
				date,
				open: num(item.open as number | string | undefined),
				high: num(item.high as number | string | undefined),
				low: num(item.low as number | string | undefined),
				ltp,
				prevClose: num(item.close as number | string | undefined),
				volume: num(item.tradeVolume as number | string | undefined)
			});
		}
		for (const l of chunk) if (!quotes.has(l.symbol)) missing.push(l.symbol);
	}
	return { quotes, unlisted, missing };
}

/** The live figures the alert and scanner checks need from a quote. */
export interface LiveSnapshot {
	ltp: number;
	tradeVolume: number;
}

/** Live price and volume for many symbols, one quote request per 50 symbols (against one
 *  LTP or depth request PER symbol). Unlike fetchDayQuotes a failed request does not throw: its
 *  symbols come back in `failed` so the caller can fall back to one call each. `unlisted` have
 *  no Angel One listing; `missing` are listed symbols the quote answered nothing for. */
export async function fetchLiveSnapshots(symbols: string[]): Promise<{
	snapshots: Map<string, LiveSnapshot>;
	unlisted: string[];
	missing: string[];
	failed: string[];
}> {
	const index = await getScripIndex();
	const snapshots = new Map<string, LiveSnapshot>();
	const unlisted: string[] = [];
	const missing: string[] = [];
	const failed: string[] = [];
	const byToken = new Map<string, string>();
	const listed: { symbol: string; exch: string; token: string }[] = [];
	for (const raw of new Set(symbols.map((s) => s.toUpperCase()))) {
		const scrip = index.get(raw);
		if (!scrip) {
			unlisted.push(raw);
			continue;
		}
		byToken.set(`${scrip.exch_seg}:${scrip.token}`, raw);
		listed.push({ symbol: raw, exch: scrip.exch_seg, token: scrip.token });
	}
	for (let i = 0; i < listed.length; i += QUOTE_MAX_TOKENS) {
		const chunk = listed.slice(i, i + QUOTE_MAX_TOKENS);
		const exchangeTokens: Record<string, string[]> = {};
		for (const l of chunk) (exchangeTokens[l.exch] ??= []).push(l.token);
		let fetched: Record<string, unknown>[];
		try {
			({ fetched } = await fetchQuoteItems(exchangeTokens));
		} catch (e) {
			// Without credentials every call would fail the same way: let the caller see that.
			if (e instanceof Error && e.message === 'ANGEL_CREDENTIALS_MISSING') throw e;
			for (const l of chunk) failed.push(l.symbol);
			continue;
		}
		for (const item of fetched) {
			const symbol = byToken.get(`${item.exchange}:${item.symbolToken}`);
			if (!symbol) continue;
			const ltp = num(item.ltp as number | string | undefined);
			if (!(ltp > 0)) continue;
			snapshots.set(symbol, { ltp, tradeVolume: num(item.tradeVolume as number | string | undefined) });
		}
		for (const l of chunk) if (!snapshots.has(l.symbol)) missing.push(l.symbol);
	}
	return { snapshots, unlisted, missing, failed };
}
