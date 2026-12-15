import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cheerio from 'cheerio';
import { detectBasis, extractAnnual, fetchCompanyFinancials, showsStandaloneYears } from './scraper';
import { fetchScreenerPage } from './trackerFinancials';

const page = (sub: string) =>
	cheerio.load(`<section id="profit-loss"><h2>Profit &amp; Loss</h2><p class="sub">${sub}</p></section>`);

describe('detectBasis', () => {
	it('reads the basis even when Screener wraps the text across lines', () => {
		expect(detectBasis(page('\n    \n      Consolidated\n      Figures in Rs. Crores / <a>View Standalone</a>'))).toBe(
			'consolidated'
		);
		expect(detectBasis(page('Standalone\n Figures in Rs. Crores / <a>View Consolidated</a>'))).toBe('standalone');
	});
	it('treats a page with no basis marker as standalone only', () => {
		expect(detectBasis(page('Figures in Rs. Crores'))).toBe('standalone_only');
	});
});

const table = (id: string, labels: string[], rows: [string, (string | number)[]][]) =>
	`<section id="${id}"><table><thead><tr><th></th>${labels.map((l) => `<th>${l}</th>`).join('')}</tr></thead><tbody>${rows
		.map(([name, cells]) => `<tr><td class="text">${name}</td>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`)
		.join('')}</tbody></table></section>`;

describe('extractAnnual', () => {
	const $ = cheerio.load(
		table('profit-loss', ['Mar 2024', 'Mar 2025', 'TTM'], [
			['Sales&nbsp;+', ['1,000', '1,200', '1,300']],
			['OPM %', ['20%', '22%', '23%']],
			['Net Profit&nbsp;+', ['100', '150', '160']]
		]) +
			table('balance-sheet', ['Mar 2024', 'Mar 2025'], [
				['Equity Capital', [10, 10]],
				['Reserves', [490, 590]],
				['Borrowings&nbsp;+', [200, '150']],
				['Fixed Assets&nbsp;+', [300, 330]],
				['CWIP', [20, '40']]
			]) +
			table('ratios', ['Mar 2024', 'Mar 2025'], [['ROCE %', ['18%', '21%']]])
	);
	it('joins the three tables by year label and leaves TTM out', () => {
		expect(extractAnnual($)).toEqual([
			{ label: 'Mar 2024', sales: 1000, opmPct: 20, netProfit: 100, equity: 500, borrowings: 200, fixedAssets: 300, cwip: 20, roce: 18 },
			{ label: 'Mar 2025', sales: 1200, opmPct: 22, netProfit: 150, equity: 600, borrowings: 150, fixedAssets: 330, cwip: 40, roce: 21 }
		]);
	});
	it('reads Sales, not the "Sales growth" row Screener lists right below it', () => {
		const rows = extractAnnual(
			cheerio.load(
				table('profit-loss', ['Mar 2024', 'Mar 2025'], [
					['Sales&nbsp;+', ['46,447', '66,231']],
					['Sales growth', ['90%', '42%']],
					['Net Profit&nbsp;+', ['76', '227']]
				])
			)
		);
		expect(rows.map((r) => r.sales)).toEqual([46447, 66231]);
	});
	it('leaves lines null when a table is absent', () => {
		const rows = extractAnnual(cheerio.load(table('profit-loss', ['Mar 2025'], [['Sales', [5]]])));
		expect(rows).toEqual([
			{ label: 'Mar 2025', sales: 5, opmPct: null, netProfit: null, equity: null, borrowings: null, fixedAssets: null, cwip: null, roce: null }
		]);
	});
});

