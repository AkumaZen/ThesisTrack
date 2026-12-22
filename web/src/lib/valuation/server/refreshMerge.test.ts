import { describe, expect, it } from 'vitest';
import type { Candle, DayQuote } from './angelone';
import {
	chunk,
	classifyGap,
	flatCandleIndex,
	gapFillDays,
	isProvisionalQuote,
	mergeGapFill,
	mergeQuote,
	previousSession,
	previousWeekday
} from './refreshMerge';

const candle = (day: string, close: number, extra: Partial<Candle> = {}): Candle => ({
	date: `${day}T00:00:00+05:30`,
	open: close,
	high: close,
	low: close,
	close,
	volume: 100,
	...extra
});
const quote = (date: string, extra: Partial<DayQuote> = {}): DayQuote => ({
	symbol: 'X',
	date,
	open: 101,
	high: 106,
	low: 99,
	ltp: 104,
	prevClose: 100,
	volume: 5000,
	...extra
});
// 2026-10-16 is a Friday, 10-17 a Saturday, 10-19 a Monday.
const afterClose = new Date('2026-10-19T12:00:00Z'); // 17:30 IST
const midSession = new Date('2026-10-19T06:00:00Z'); // 11:30 IST

describe('gap detection', () => {
	it('previous weekday skips the weekend', () => {
		expect(previousWeekday('2026-10-19')).toBe('2026-10-16');
		expect(previousWeekday('2026-10-20')).toBe('2026-10-19');
	});
	it('Friday to Monday is an append, not a gap', () => {
		expect(classifyGap('2026-10-16', '2026-10-19')).toBe('append');
	});
	it('same or newer stored day is current', () => {
		expect(classifyGap('2026-10-19', '2026-10-19')).toBe('current');
		expect(classifyGap('2026-10-20', '2026-10-19')).toBe('current');
	});
	it('a missed session (or a holiday in between) is a gap', () => {
		expect(classifyGap('2026-10-15', '2026-10-19')).toBe('gap');
		expect(classifyGap('2026-10-14', '2026-10-16')).toBe('gap');
	});
});

describe('holiday-aware sessions', () => {
	// 2026-10-20 (Tuesday) was an exchange holiday.
	const cal = ['2026-10-15', '2026-10-16', '2026-10-19', '2026-10-21'];
	it('previousSession skips a holiday using the calendar', () => {
		expect(previousSession('2026-10-21', cal)).toBe('2026-10-19');
		expect(previousSession('2026-10-19', cal)).toBe('2026-10-16');
	});
	it('falls back to previousWeekday without a calendar or when it is stale', () => {
		expect(previousSession('2026-10-21')).toBe('2026-10-20');
		expect(previousSession('2026-10-21', [])).toBe('2026-10-20');
		expect(previousSession('2026-10-21', cal.slice(0, 3))).toBe('2026-10-20');
	});
	it('a calendar ending the weekday before the quote day is trusted', () => {
		expect(previousSession('2026-10-21', ['2026-10-19', '2026-10-20'])).toBe('2026-10-20');
	});
	it('classifyGap appends over a holiday but a real missed session stays a gap', () => {
		expect(classifyGap('2026-10-19', '2026-10-21', cal)).toBe('append');
		expect(classifyGap('2026-10-19', '2026-10-21')).toBe('gap');
		expect(classifyGap('2026-10-16', '2026-10-21', cal)).toBe('gap');
	});
	it('mergeQuote appends across the holiday and keeps the corporate-action guard', () => {
		const now = new Date('2026-10-21T12:00:00Z');
		const r = mergeQuote([candle('2026-10-19', 100)], quote('2026-10-21'), now, cal);
		expect(r.kind).toBe('appended');
		const split = mergeQuote([candle('2026-10-19', 100)], quote('2026-10-21', { open: 40, prevClose: 40 }), now, cal);
		expect(split).toEqual({ kind: 'full', reason: 'corporate-action' });
		expect(mergeQuote([candle('2026-10-19', 100)], quote('2026-10-21'), now)).toEqual({ kind: 'full', reason: 'gap' });
	});
});

describe('isProvisionalQuote', () => {
	it('is provisional during the session and until 16:00 IST', () => {
		expect(isProvisionalQuote('2026-10-19', midSession)).toBe(true);
		expect(isProvisionalQuote('2026-10-19', new Date('2026-10-19T10:00:00Z'))).toBe(true); // 15:30 IST
	});
	it('is final after 16:00 IST, on weekends, and for an earlier session', () => {
		expect(isProvisionalQuote('2026-10-19', afterClose)).toBe(false);
		expect(isProvisionalQuote('2026-10-17', new Date('2026-10-17T06:00:00Z'))).toBe(false);
		expect(isProvisionalQuote('2026-10-16', midSession)).toBe(false);
	});
});

