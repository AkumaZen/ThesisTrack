import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireCronSecret } from '$lib/server/cron';
import { runPriceChecks } from '$lib/valuation/server/alertChecks';

// Cron stand-in (deploy/cron/crontab) for the in-process 10-minute price-vs-fair-value check (see hooks.server.ts).
// runPriceChecks skips itself outside market hours.

export const GET: RequestHandler = async ({ request }) => {
	requireCronSecret(request);
	return json(await runPriceChecks());
};
