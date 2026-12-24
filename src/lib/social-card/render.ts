import { createImagePipeline, runImageJob } from '$lib/server/image-pipeline';

export const SOCIAL_CARD_WIDTH = 1200;
export const SOCIAL_CARD_HEIGHT = 630;
const SOCIAL_CARD_BACKGROUND = '#000000';
const PADDING_RATIO = 0.15;
const DARK_SVG_COLOURS = /#(?:0B0B14|0A0A0A|121212|000000|000)(?![\da-f])/gi;
const SOCIAL_CARD_LOGO_COLOUR = '#d5deea';
const DARK_LOGO_CHANNEL_MAX = 64;

/** Lighten dark transparent artwork without modifying its alpha channel. */
async function lightenDarkLogo(image: Buffer): Promise<Buffer> {
	const logo = createImagePipeline(image);
	const { channels, isOpaque } = await logo.stats();
	if (!isOpaque && channels.slice(0, 3).every(({ max }) => max <= DARK_LOGO_CHANNEL_MAX)) {
		return logo.negate({ alpha: false }).png().toBuffer();
	}
	return image;
}

/**
 * Centre a transparent logo on a black preview canvas with 15% padding on each edge.
 *
 * @param logo Bundled SVG source or downloaded image bytes
 */
export function renderSocialCard(logo: string | Buffer): Promise<Buffer> {
	// One slot for the whole card. Its steps run one after another, so taking a slot per step
	// would only let other image jobs in between and hold the decoded logo in memory longer.
	return runImageJob(async () => {
		// Lighten dark fills in bundled monochrome marks so they remain visible against black.
		const source =
			typeof logo === 'string' ? Buffer.from(logo.replaceAll(DARK_SVG_COLOURS, SOCIAL_CARD_LOGO_COLOUR)) : logo;
		const resizedLogo = await createImagePipeline(source, { density: 288 })
			.resize({
				width: SOCIAL_CARD_WIDTH - 2 * Math.ceil(SOCIAL_CARD_WIDTH * PADDING_RATIO),
				height: SOCIAL_CARD_HEIGHT - 2 * Math.ceil(SOCIAL_CARD_HEIGHT * PADDING_RATIO),
				fit: 'inside'
			})
			.toColourspace('srgb')
			.png()
			.toBuffer();
		const visibleLogo = typeof logo === 'string' ? resizedLogo : await lightenDarkLogo(resizedLogo);

		return createImagePipeline(undefined, {
			create: {
				width: SOCIAL_CARD_WIDTH,
				height: SOCIAL_CARD_HEIGHT,
				channels: 3,
				background: SOCIAL_CARD_BACKGROUND
			}
		})
			.composite([{ input: visibleLogo, gravity: 'centre' }])
			.png()
			.toBuffer();
	});
}
