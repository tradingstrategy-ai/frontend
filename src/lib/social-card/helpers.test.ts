import { describe, expect, test } from 'vitest';
import {
	getBlockchainSocialLogoUrl,
	getMetadataSocialCardImageUrl,
	selectSocialCardImage,
	TRADING_STRATEGY_SOCIAL_IMAGE_PATH
} from './helpers';

describe('selectSocialCardImage', () => {
	test('uses contextual logos in priority order before the site fallback', () => {
		const context = {
			curatorLogoUrl: '/curator.png',
			protocolLogoUrl: '/protocol.png',
			blockchainLogoUrl: '/blockchain.png',
			stablecoinLogoUrl: '/stablecoin.png'
		};

		expect(selectSocialCardImage(context)).toBe('/curator.png');
		expect(selectSocialCardImage({ ...context, curatorLogoUrl: undefined })).toBe('/protocol.png');
		expect(selectSocialCardImage({ ...context, curatorLogoUrl: undefined, protocolLogoUrl: undefined })).toBe(
			'/blockchain.png'
		);
		expect(
			selectSocialCardImage({
				...context,
				curatorLogoUrl: undefined,
				protocolLogoUrl: undefined,
				blockchainLogoUrl: undefined
			})
		).toBe('/stablecoin.png');
		expect(selectSocialCardImage({})).toBe(TRADING_STRATEGY_SOCIAL_IMAGE_PATH);
	});
});

describe('getBlockchainSocialLogoUrl', () => {
	test('only returns a card URL for a blockchain with a local logo', () => {
		expect(getBlockchainSocialLogoUrl('ethereum')).toBe('/social-card/blockchain/ethereum.png');
		expect(getBlockchainSocialLogoUrl('not-a-blockchain')).toBeUndefined();
	});
});

test('returns a metadata logo card URL only when the logo and route slug are available', () => {
	const logos = { light: 'https://example.com/logo.png' };
	expect(getMetadataSocialCardImageUrl('protocol', { slug: 'derive', logos })).toBe(
		'/social-card/logo/protocol/derive.png'
	);
	expect(getMetadataSocialCardImageUrl('protocol', { slug: 'not.a-slug', logos })).toBeUndefined();
	expect(getMetadataSocialCardImageUrl('protocol', { slug: 'derive', logos: { light: null } })).toBeUndefined();
});
