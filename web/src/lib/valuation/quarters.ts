/** Quarter labels and growth maths shared by the preset scans, the fundamentals and the results table. Pure. */

export interface QuarterRow {
	label: string; // "Jun 2026"
	sales: number | null;
	netProfit: number | null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Jun 2026" -> a running month number, or null when the label is not that shape. */
export function monthIndex(label: string): number | null {
	const m = /^([A-Za-z]{3})\w*\s+(\d{4})$/.exec(label.trim());
	if (!m) return null;
	const month = MONTHS.indexOf(m[1].toLowerCase());
	return month < 0 ? null : Number(m[2]) * 12 + month;
}

/** Screener writes "Mar 2026 (S)" on its group-accounts page for a period it only has stand-alone figures for.
 *  `monthIndex` refuses that label on purpose: one table can mix both kinds, and growth from a stand-alone
 *  year to a group year is not growth. The scrapers read the stand-alone page instead (showsStandaloneYears). */
export const isStandaloneMarked = (label: string) => /\(S\)\s*$/.test(label);

export function growthPct(now: number | null, then: number | null): number | null {
	if (now == null || then == null || !(then > 0)) return null;
	return (now / then - 1) * 100;
}