describe('mergeQuote', () => {
	it('appends the new session and settles yesterday with the quote prevClose', () => {
		const stored = [candle('2026-10-15', 98), candle('2026-10-16', 99.5, { provisional: true })];
		const r = mergeQuote(stored, quote('2026-10-19', { prevClose: 100 }), afterClose);
		if (r.kind !== 'appended') throw new Error(r.kind);
		expect(r.candles).toHaveLength(3);
		expect(r.candles[1]).toMatchObject({ close: 100 });
		expect(r.candles[1].provisional).toBeUndefined();
		expect(r.candles[2]).toMatchObject({
			date: '2026-10-19T00:00:00+05:30',
			open: 101,
			high: 106,
			low: 99,
			close: 104,
			volume: 5000
		});
		expect(r.candles[2].provisional).toBeUndefined();
	});
	it('marks the appended candle provisional during the session', () => {
		const r = mergeQuote([candle('2026-10-16', 100)], quote('2026-10-19'), midSession);
		if (r.kind !== 'appended') throw new Error(r.kind);
		expect(r.candles.at(-1)?.provisional).toBe(true);
	});
	it('replaces a provisional candle of the same session', () => {
		const stored = [candle('2026-10-16', 100), candle('2026-10-19', 102, { provisional: true })];
		const r = mergeQuote(stored, quote('2026-10-19', { ltp: 105 }), afterClose);
		if (r.kind !== 'appended') throw new Error(r.kind);
		expect(r.candles).toHaveLength(2);
		expect(r.candles[1]).toMatchObject({ close: 105 });
		expect(r.candles[1].provisional).toBeUndefined();
	});
	it('leaves a final candle of the same session alone', () => {
		const stored = [candle('2026-10-16', 100), candle('2026-10-19', 104)];
		expect(mergeQuote(stored, quote('2026-10-19'), afterClose)).toEqual({ kind: 'unchanged' });
	});
	it('is unchanged when the market has not moved on (weekend quote of Friday)', () => {
		const r = mergeQuote([candle('2026-10-16', 100)], quote('2026-10-16'), new Date('2026-10-17T06:00:00Z'));
		expect(r).toEqual({ kind: 'unchanged' });
	});
	it('never stores a weekend-dated quote (Saturday feed time over Friday figures)', () => {
		const stored = [candle('2026-10-15', 99), candle('2026-10-16', 100)];
		const sunday = new Date('2026-10-18T06:00:00Z');
		expect(mergeQuote(stored, quote('2026-10-17'), sunday)).toEqual({ kind: 'unchanged' });
		expect(mergeQuote(stored, quote('2026-10-18'), sunday)).toEqual({ kind: 'unchanged' });
	});
	it('falls back to a full fetch for an empty series or a gap', () => {
		expect(mergeQuote([], quote('2026-10-19'), afterClose)).toEqual({ kind: 'full', reason: 'empty' });
		expect(mergeQuote([candle('2026-10-14', 100)], quote('2026-10-19'), afterClose)).toEqual({
			kind: 'full',
			reason: 'gap'
		});
	});
	it('guards against a corporate action: open far from the last stored close', () => {
		const r = mergeQuote([candle('2026-10-16', 100)], quote('2026-10-19', { open: 50, prevClose: 50, ltp: 51 }), afterClose);
		expect(r).toEqual({ kind: 'full', reason: 'corporate-action' });
	});
	it('guards on the quote prevClose too (adjusted before the open)', () => {
		const r = mergeQuote([candle('2026-10-16', 100)], quote('2026-10-19', { open: 0, prevClose: 50, ltp: 50 }), afterClose);
		expect(r).toEqual({ kind: 'full', reason: 'corporate-action' });
	});
	it('accepts a move just under 20 percent', () => {
		const r = mergeQuote([candle('2026-10-16', 100)], quote('2026-10-19', { open: 119, prevClose: 100 }), afterClose);
		expect(r.kind).toBe('appended');
	});
	it('uses ltp when the open is zero and keeps high/low consistent', () => {
		const r = mergeQuote(
			[candle('2026-10-16', 100)],
			quote('2026-10-19', { open: 0, high: 0, low: 0, ltp: 101 }),
			afterClose
		);
		if (r.kind !== 'appended') throw new Error(r.kind);
		expect(r.candles.at(-1)).toMatchObject({ open: 101, high: 101, low: 101, close: 101 });
	});
	it('drops history older than 700 days', () => {
		const r = mergeQuote([candle('2024-01-02', 90), candle('2026-10-16', 100)], quote('2026-10-19'), afterClose);
		if (r.kind !== 'appended') throw new Error(r.kind);
		expect(r.candles.map((c) => c.date.slice(0, 10))).toEqual(['2026-10-16', '2026-10-19']);
	});
});

describe('chunk', () => {
	it('splits into runs of at most the size, keeping order', () => {
		expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
		expect(chunk([], 50)).toEqual([]);
		expect(chunk(Array.from({ length: 101 }, (_, i) => i), 50).map((c) => c.length)).toEqual([50, 50, 1]);
	});
});

