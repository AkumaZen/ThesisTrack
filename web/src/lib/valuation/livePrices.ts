// Keeps an open page current without anyone pressing Refresh: asks the server once a minute when prices
// last changed and tells the page when that moved. Nothing is asked while the tab is hidden; coming
// back to it asks at once.

export interface UpdateTimes {
	pricesAt: number | null;
	breadthAt: number | null;
}

export const CHECK_EVERY_MS = 60_000;

/** Calls `onChange` with the new time whenever `field` differs from `known` (then from the last one
 *  seen). Returns a stop function, so it can be the body of an `$effect`. */
export function watchUpdates(field: keyof UpdateTimes, known: number | null, onChange: (at: number) => void): () => void {
	let seen = known;
	let stopped = false;
	let asking = false;
	async function check() {
		if (stopped || asking || document.visibilityState === 'hidden') return;
		asking = true;
		try {
			const res = await fetch('/api/valuation/price-status');
			if (!res.ok) return;
			const at = ((await res.json()) as UpdateTimes)[field];
			if (stopped || !at || at === seen) return;
			seen = at;
			onChange(at);
		} catch {
			// Offline or a restart: the next minute asks again.
		} finally {
			asking = false;
		}
	}
	const timer = setInterval(() => void check(), CHECK_EVERY_MS);
	const onVisible = () => void check();
	document.addEventListener('visibilitychange', onVisible);
	void check();
	return () => {
		stopped = true;
		clearInterval(timer);
		document.removeEventListener('visibilitychange', onVisible);
	};
}
