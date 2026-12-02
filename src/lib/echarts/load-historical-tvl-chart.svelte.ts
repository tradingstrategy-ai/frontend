import { page } from '$app/state';
import { chartDataUrl } from '$lib/helpers/edge-cache';
import { fetchHistoricalTvl } from './fetch-historical-tvl';
import type { HistoricalTvlPayload } from './historical-tvl';

/**
 * Request weekly history for All-time and keep daily history once a short range is requested.
 *
 * @param endpoint Resolved chart-data path with its version query parameter.
 */
export function loadHistoricalTvlChart<T extends HistoricalTvlPayload>(endpoint: string) {
	const fullUrl = chartDataUrl(endpoint);
	const weeklyUrl = `${fullUrl}&resolution=weekly`;
	let weeklyData = $state.raw<T | null>(null);
	let fullData = $state.raw<T | null>(null);
	let loadError = $state<{ needsDaily: boolean; message: string } | null>(null);
	const history = $derived(page.url.searchParams.get('history'));
	const needsDaily = $derived(history === '1y' || history === '3m');
	const requestedData = $derived(needsDaily ? fullData : (weeklyData ?? fullData));
	const error = $derived(loadError?.needsDaily === needsDaily ? loadError.message : null);

	$effect(() => {
		if (requestedData) return;

		const loadDaily = needsDaily;
		const controller = new AbortController();
		void fetchHistoricalTvl<T>(loadDaily ? fullUrl : weeklyUrl, controller.signal)
			.then((payload) => {
				if (controller.signal.aborted) return;
				if (loadDaily) fullData = payload;
				else weeklyData = payload;
			})
			.catch((error: unknown) => {
				if (controller.signal.aborted) return;
				loadError = {
					needsDaily: loadDaily,
					message: error instanceof Error ? error.message : 'Failed to load chart data.'
				};
			});

		return () => {
			controller.abort();
			loadError = null;
		};
	});

	return {
		get data() {
			return requestedData ?? weeklyData;
		},
		get loading() {
			return !requestedData && !error;
		},
		get error() {
			return error;
		}
	};
}
