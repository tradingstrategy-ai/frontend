/**
 * The DEX market data shown under `/trading-view` (exchanges, trading pairs, tokens, lending
 * reserves, top lists, backtesting datasets) stops being refreshed on this date. The pages stay
 * online with the data as it was; `DexDataFreezeNotice` warns visitors about it.
 *
 * ISO date (UTC), the last day with fresh data.
 */
export const DEX_DATA_FREEZE_DATE = '2026-12-10';

const freezeDateFormat = new Intl.DateTimeFormat('en-GB', {
	day: 'numeric',
	month: 'long',
	year: 'numeric',
	timeZone: 'UTC'
});

/**
 * Human-readable freeze date for notices, e.g. `10 December 2026`.
 *
 * @param isoDate ISO date to format; defaults to the DEX data freeze date
 */
export function formatFreezeDate(isoDate: string = DEX_DATA_FREEZE_DATE): string {
	return freezeDateFormat.format(new Date(`${isoDate}T00:00:00Z`));
}
