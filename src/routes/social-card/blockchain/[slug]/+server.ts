import { getChain } from '$lib/helpers/chain';
import { cachedSocialCardResponse } from '$lib/social-card/cache.server';
import { renderSocialCard } from '$lib/social-card/render';
import { error } from '@sveltejs/kit';

/** Render a local blockchain logo on a platform-safe PNG canvas. */
export async function GET({ params }) {
	const chain = getChain(params.slug);
	if (!chain) error(404, 'Blockchain logo not found');

	return cachedSocialCardResponse(`blockchain-${chain.slug}`, async () => {
		let logo: string;
		try {
			logo = (await import(`$lib/assets/logos/blockchains/${chain.slug}.svg?raw`)).default;
		} catch {
			error(404, 'Blockchain logo not found');
		}
		return renderSocialCard(logo);
	});
}
