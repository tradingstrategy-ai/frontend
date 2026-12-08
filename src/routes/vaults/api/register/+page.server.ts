import { redirect } from '@sveltejs/kit';

/** The free DEX data API key sign-up has been retired; send visitors to the API overview. */
export function load() {
	redirect(301, '/vaults/api');
}
