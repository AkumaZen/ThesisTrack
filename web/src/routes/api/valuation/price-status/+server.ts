import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getUpdateTimes } from '$lib/valuation/server/intradayPrices';

// When stored prices and breadth last changed. Open pages ask once a minute (livePrices.ts) and reload
// their figures only when a time moved, so this stays one small read.
export const GET: RequestHandler = async () =>
	json(await getUpdateTimes(), { headers: { 'cache-control': 'no-store' } });
