import { redirect } from '@sveltejs/kit';

/** Redirect the legacy API-key registration URL to the API overview. */
export function load() {
	redirect(301, '/vaults/api');
}
