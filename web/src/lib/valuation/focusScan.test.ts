import { describe, expect, it } from 'vitest';
import { focusDetail, focusVerdict, type FocusInput } from './focusScan';
import { computeFundamentalMetrics, statementsDue, type AnnualRow } from './fundamentals';
import { matchedPresets, passesPreset, presetDetail, type PresetMetrics } from './presetScans';

const NOW = new Date(2026, 11, 15);
const LABELS = ['Mar 2023', 'Mar 2024', 'Mar 2025', 'Mar 2026'];

/** Four years ending in `sales` and `profit`, both 100 three years earlier. */
function statements(opts: { sales?: number; profit?: number | null; baseProfit?: number; opm?: number | null; labels?: string[]; industry?: string } = {}) {
	const { sales = 300, profit = 250, baseProfit = 100, opm = 25, labels = LABELS, industry = 'Aerospace & Defense' } = opts;
	const annual: AnnualRow[] = labels.map((label, i) => ({
		label,
		sales: i === labels.length - 1 ? sales : 100,
		netProfit: i === labels.length - 1 ? profit : baseProfit,
		opmPct: i === labels.length - 1 ? opm : 10,
		equity: null,
		borrowings: null,
		fixedAssets: null,
		cwip: null,
		roce: null
	}));
	return computeFundamentalMetrics({ annual, industry });
}

const prices = (over: Partial<PresetMetrics> = {}): PresetMetrics => ({
	sessions: 300, close: 100, prevClose: 99, high52: 150, volume: 1, avgVolume50: 1, breakoutAge: null, breakoutLevel: null,
	ret3m: 0, ret6m: 20, bench3m: 0, bench6m: 7, ...over
});

const company = (over: Partial<FocusInput> = {}): FocusInput => ({
	stage: 'Stage 2 Advancing', metrics: prices(), fundamentals: statements(), mcapCr: 2151, ...over
});
const result = (over: Partial<FocusInput> = {}) => focusVerdict(company(over), NOW).result;
const reasons = (over: Partial<FocusInput>) => {
	const v = focusVerdict(company(over), NOW);
	return v.result === 'unjudged' ? v.reasons : v.result;
};

