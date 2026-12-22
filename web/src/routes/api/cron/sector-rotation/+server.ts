import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireCronSecret } from '$lib/server/cron';
import { PRICE_BUDGET_MS, warmAllSectors } from '$lib/valuation/server/sectorRotationScheduler';
import { holdPriceLease, markBreadthUpdated, markPricesUpdated } from '$lib/valuation/server/intradayPrices';
import { refreshBreadth } from '$lib/valuation/server/breadthStore';
import { appendDailyBreadth } from '$lib/valuation/server/breadthDmaStore';
import { runScanSnapshots } from '$lib/valuation/server/scanSnapshotJob';

// Cron stand-in for the in-process price refresh (see hooks.server.ts): each weekday after the
// close, plus later catch-up runs (deploy/cron/crontab). Every symbol is cached
// as soon as it is fetched and the stalest go first, so a run that hits its time budget leaves the
// caches warmer and the next run carries on from there; a run with nothing stale is cheap (one
// quote request per 50 symbols).

export const GET: RequestHandler = async ({ request }) => {
	requireCronSecret(request);
	const started = Date.now();
	// Same lease as the background price passes, so the two never run at once.
	const release = await holdPriceLease();
	let prices: Awaited<ReturnType<typeof warmAllSectors>> | null = null;
	try {
		prices = await warmAllSectors({ deadline: started + PRICE_BUDGET_MS });
		// A run in which every price failed must not claim the prices are new.
		if (prices.updated > 0) await markPricesUpdated().catch(() => {});
	} finally {
		await release();
	}
	const pricesMs = Date.now() - started;
	// With the prices fresh, update the stored market breadth and the saved scans' daily snapshots. Each is
	// best effort: neither may make the price refresh report a failure.
	const breadth = await refreshBreadth().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
	// The whole-market % below 50 DMA: append today's close for every stored symbol and recompute.
	const breadthAll = await appendDailyBreadth().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
	if (prices.updated > 0) await markBreadthUpdated().catch(() => {});
	const scans = await runScanSnapshots().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
	return json({ ok: true, ms: Date.now() - started, pricesMs, prices, breadth, breadthAll, scans });
};
