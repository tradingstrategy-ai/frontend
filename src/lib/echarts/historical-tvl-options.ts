/** Shared chart and chart-data URL parameter. */
export const includeAmmParam = 'include-amm';

/** Default to the existing, unfiltered chart unless the URL explicitly excludes pools. */
export function getIncludeAmm(searchParams: URLSearchParams): '0' | '1' {
	return searchParams.get(includeAmmParam) === '0' ? '0' : '1';
}
