import logo from '$lib/assets/logo-horizontal.svg?raw';
import { cachedSocialCardResponse } from '$lib/social-card/cache.server';
import { renderSocialCard } from '$lib/social-card/render';

/** Render a platform-safe Trading Strategy fallback card as a large PNG. */
export async function GET() {
	return cachedSocialCardResponse('trading-strategy', () => renderSocialCard(logo));
}
