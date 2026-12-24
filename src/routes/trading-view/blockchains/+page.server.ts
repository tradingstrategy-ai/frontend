import { redirect } from '@sveltejs/kit';

/** The DEX blockchain index has been retired; the vault chain index is its closest successor. */
export function load() {
	redirect(301, '/vaults/chains');
}
