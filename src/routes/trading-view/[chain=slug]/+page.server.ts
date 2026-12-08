import { redirect } from '@sveltejs/kit';

/** The DEX chain overview has been retired; send visitors to the vaults on the same chain. */
export function load({ params }) {
	redirect(301, `/vaults/chains/${params.chain}`);
}
