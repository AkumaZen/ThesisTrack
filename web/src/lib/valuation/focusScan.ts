/**
 * The Focus scan: the team's own screen for size, growth, margin and momentum together
 * (docs/plans/1-2-focus-scan.md). The thresholds are the user's decision, not engineering defaults.
 * Pure: every page that shows this scan calls `focusVerdict`, so they cannot disagree.
 */
import type { FundamentalMetrics } from './fundamentals';
import { SCANNER_MAX_MCAP_CR } from './mcapUniverse.js';
import type { PresetMetrics } from './presetScans';
import { monthIndex } from './quarters';
import type { Stage } from './stageScan';

/** Average market cap in Rs crore: this or more, and below the scanner's own upper limit. */
export const FOCUS_MIN_MCAP_CR = 1000;
export const FOCUS_MAX_MCAP_CR = SCANNER_MAX_MCAP_CR;
/** Growth a year over three financial years, %. Strictly above. */
export const FOCUS_SALES_CAGR_PCT = 30;
export const FOCUS_PROFIT_CAGR_PCT = 20;
/** Operating margin of the latest financial year, %. This or more. */
export const FOCUS_OPM_PCT = 15;
/** Yearly figures older than this many months do not count. */
export const FOCUS_MAX_STATEMENT_MONTHS = 18;
/** A stage needs a 200-day average, so fewer sessions than this cannot be classified. */
const MIN_SESSIONS = 200;

export const isStage2 = (s: Stage | null) => s === 'Stage 2 Advancing' || s === 'Confirmed Stage 2 Breakout';

export interface FocusInput {
	stage: Stage | null;
	metrics: PresetMetrics | null | undefined;
	fundamentals?: FundamentalMetrics | null;
	/** Six-month average market cap in Rs crore; null when the company is not on the market cap list. */
	mcapCr?: number | null;
}

export type FocusVerdict =
	| { result: 'outside' | 'fails' | 'passes' }
	/** Nothing known fails, but these figures are missing. */
	| { result: 'unjudged'; reasons: string[] };

export const inFocusRange = (mcapCr: number | null | undefined) =>
	mcapCr != null && mcapCr >= FOCUS_MIN_MCAP_CR && mcapCr < FOCUS_MAX_MCAP_CR;

// Growth figures are computed, so a value exactly on a threshold can land a hair above it.
const above = (v: number, min: number) => v > min + 1e-9;

/** A known failure beats a missing figure: only a company that could still pass is "unjudged". */
export function focusVerdict(input: FocusInput, now: Date = new Date()): FocusVerdict {
	if (!inFocusRange(input.mcapCr)) return { result: 'outside' };
	const reasons: string[] = [];
	let fails = false;

	const f = input.fundamentals;
	const year = f?.yearLabel ? monthIndex(f.yearLabel) : null;
	// Banks, lenders, insurers and brokers: an operating margin does not mean the same thing for them.
	if (f?.lenderOrBroker) fails = true;
	if (!f || year == null) reasons.push('No yearly statements');
	else if (now.getFullYear() * 12 + now.getMonth() - year > FOCUS_MAX_STATEMENT_MONTHS) reasons.push('Old yearly statements');
	else {
		if (f.salesCagr3 != null && !above(f.salesCagr3, FOCUS_SALES_CAGR_PCT)) fails = true;
		if (f.profitCagr3 != null && !above(f.profitCagr3, FOCUS_PROFIT_CAGR_PCT)) fails = true;
		// A loss in the latest year is not growth, whatever the year it is compared with.
		if (f.profitLatest != null && f.profitLatest <= 0) fails = true;
		if (f.salesCagr3 == null || f.profitCagr3 == null) {
			reasons.push(f.profitBase3 != null && f.profitBase3 <= 0 ? 'Growth measured from a loss' : 'No 3-year growth');
		}
		if (f.opmPct == null) reasons.push('No operating margin');
		else if (f.opmPct < FOCUS_OPM_PCT) fails = true;
	}

	const m = input.metrics;
	if (!m || input.stage == null) reasons.push('No stored prices');
	else if (m.sessions < MIN_SESSIONS || m.ret6m == null) reasons.push('Short price history');
	else {
		if (!isStage2(input.stage)) fails = true;
		// No fallback to a rank inside our universe: beating the index cannot be known without the index.
		if (m.bench6m == null) reasons.push('No Nifty 500 history');
		else if (!(m.ret6m > m.bench6m)) fails = true;
	}

	if (fails) return { result: 'fails' };
	return reasons.length ? { result: 'unjudged', reasons } : { result: 'passes' };
}

/** The figures behind the answer, in one line. Empty when there are none. */
export function focusDetail(input: FocusInput): string {
	const n = (v: number, d = 1) => v.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
	const s = (v: number) => `${v > 0 ? '+' : ''}${n(v)}%`;
	const f = input.fundamentals;
	const m = input.metrics;
	const parts: string[] = [];
	if (f?.salesCagr3 != null && f.profitCagr3 != null) {
		parts.push(`Sales ${s(f.salesCagr3)}, profit ${s(f.profitCagr3)} a year (3 years to ${f.yearLabel}).`);
	}
	if (f?.opmPct != null) parts.push(`Margin ${n(f.opmPct, 0)}%.`);
	if (m?.ret6m != null && m.bench6m != null) {
		const lead = m.ret6m - m.bench6m;
		parts.push(`${n(Math.abs(lead))} points ${lead >= 0 ? 'ahead of' : 'behind'} Nifty 500 over 6 months.`);
	}
	return parts.join(' ');
}
