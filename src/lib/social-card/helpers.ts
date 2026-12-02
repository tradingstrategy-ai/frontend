import { getVaultSparklineUrl } from '$lib/top-vaults/helpers';
import type { CuratorInfo, VaultInfo } from '$lib/top-vaults/schemas';
import type { MetadataLogoKind } from '$lib/metadata-logo/proxy';
import { match as isSlug } from '../../params/slug';

type SocialCardLogoKind = MetadataLogoKind | 'curator';

interface SocialCardLogoMetadata {
	slug: string;
	logos: { light?: string | null; dark?: string | null; generic?: string | null };
}

// Social-card URLs end in `.png` so Cloudflare caches them; see `$lib/helpers/edge-cache`
export const TRADING_STRATEGY_SOCIAL_IMAGE_PATH = '/social-card/trading-strategy.png';
const blockchainLogoModules = import.meta.glob('/src/lib/assets/logos/blockchains/*.svg', {
	eager: true,
	query: '?url',
	import: 'default'
});

interface SocialCardImageContext {
	curatorLogoUrl?: string | null;
	protocolLogoUrl?: string | null;
	blockchainLogoUrl?: string | null;
	stablecoinLogoUrl?: string | null;
}

/**
 * Return the best available social-card image using the site-wide priority.
 *
 * @param context Contextual image URLs ordered from the most to least specific
 */
export function selectSocialCardImage(context: SocialCardImageContext): string {
	return (
		[context.curatorLogoUrl, context.protocolLogoUrl, context.blockchainLogoUrl, context.stablecoinLogoUrl].find(
			(url): url is string => Boolean(url?.trim())
		) ?? TRADING_STRATEGY_SOCIAL_IMAGE_PATH
	);
}

/**
 * Return the vault social-card endpoint when a sparkline CDN is configured.
 * The endpoint serves the sparkline when it exists and otherwise redirects to
 * the supplied contextual fallback image.
 *
 * @param vault Vault whose sparkline should be used
 * @param fallbackImage Image to use when the sparkline is unavailable
 */
export function getVaultSocialCardImageUrl(vault: Pick<VaultInfo, 'id'>, fallbackImage: string): string {
	if (!getVaultSparklineUrl(vault, 'png')) return fallbackImage;

	const query = new URLSearchParams({ fallback: fallbackImage });
	return `/social-card/vault/${encodeURIComponent(vault.id)}.png?${query}`;
}

/**
 * Return the curator logo that is usable in the broadest range of contexts.
 *
 * @param curator Curator metadata, when the page has curator context
 */
export function getCuratorSocialLogoUrl(curator?: CuratorInfo | null): string | undefined {
	return curator?.logos.generic ?? curator?.logos.light ?? curator?.logos.dark ?? undefined;
}

/**
 * Return the generated card URL when an entity has a logo in its metadata.
 *
 * @param kind Source of the logo metadata
 * @param metadata Entity with a logo and its canonical slug
 */
export function getMetadataSocialCardImageUrl(
	kind: SocialCardLogoKind,
	metadata?: SocialCardLogoMetadata | null
): string | undefined {
	if (!metadata || !isSlug(metadata.slug) || !Object.values(metadata.logos).some(Boolean)) return undefined;
	return `/social-card/logo/${kind}/${encodeURIComponent(metadata.slug)}.png`;
}

/**
 * Return the raster social-card endpoint for a blockchain logo.
 *
 * @param slug Blockchain slug used by the local logo registry
 */
export function getBlockchainSocialLogoUrl(slug?: string | null): string | undefined {
	if (!slug || !blockchainLogoModules[`/src/lib/assets/logos/blockchains/${slug}.svg`]) return undefined;

	return `/social-card/blockchain/${encodeURIComponent(slug)}.png`;
}
