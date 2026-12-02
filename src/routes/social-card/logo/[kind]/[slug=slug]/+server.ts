import { isMetadataLogoKind } from '$lib/metadata-logo/proxy';
import { cachedSocialCardResponse } from '$lib/social-card/cache.server';
import { renderSocialCard } from '$lib/social-card/render';
import { fetchStablecoinMetadataIndex } from '$lib/stablecoin-metadata/client';
import { getCachedTopVaults } from '$lib/top-vaults/cache';
import { fetchVaultProtocolMetadata } from '$lib/vault-protocol/client';
import { error } from '@sveltejs/kit';

async function getLogoSources(fetch: Fetch, kind: string, slug: string) {
	if (kind === 'protocol') {
		const metadata = await fetchVaultProtocolMetadata(fetch, slug);
		return [metadata?.logos.dark, metadata?.logos.light, metadata?.logos.generic];
	}
	if (kind === 'curator') {
		const topVaults = await getCachedTopVaults(fetch).catch(() => undefined);
		const logos = topVaults?.curators[slug]?.logos;
		return [logos?.dark, logos?.generic, logos?.light];
	}
	const stablecoins = await fetchStablecoinMetadataIndex(fetch);
	return [stablecoins.find((stablecoin) => stablecoin.slug === slug)?.logos.light];
}

/** Render a trusted metadata logo as a social-preview PNG. */
export async function GET({ params: { kind, slug }, url, fetch }) {
	if (kind !== 'curator' && !isMetadataLogoKind(kind)) error(404, 'Invalid social card logo type');

	return cachedSocialCardResponse(`logo-${kind}-${slug}`, async () => {
		const sources = await getLogoSources(fetch, kind, slug);
		for (const source of new Set(sources)) {
			if (!source) continue;
			try {
				const sourceUrl = new URL(source, url.origin);
				if (sourceUrl.protocol !== 'https:' && sourceUrl.protocol !== 'http:') continue;
				const response = await fetch(sourceUrl, { credentials: 'omit', signal: AbortSignal.timeout(5000) });
				if (response.ok) return await renderSocialCard(Buffer.from(await response.arrayBuffer()));
			} catch {
				// Try the next logo variant when the source is unavailable or invalid.
			}
		}
		return undefined;
	});
}
