// The pure rules for bringing a stored daily series up to date from ONE live quote instead of
// re-downloading the whole history: is the stored series a session behind (append), already
// current, or too far behind / suspicious (fall back to a full refetch)? No network, no database,
// so every rule is unit-tested.
import type { Candle, DayQuote } from './angelone';

/** Stored history kept behind the newest session, matching what a full refresh fetches. */
const KEEP_DAYS = 700;
/** A jump bigger than this between sessions is read as a split / bonus, not a price move. */
export const CORPORATE_ACTION_JUMP = 0.2;
/** Quote figures stay provisional until this IST time on the session day (the closing auction and
 *  the official close settle a little after 15:30). */
const SETTLED_AT_IST_MINUTES = 16 * 60;

/** The quote endpoint re-dates the last session's figures: before the open, on holidays and for a
 *  stock that has not traded yet. Such a quote must never become a candle of its own. */
export const NOT_A_SESSION = 'not-a-session';
/** Trading starts at 09:15 IST; a quote dated today before that still carries the last session. */
const OPEN_AT_IST_MINUTES = 9 * 60 + 15;

export type MergeResult =
	/** `reason` is set when the quote was not a new session at all (see `isSameSession`). */
	| { kind: 'unchanged'; reason?: typeof NOT_A_SESSION }
	| { kind: 'appended'; candles: Candle[] }
	| { kind: 'full'; reason: 'empty' | 'gap' | 'corporate-action' };

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The date part of a stored candle ("2026-10-16T00:00:00+05:30" -> "2026-10-16"). */
export const candleDay = (c: Candle) => c.date.slice(0, 10);

/** The previous Monday-Friday day. Exchange holidays are not known here, so on its own this
 *  over-reports the previous session after a holiday (a stored series that ends before the
 *  holiday then reads as a gap and costs a full refetch). `previousSession` fixes that when a
 *  trading calendar is available; this is its safe fallback. */
export function previousWeekday(day: string): string {
	const d = new Date(`${day}T00:00:00Z`);
	do d.setUTCDate(d.getUTCDate() - 1);
	while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
	return ymd(d);
}

/** A sorted (ascending) list of trading-session days ("YYYY-MM-DD"), taken from the Nifty 50
 *  series, which the refresh stores before any company batch runs. */
export type SessionCalendar = readonly string[];

/** The trading session just before `day`. With a calendar this is its latest session strictly
 *  before `day`, so exchange holidays are skipped. The calendar is trusted only when it reaches
 *  the weekday before `day` (its newest session is on or after `previousWeekday(day)`): then no
 *  session between its newest entry and `day` can be missing, whereas a stale calendar could be
 *  hiding sessions. Otherwise (no calendar, or stale) it falls back to `previousWeekday`, which
 *  can only cause an extra full refetch, never a wrongly appended series. */
export function previousSession(day: string, calendar?: SessionCalendar | null): string {
	const weekday = previousWeekday(day);
	const newest = calendar?.at(-1);
	if (!calendar || !newest || newest < weekday) return weekday;
	for (let i = calendar.length - 1; i >= 0; i--) {
		if (calendar[i] < day) return calendar[i];
	}
	return weekday;
}

/** Saturday or Sunday (the exchanges do not trade; special sessions are not stored as candles). */
export function isWeekend(day: string): boolean {
	const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
	return wd === 0 || wd === 6;
}

/** 'current': the stored series already covers the quote's session. 'append': it ends at the
 *  trading day just before. 'gap': anything else. */
export function classifyGap(
	lastStoredDay: string,
	quoteDay: string,
	calendar?: SessionCalendar | null
): 'current' | 'append' | 'gap' {
	if (lastStoredDay >= quoteDay) return 'current';
	return lastStoredDay === previousSession(quoteDay, calendar) ? 'append' : 'gap';
}

/** IST calendar date, minutes since midnight and weekday (0 = Sunday) for an instant. */
export function istClock(now: Date): { day: string; minutes: number; weekday: number } {
	const shifted = new Date(now.getTime() + 330 * 60_000);
	return {
		day: ymd(shifted),
		minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
		weekday: shifted.getUTCDay()
	};
}