describe('focusVerdict', () => {
	it('passes a company that clears all four tests', () => {
		expect(result()).toBe('passes');
		expect(result({ stage: 'Confirmed Stage 2 Breakout' })).toBe('passes');
	});

	it('includes Rs 1,000 crore and excludes Rs 20,000 crore', () => {
		expect(result({ mcapCr: 1000 })).toBe('passes');
		expect(result({ mcapCr: 999.99 })).toBe('outside');
		expect(result({ mcapCr: 19999.99 })).toBe('passes');
		expect(result({ mcapCr: 20000 })).toBe('outside');
		expect(result({ mcapCr: null })).toBe('outside');
	});

	it('needs growth above the thresholds, not on them', () => {
		// 100 to 219.7 is exactly 30% a year; 100 to 172.8 is exactly 20%.
		expect(result({ fundamentals: statements({ sales: 219.7 }) })).toBe('fails');
		expect(result({ fundamentals: statements({ sales: 221 }) })).toBe('passes');
		expect(result({ fundamentals: statements({ profit: 172.8 }) })).toBe('fails');
		expect(result({ fundamentals: statements({ profit: 174 }) })).toBe('passes');
	});

	it('accepts a margin of exactly 15%', () => {
		expect(result({ fundamentals: statements({ opm: 15 }) })).toBe('passes');
		expect(result({ fundamentals: statements({ opm: 14 }) })).toBe('fails');
	});

	it('needs Stage 2 and a lead over the Nifty 500', () => {
		expect(result({ stage: 'Near Stage 2 Breakout' })).toBe('fails');
		expect(result({ stage: 'Stage 4' })).toBe('fails');
		expect(result({ metrics: prices({ ret6m: 7, bench6m: 7 }) })).toBe('fails');
		expect(result({ metrics: prices({ ret6m: -2, bench6m: -5 }) })).toBe('passes');
	});

	it('leaves out banks, lenders, insurers and brokers', () => {
		for (const industry of ['Private Sector Bank', 'Non Banking Financial Company (NBFC)', 'General Insurance', 'Stockbroking & Allied', 'Microfinance Institutions', 'Holding Company', 'Investment Company', 'Capital Markets', 'Housing Finance Company', 'Other Bank', 'Life Insurance', 'Financial Products Distributor']) {
			expect(result({ fundamentals: statements({ industry }) }), industry).toBe('fails');
		}
	});

	it('lets a known failure beat a missing figure', () => {
		expect(result({ fundamentals: statements({ sales: 116, opm: null }) })).toBe('fails');
		expect(result({ fundamentals: null, stage: 'Stage 4' })).toBe('fails');
		expect(result({ fundamentals: statements({ opm: 5 }), metrics: null })).toBe('fails');
	});

	it('says which figure is missing when nothing known fails', () => {
		expect(reasons({ fundamentals: statements({ opm: null }) })).toEqual(['No operating margin']);
		expect(reasons({ fundamentals: null })).toEqual(['No yearly statements']);
		expect(reasons({ fundamentals: statements({ labels: LABELS.slice(1) }) })).toEqual(['No 3-year growth']);
		expect(reasons({ fundamentals: statements({ labels: ['Mar 2021', 'Mar 2024', 'Mar 2025', 'Mar 2026'] }) })).toEqual(['No 3-year growth']);
		expect(reasons({ fundamentals: statements({ baseProfit: -10 }) })).toEqual(['Growth measured from a loss']);
		expect(reasons({ metrics: prices({ sessions: 150 }), stage: 'Not classified / insufficient data' })).toEqual(['Short price history']);
		expect(reasons({ metrics: null, stage: null })).toEqual(['No stored prices']);
		expect(reasons({ metrics: prices({ bench6m: null }) })).toEqual(['No Nifty 500 history']);
		expect(reasons({ fundamentals: null, metrics: null })).toEqual(['No yearly statements', 'No stored prices']);
	});

	it('fails a company that lost money in the latest year', () => {
		expect(result({ fundamentals: statements({ profit: -5 }) })).toBe('fails');
		expect(result({ fundamentals: statements({ profit: -5, baseProfit: -10 }) })).toBe('fails');
	});

	it('stops counting statements after 18 months', () => {
		expect(focusVerdict(company(), new Date(2027, 8, 30)).result).toBe('passes');
		expect(focusVerdict(company(), new Date(2027, 9, 1))).toEqual({ result: 'unjudged', reasons: ['Old yearly statements'] });
	});

	it('passes extreme growth and shows the real figure', () => {
		const input = company({ fundamentals: statements({ sales: 758000 }) });
		expect(focusVerdict(input, NOW).result).toBe('passes');
		expect(focusDetail(input)).toContain('Sales +1,864');
	});
});

describe('the focus preset', () => {
	it('agrees with the verdict and lists first', () => {
		// Built around today, so the test does not expire with its own statements.
		const y = new Date().getFullYear() - 1;
		const fresh = company({ fundamentals: statements({ labels: [y - 3, y - 2, y - 1, y].map((n) => `Dec ${n}`) }) });
		expect(passesPreset('focus', fresh)).toBe(true);
		expect(matchedPresets(fresh)[0]).toBe('focus');
		expect(passesPreset('focus', { ...fresh, mcapCr: undefined })).toBe(false);
	});
	it('explains a match in one line', () => {
		expect(presetDetail('focus', company())).toBe(
			'Sales +44.2%, profit +35.7% a year (3 years to Mar 2026). Margin 25%. 13.0 points ahead of Nifty 500 over 6 months.'
		);
		expect(presetDetail('focus', { stage: null, metrics: null })).toBe('');
	});
});

describe('statementsDue', () => {
	const day = 24 * 60 * 60 * 1000;
	const at = (y: number, m: number) => new Date(y, m, 5).getTime();
	it('asks again from July for a March year, once every 30 days', () => {
		const july = at(2027, 6);
		expect(statementsDue('Mar 2026', at(2026, 11), at(2027, 5))).toBe(false);
		expect(statementsDue('Mar 2026', at(2026, 11), july)).toBe(true);
		expect(statementsDue('Mar 2026', july - 29 * day, july)).toBe(false);
		expect(statementsDue('Mar 2026', july - 31 * day, july)).toBe(true);
		expect(statementsDue('Mar 2027', at(2026, 11), july)).toBe(false);
	});
	it('asks again after a day for a record stored with stand-alone marks in its years', () => {
		const now = at(2026, 11);
		expect(statementsDue('Mar 2026\n (S)', now - 2 * day, now)).toBe(true);
		expect(statementsDue('Mar 2026\n (S)', now - day / 2, now)).toBe(false);
	});
	it('leaves a record without a readable year alone', () => {
		expect(statementsDue(null, 0)).toBe(false);
		expect(statementsDue('TTM', 0)).toBe(false);
	});
});