/** Screener's group page marks a year "(S)" when it only has that company's stand-alone figures for it. */
describe('companies without group accounts', () => {
	const statements = (labels: string[], sales: number[], extra = '') =>
		`<div id="top"><h1>Example Ltd</h1></div>${extra}` +
		table('profit-loss', labels, [['Sales&nbsp;+', sales], ['Net Profit&nbsp;+', sales]]) +
		table('quarters', labels, [['Sales&nbsp;+', sales], ['Net Profit&nbsp;+', sales]]);
	const marked = (l: string) => `${l}\n (S)`;
	const industry = '<a title="Industry">Other Bank</a>';
	const serve = (group: string, plain: string) => {
		const request = vi.fn(async (url: string) => new Response(url.includes('/consolidated/') ? group : plain));
		vi.stubGlobal('fetch', request);
		return request;
	};

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 15) });
		vi.stubGlobal('setTimeout', (run: () => void) => {
			run();
			return 0;
		});
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it('looks at the newest financial year, not TTM', () => {
		const shows = (labels: string[]) => showsStandaloneYears(cheerio.load(statements(labels, labels.map(() => 1))));
		expect(shows([marked('Mar 2025'), marked('Mar 2026')])).toBe(true);
		expect(shows([marked('Mar 2025'), marked('Mar 2026'), 'TTM'])).toBe(true);
		expect(shows([marked('Mar 2025'), 'Mar 2026'])).toBe(false);
		expect(shows(['Mar 2025', 'Mar 2026', 'TTM'])).toBe(false);
		expect(shows([])).toBe(false);
	});

	it('reads the plain page, which has clean years and the industry', async () => {
		serve(
			statements([marked('Mar 2025'), marked('Mar 2026')], [100, 120]),
			statements(['Mar 2025', 'Mar 2026', 'TTM'], [100, 120, 130], industry)
		);
		const data = await fetchCompanyFinancials('ONLYONE');
		expect(data.annual?.map((r) => [r.label, r.sales])).toEqual([['Mar 2025', 100], ['Mar 2026', 120]]);
		expect(data.quarters[0].label).toBe('Mar 2025');
		expect(data.industry).toBe('Other Bank');
		expect(data.basis).toBe('standalone_only');
	});

	it('keeps group figures when only older years are stand-alone', async () => {
		const request = serve(
			statements([marked('Mar 2025'), 'Mar 2026'], [100, 900]),
			statements(['Mar 2025', 'Mar 2026'], [100, 120])
		);
		const data = await fetchCompanyFinancials('NEWGROUP');
		expect(request).toHaveBeenCalledOnce();
		expect(data.annual?.at(-1)).toMatchObject({ label: 'Mar 2026', sales: 900 });
	});

	it('keeps the group page when the plain page has no statements', async () => {
		serve(statements([marked('Mar 2025'), marked('Mar 2026')], [100, 120]), statements([], []));
		expect((await fetchCompanyFinancials('NOPLAIN')).annual).toHaveLength(2);
	});

	it('switches when group accounts stopped and the plain page has a newer year', async () => {
		const group = statements(['Mar 2024', 'Mar 2025'], [100, 110]);
		const plain = statements(['Mar 2024', 'Mar 2025', 'Mar 2026', 'TTM'], [90, 95, 120, 125]);
		serve(group, plain);
		const data = await fetchCompanyFinancials('CERA');
		// Every year comes from the same page, so growth never mixes the two kinds.
		expect(data.annual?.map((r) => r.sales)).toEqual([90, 95, 120]);
		expect(data.basis).toBe('standalone');
		expect((await fetchScreenerPage('CERA')).result.get_financials_profit_loss.years).toContain('Mar 2026');
	});

	it('keeps overdue group figures when the plain page is no newer', async () => {
		serve(statements(['Mar 2024', 'Mar 2025'], [100, 110]), statements(['Mar 2024', 'Mar 2025'], [90, 95]));
		const data = await fetchCompanyFinancials('LATE');
		expect(data.annual?.at(-1)?.sales).toBe(110);
		expect((await fetchScreenerPage('LATE')).result.get_financials_profit_loss.rows[0].values).toEqual(['100', '110']);
	});

	it('does not ask for the plain page while the group figures are current', async () => {
		const request = serve(statements(['Mar 2025', 'Mar 2026'], [100, 110]), statements(['Mar 2026'], [90]));
		await fetchCompanyFinancials('CURRENT');
		expect(request).toHaveBeenCalledOnce();
	});

	it('gives the concall and Master Tracker readers the plain page too', async () => {
		serve(
			statements([marked('Mar 2025'), marked('Mar 2026')], [100, 120]),
			statements(['Mar 2025', 'Mar 2026'], [100, 120])
		);
		expect((await fetchScreenerPage('ONLYONE')).result.get_financials_profit_loss.years).toEqual(['Mar 2025', 'Mar 2026']);
		serve(statements([marked('Mar 2025'), marked('Mar 2026')], [100, 120]), statements([], []));
		expect((await fetchScreenerPage('NOPLAIN')).result.get_financials_profit_loss.years).toHaveLength(2);
	});
});