describe('gap fill', () => {
	// Muhurat trading on Sunday 2026-11-08 between Friday 11-06 and Monday 11-09.
	const monday = new Date('2026-11-09T12:00:00Z'); // 17:30 IST
	const stored = [candle('2026-11-05', 98), candle('2026-11-06', 100)];
	const days = (cs: Candle[]) => cs.map((c) => c.date.slice(0, 10));

	it('asks for enough days to reach the last stored session, and none when far behind', () => {
		expect(gapFillDays('2026-11-06', monday)).toBe(8);
		expect(gapFillDays('2026-11-09', monday)).toBe(5);
		expect(gapFillDays('2026-09-01', monday)).toBeNull();
	});

	it('adds the missing sessions, special ones included, and takes the official overlap close', () => {
		const r = mergeGapFill(stored, [candle('2026-11-09', 103), candle('2026-11-06', 100.5), candle('2026-11-08', 101)], monday);
		expect(r.kind).toBe('appended');
		if (r.kind !== 'appended') return;
		expect(days(r.candles)).toEqual(['2026-11-05', '2026-11-06', '2026-11-08', '2026-11-09']);
		expect(r.candles[1].close).toBe(100.5);
		expect(r.candles.every((c) => c.date.endsWith('T00:00:00+05:30') && !c.provisional)).toBe(true);
	});

	it('marks a session still trading as provisional', () => {
		const r = mergeGapFill(stored, [candle('2026-11-06', 100), candle('2026-11-09', 101)], new Date('2026-11-09T06:00:00Z'));
		expect(r.kind === 'appended' && r.candles.at(-1)?.provisional).toBe(true);
	});

	it('needs a full refetch when the fetch does not reach the last stored session', () => {
		expect(mergeGapFill(stored, [candle('2026-11-08', 101), candle('2026-11-09', 103)], monday)).toEqual({ kind: 'full', reason: 'gap' });
		expect(mergeGapFill([], [candle('2026-11-09', 103)], monday)).toEqual({ kind: 'full', reason: 'gap' });
	});

	it('needs a full refetch when the overlap disagrees (the history was adjusted)', () => {
		expect(mergeGapFill(stored, [candle('2026-11-06', 50), candle('2026-11-09', 51)], monday)).toEqual({
			kind: 'full',
			reason: 'corporate-action'
		});
	});

	it('lets a provisional stored close differ by a normal price move', () => {
		const live = [candle('2026-11-05', 98), candle('2026-11-06', 100, { provisional: true })];
		expect(mergeGapFill(live, [candle('2026-11-06', 105), candle('2026-11-09', 106)], monday).kind).toBe('appended');
	});

	it('needs a full refetch on a corporate-action jump inside the new sessions', () => {
		expect(mergeGapFill(stored, [candle('2026-11-06', 100), candle('2026-11-08', 101), candle('2026-11-09', 40)], monday)).toEqual({
			kind: 'full',
			reason: 'corporate-action'
		});
	});
});

describe('a quote that only repeats the last session under a later date', () => {
	// HDFC Bank, December 2026: Monday the 21st closed at 868.45, Friday the 18th at 876.45.
	const stored = [
		candle('2026-12-17', 877.5),
		candle('2026-12-18', 876.45),
		candle('2026-12-21', 868.45, { open: 875, high: 877, low: 866 })
	];
	const monday = { open: 875, high: 877, low: 866, ltp: 868.45, prevClose: 876.45 };
	const repeat = { kind: 'unchanged', reason: 'not-a-session' };

	it('is refused before the open: the real Monday close stays', () => {
		expect(mergeQuote(stored, quote('2026-12-22', monday), new Date('2026-12-22T07:30:00+05:30'))).toEqual(repeat);
	});
	it('is refused during the day too, as on a holiday', () => {
		expect(mergeQuote(stored, quote('2026-12-22', monday), new Date('2026-12-22T11:00:00+05:30'))).toEqual(repeat);
	});
	it('is refused for a stock with no trade yet today', () => {
		const q = quote('2026-12-22', { open: 0, high: 0, low: 0, ltp: 868.45, prevClose: 868.45, volume: 0 });
		expect(mergeQuote(stored, q, new Date('2026-12-22T09:20:00+05:30'))).toEqual(repeat);
	});
	it('still appends the real next session', () => {
		const q = quote('2026-12-22', { open: 868, high: 870, low: 862, ltp: 864.7, prevClose: 868.45 });
		const r = mergeQuote(stored, q, new Date('2026-12-22T11:00:00+05:30'));
		expect(r.kind === 'appended' && r.candles.slice(-2).map((c) => c.close)).toEqual([868.45, 864.7]);
	});
	it('still appends after two equal closes when the day itself differs', () => {
		const flat = [candle('2026-12-18', 100), candle('2026-12-21', 100)];
		const q = quote('2026-12-22', { open: 100, high: 103, low: 99, ltp: 102, prevClose: 100 });
		expect(mergeQuote(flat, q, new Date('2026-12-22T11:00:00+05:30')).kind).toBe('appended');
	});
	it('finds the copied close on a bad day only', () => {
		const bad = [candle('2026-12-17', 5), candle('2026-12-18', 5), candle('2026-12-21', 5), candle('2026-12-22', 6)];
		expect(flatCandleIndex(bad, new Set(['2026-12-21']))).toBe(2);
		expect(flatCandleIndex(bad, new Set(['2026-12-22']))).toBe(-1);
		expect(flatCandleIndex(bad, new Set())).toBe(-1);
	});
});
