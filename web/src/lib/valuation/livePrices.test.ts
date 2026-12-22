import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECK_EVERY_MS, watchUpdates } from './livePrices';

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
let at = 1;
const ask = vi.fn(async () => new Response(JSON.stringify({ pricesAt: at, breadthAt: null })));

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('document', page);
	vi.stubGlobal('fetch', ask);
	page.visibilityState = 'visible';
	at = 1;
	ask.mockClear();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('watchUpdates', () => {
	it('speaks up only when the time moved', async () => {
		const seen = vi.fn();
		const stop = watchUpdates('pricesAt', 1, seen);
		await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
		expect(seen).not.toHaveBeenCalled();
		at = 2;
		await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 3);
		expect(seen.mock.calls).toEqual([[2]]);
		stop();
	});
	it('asks nothing while hidden, at once when shown, and nothing after stop', async () => {
		page.visibilityState = 'hidden';
		const stop = watchUpdates('pricesAt', 1, () => {});
		await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 2);
		expect(ask).not.toHaveBeenCalled();
		page.visibilityState = 'visible';
		page.dispatchEvent(new Event('visibilitychange'));
		expect(ask).toHaveBeenCalledTimes(1);
		stop();
		await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 2);
		expect(ask).toHaveBeenCalledTimes(1);
	});
});
