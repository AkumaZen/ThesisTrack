import * as cheerio from 'cheerio';
import { needsPlainPage, preferPlainPage } from './scraper';

/** One Screener statement section as reported: period headings plus labelled rows. */
export function screenerTable($: cheerio.CheerioAPI, section: string) {
	const element = $(`#${section} table`).first();
	const years = element.find('thead th').toArray().slice(1).map((cell) => $(cell).text().trim());
	const rows = element.find('tbody tr').toArray().map((row) => ({
		label: $(row).find('td').first().text().replace(/\s+/g, ' ').trim(),
		values: $(row).find('td').toArray().slice(1).map((cell) => $(cell).text().replace(/\s+/g, ' ').trim())
	})).filter((row) => row.label && row.values.length);
	return { years, rows };
}

/** In-process Screener adapter: complete statements, preserving reported labels and blanks. */
export function parseTrackerFinancials(html: string, url: string) {
	const $ = cheerio.load(html);
	const table = (section: string) => screenerTable($, section);
	const metrics = $('#top-ratios li').toArray().map((item) => $(item).text().replace(/\s+/g, ' ').trim());
	const links = $('#company-info a, .company-links a').toArray().map((a) => ({ title: $(a).text().trim(), url: $(a).attr('href') ?? '' }));
	// Concall rows read "Jul 2026 | Transcript | AI Summary | PPT": the month the call was held, then its documents.
	const concalls = $('.documents.concalls li').toArray().flatMap((row) => {
		const date = $(row).children('div').first().text().trim();
		return $(row).find('a[href]').toArray().flatMap((a) => {
			const kind = $(a).text().trim();
			const title = kind === 'Transcript' ? 'Concall Transcript' : kind === 'PPT' ? 'Investor Presentation' : '';
			return title ? [{ date, title, url: $(a).attr('href') ?? '' }] : [];
		});
	});
	// Screener's exchange links sit in responsive header rows, outside company-info.
	const bse = $('a[href*="bseindia.com/stock-share-price/"]').first().attr('href')?.match(/\b(\d{6})\b/)?.[1];
	return {
		get_company_overview: { name: $('h1').first().text().trim(), bse_code: bse, url, metrics, basis: $('#profit-loss .sub').text().trim(), fetchedAt: new Date().toISOString() },
		get_quarterly_results: table('quarters'),
		get_financials_profit_loss: table('profit-loss'),
		get_financials_balance_sheet: table('balance-sheet'),
		get_financials_cash_flow: table('cash-flow'),
		get_document_list: { links, concalls }
	};
}

/** Fetches the company page (consolidated first; scraper.ts decides when the plain page is better) and parses it; the HTML is returned for extra sections such as ratios. */
export async function fetchScreenerPage(symbol: string) {
	if (!/^[A-Z0-9&_.-]{1,40}$/i.test(symbol)) throw new Error('Invalid company identifier');
	const base = `https://www.screener.in/company/${encodeURIComponent(symbol)}/`;
	let groupPage: { result: ReturnType<typeof parseTrackerFinancials>; html: string; $: cheerio.CheerioAPI } | null = null;
	for (const url of [base + 'consolidated/', base]) {
		const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html' }, signal: AbortSignal.timeout(30000) });
		if (response.status === 404) continue;
		if (!response.ok) throw new Error(`Financial source returned HTTP ${response.status}`);
		const html = await response.text();
		const result = parseTrackerFinancials(html, url);
		if (result.get_quarterly_results.years.length && result.get_financials_profit_loss.years.length) {
			const $ = cheerio.load(html);
			if (url === base ? !groupPage || preferPlainPage(groupPage.$, $) : !needsPlainPage($)) return { result, html };
			groupPage ??= { result, html, $ };
		}
	}
	if (groupPage) return { result: groupPage.result, html: groupPage.html };
	throw new Error('No reported financial statements found for this company');
}

export async function nativeTrackerFinancials(symbol: string) {
	return (await fetchScreenerPage(symbol)).result;
}
