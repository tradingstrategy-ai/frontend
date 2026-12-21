/**
 * Browser fetch of a vault's share price and TVL series for `VaultPriceChart`.
 *
 * `/vaults/<id>/metrics` answers 503 after 15 s while a cold query carries on and fills its
 * cache, so one retry after a short wait usually succeeds. The caller passes an `AbortSignal`
 * and aborts it when the chart moves to another vault: the wait and both requests then stop,
 * so a late answer for the previous vault cannot replace the new vault's data.
 */

export type VaultMetricsResponse = {
	price: [number, number | null][];
	tvl: [number, number][];
};

export const METRICS_RETRY_DELAY_MS = 3_000;

/** Resolve after `ms`, or reject with the abort reason as soon as `signal` aborts. */
function delay(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		signal.throwIfAborted();
		const timer = setTimeout(resolve, ms);
		signal.addEventListener(
			'abort',
			() => {
				clearTimeout(timer);
				reject(signal.reason);
			},
			{ once: true }
		);
	});
}

/**
 * Fetch `/vaults/<id>/metrics.bin`, retrying once after a 503.
 *
 * @param vaultId vault id, e.g. `146-0x94e8…`
 * @param signal aborts the wait and both requests
 * @param fetchFn injectable for tests
 * @param retryDelayMs wait before the retry
 * @throws when the request fails, the answer is not OK after the retry, or `signal` aborts
 */
export async function fetchVaultMetrics(
	vaultId: string,
	signal: AbortSignal,
	fetchFn: typeof fetch = fetch,
	retryDelayMs = METRICS_RETRY_DELAY_MS
): Promise<VaultMetricsResponse> {
	const url = `/vaults/${vaultId}/metrics.bin`;
	let resp = await fetchFn(url, { signal });
	if (resp.status === 503) {
		await delay(retryDelayMs, signal);
		resp = await fetchFn(url, { signal });
	}
	if (!resp.ok) throw new Error(`Vault metrics request failed: ${resp.status}`);
	return resp.json();
}
