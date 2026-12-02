import sharp from 'sharp';
import { expect, test } from 'vitest';
import { renderSocialCard } from './render';

test('makes a dark raster mark visible while preserving its transparent surround', async () => {
	const logo = await sharp(
		Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="8"/></svg>')
	)
		.png()
		.toBuffer();
	const { data, info } = await sharp(await renderSocialCard(logo))
		.removeAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });

	const centre = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
	expect([...data.subarray(centre, centre + info.channels)]).toEqual([255, 255, 255]);
	// This pixel is within the source logo's bounds, in its transparent surround.
	const corner = (100 * info.width + 390) * info.channels;
	expect([...data.subarray(corner, corner + info.channels)]).toEqual([0, 0, 0]);
});
