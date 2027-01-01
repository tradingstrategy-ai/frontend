import { describe, expect, it } from 'vitest';
import { getFontPreloadLinks } from './font-preload';

describe('getFontPreloadLinks', () => {
	it('preloads nothing on other pages (the @font-face rules are inlined)', () => {
		expect(getFontPreloadLinks('/vaults')).toBe('');
		expect(getFontPreloadLinks('/')).toBe('');
		expect(getFontPreloadLinks('/trading-view/ethereum/uniswap-v3/eth-usdc-fee-5')).toBe('');
	});

	it('preloads the primary faces on text-led templates', () => {
		for (const path of ['/vaults/return-leader-alpha', '/glossary/leverage', '/blog/episode-12-atoma']) {
			const links = getFontPreloadLinks(path);
			expect(links).not.toContain('fonts7.css');
			expect(links).toContain('NeueHaasGroteskDisplay/65.woff2');
			expect(links).toContain('NeueHaasGroteskText/55.woff2');
			expect(links).toContain('NeueHaasGroteskText/65.woff2');
		}
	});
});
