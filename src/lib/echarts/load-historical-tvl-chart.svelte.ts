import { page } from '$app/state';
import { chartDataUrl } from '$lib/helpers/edge-cache';
import { fetchHistoricalTvl } from './fetch-historical-tvl';
import type { HistoricalTvlPayload } from './historical-tvl';
import { getIncludeAmm, includeAmmParam } from './historical-tvl-options';

/**
 * Request weekly history for All-time and cache each resolution by AMM inclusion.
 *
 * @param endpoint Resolved chart-data path with its version query parameter.
 */
export function loadHistoricalTvlChart<T extends HistoricalTvlPayload>(endpoint: string) {
	const chartUrl = chartDataUrl(endpoint);
	let weeklyData = $state.raw<Partial<Record<'0' | '1', T>>>({});
	let fullData = $state.raw<Partial<Record<'0' | '1', T>>>({});
	let loadError = $state<{ url: string; message: string } | null>(null);
	const includeAmm = $derived(getIncludeAmm(page.url.searchParams));
	const history = $derived(page.url.searchParams.get('history'));
	const needsDaily = $derived(history === '1y' || history === '3m');
	const requestedUrl = $derived(
		`${chartUrl}${includeAmm === '0' ? `&${includeAmmParam}=0` : ''}${needsDaily ? '' : '&resolution=weekly'}`
	);
	const requestedData = $derived(needsDaily ? fullData[includeAmm] : (weeklyData[includeAmm] ?? fullData[includeAmm]));
	const error = $derived(loadError?.url === requestedUrl ? loadError.message : null);

	$effect(() => {
		if (requestedData) return;

		const loadDaily = needsDaily;
		const loadIncludeAmm = includeAmm;
		const url = requestedUrl;
		const controller = new AbortController();
		void fetchHistoricalTvl<T>(url, controller.signal)
			.then((payload) => {
				if (controller.signal.aborted) return;
				if (loadDaily) fullData = { ...fullData, [loadIncludeAmm]: payload };
				else weeklyData = { ...weeklyData, [loadIncludeAmm]: payload };
			})
			.catch((error: unknown) => {
				if (controller.signal.aborted) return;
				loadError = {
					url,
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
			return requestedData ?? weeklyData[includeAmm] ?? null;
		},
		get loading() {
			return !requestedData && !error;
		},
		get error() {
			return error;
		}
	};
}