/** Whether a quote for `quoteDay` taken at `now` may still change before the session is final. */
export function isProvisionalQuote(quoteDay: string, now: Date): boolean {
	const ist = istClock(now);
	return quoteDay === ist.day && ist.weekday >= 1 && ist.weekday <= 5 && ist.minutes < SETTLED_AT_IST_MINUTES;
}

/** A quote stamped with today's date before today's session has opened. */
export function isPreOpenQuote(quoteDay: string, now: Date): boolean {
	const ist = istClock(now);
	return quoteDay === ist.day && ist.minutes < OPEN_AT_IST_MINUTES;
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.abs(b) * 0.0005;

/** Whether the quote repeats the session already stored as `last` under a later date (a holiday, or
 *  a stock with no trade yet today). A real new session names `last`'s close as its previous close; a
 *  repeat still names the close before that one, and has the same open. */
export function isSameSession(last: Candle, before: Candle | undefined, q: DayQuote): boolean {
	if (!(q.open > 0) && !(q.volume > 0)) return true;
	if (!before || !near(q.open, last.open) || !near(q.prevClose, before.close)) return false;
	if (!near(last.close, before.close)) return true;
	// Two equal closes in a row: the previous close cannot tell them apart, the whole candle must match.
	return near(q.ltp, last.close) && near(q.high, last.high) && near(q.low, last.low) && q.volume === last.volume;
}

function jumped(reference: number, next: number): boolean {
	return reference > 0 && next > 0 && Math.abs(next - reference) / reference > CORPORATE_ACTION_JUMP;
}

function quoteToCandle(q: DayQuote, suffix: string, provisional: boolean): Candle {
	const open = q.open > 0 ? q.open : q.ltp;
	const candle: Candle = {
		date: `${q.date}${suffix}`,
		open,
		high: Math.max(q.high, open, q.ltp),
		low: Math.min(q.low > 0 ? q.low : q.ltp, open, q.ltp),
		close: q.ltp,
		volume: q.volume
	};
	if (provisional) candle.provisional = true;
	return candle;
}

/** Applies one quote to a stored series. `calendar` (optional) makes holidays append instead of
 *  gap, see `previousSession`. */
export function mergeQuote(
	stored: Candle[],
	q: DayQuote,
	now: Date = new Date(),
	calendar?: SessionCalendar | null
): MergeResult {
	const last = stored.at(-1);
	if (!last) return { kind: 'full', reason: 'empty' };
	// Outside a trading week the quote endpoint keeps answering with a feed time stamped on the
	// weekend (a re-dated copy of Friday's figures). That is never a session: do not store it.
	if (isWeekend(q.date)) return { kind: 'unchanged' };
	const lastDay = candleDay(last);
	if (lastDay < q.date && isPreOpenQuote(q.date, now)) return { kind: 'unchanged', reason: NOT_A_SESSION };
	const gap = classifyGap(lastDay, q.date, calendar);
	if (gap === 'gap') return { kind: 'full', reason: 'gap' };

	// The time part of stored dates (T00:00:00+05:30) is copied so the new candle looks the same.
	const suffix = last.date.slice(10) || 'T00:00:00+05:30';
	const provisional = isProvisionalQuote(q.date, now);

	if (gap === 'current') {
		// The quote's session is already stored: only a provisional candle of that same session is
		// worth replacing.
		if (lastDay !== q.date || !last.provisional) return { kind: 'unchanged' };
		const before = stored.at(-2);
		if (before && (jumped(before.close, q.open) || jumped(before.close, q.prevClose))) {
			return { kind: 'full', reason: 'corporate-action' };
		}
		return { kind: 'appended', candles: [...stored.slice(0, -1), quoteToCandle(q, suffix, provisional)] };
	}

	if (isSameSession(last, stored.at(-2), q)) return { kind: 'unchanged', reason: NOT_A_SESSION };

	// Append: the quote's session is the one after the last stored candle.
	if (jumped(last.close, q.open) || jumped(last.close, q.prevClose)) {
		return { kind: 'full', reason: 'corporate-action' };
	}
	// The quote's `close` is the previous session's official close: settle the last stored candle
	// with it (that candle may have been built from a live price).
	const settled: Candle = { ...last, close: q.prevClose > 0 ? q.prevClose : last.close };
	delete settled.provisional;
	const cutoff = new Date(`${q.date}T00:00:00Z`);
	cutoff.setUTCDate(cutoff.getUTCDate() - KEEP_DAYS);
	const keepFrom = ymd(cutoff);
	const kept = [...stored.slice(0, -1), settled].filter((c) => candleDay(c) >= keepFrom);
	return { kind: 'appended', candles: [...kept, quoteToCandle(q, suffix, provisional)] };
}

/** A stored series this far behind (calendar days) is gap-filled with a short history fetch; one
 *  further behind is refetched in full. */
export const GAP_FILL_MAX_DAYS = 45;
/** The overlapping session's close may differ this much between the stored and the freshly fetched
 *  series (a settled live price vs the official close). More means the history was adjusted for a
 *  split or bonus, and only a full refetch gives a consistent series. */
const OVERLAP_TOLERANCE = 0.02;

export type GapFillResult = { kind: 'appended'; candles: Candle[] } | { kind: 'full'; reason: 'gap' | 'corporate-action' };

/** Calendar days to request so a short fetch reaches back to the last stored session (inclusive),
 *  or null when the series is too far behind for a gap fill. */
export function gapFillDays(lastStoredDay: string, now: Date = new Date()): number | null {
	const behind = Math.ceil((Date.parse(`${istClock(now).day}T00:00:00Z`) - Date.parse(`${lastStoredDay}T00:00:00Z`)) / 86_400_000);
	if (!(behind >= 0) || behind > GAP_FILL_MAX_DAYS) return null;
	// A few days of slack so the last stored session is surely inside the range.
	return behind + 5;
}

/** Fills the sessions missing after a stored series from a short history fetch (`fetched`, which
 *  must reach back to the last stored session). The fetch is the exchange's own record, so it also
 *  brings special sessions such as Muhurat trading that a single quote cannot. Falls back to a full
 *  refetch when the overlap is missing or disagrees (an adjusted history) or the new sessions show
 *  a corporate-action jump. */
export function mergeGapFill(stored: Candle[], fetched: Candle[], now: Date = new Date()): GapFillResult {
	const last = stored.at(-1);
	if (!last) return { kind: 'full', reason: 'gap' };
	const lastDay = candleDay(last);
	const fresh = [...fetched].sort((a, b) => (candleDay(a) < candleDay(b) ? -1 : 1));
	const overlap = fresh.find((c) => candleDay(c) === lastDay);
	if (!overlap) return { kind: 'full', reason: 'gap' };
	// A provisional stored close was a live price: hold it only to the corporate-action rule.
	const tolerance = last.provisional ? CORPORATE_ACTION_JUMP : OVERLAP_TOLERANCE;
	if (last.close > 0 && Math.abs(overlap.close - last.close) / last.close > tolerance) {
		return { kind: 'full', reason: 'corporate-action' };
	}
	const added = fresh.filter((c) => candleDay(c) > lastDay);
	let prev = overlap;
	for (const c of added) {
		if (jumped(prev.close, c.open) || jumped(prev.close, c.close)) return { kind: 'full', reason: 'corporate-action' };
		prev = c;
	}
	const suffix = last.date.slice(10) || 'T00:00:00+05:30';
	const restamp = (c: Candle): Candle => {
		const out: Candle = { ...c, date: `${candleDay(c)}${suffix}` };
		delete out.provisional;
		if (isProvisionalQuote(candleDay(c), now)) out.provisional = true;
		return out;
	};
	const newest = candleDay(added.at(-1) ?? overlap);
	const cutoff = new Date(`${newest}T00:00:00Z`);
	cutoff.setUTCDate(cutoff.getUTCDate() - KEEP_DAYS);
	const keepFrom = ymd(cutoff);
	const candles = [...stored.slice(0, -1), restamp(overlap), ...added.map(restamp)].filter((c) => candleDay(c) >= keepFrom);
	return { kind: 'appended', candles };
}

/** Index of the first candle whose close only repeats the one before it on a day known to be bad
 *  (`flatDays`, see `readFlatDays`), or -1. The first candle is never one: it has nothing to repeat. */
export function flatCandleIndex(stored: Candle[], flatDays: ReadonlySet<string>): number {
	if (flatDays.size === 0) return -1;
	return stored.findIndex((c, i) => i > 0 && flatDays.has(candleDay(c)) && c.close === stored[i - 1].close);
}

/** Splits a list into runs of at most `size`. */
export function chunk<T>(items: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}
