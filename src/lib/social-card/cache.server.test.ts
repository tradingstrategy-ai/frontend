import { mkdtemp, readFile, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

const { privateEnv } = vi.hoisted(() => ({ privateEnv: { TS_PRIVATE_SOCIAL_CARD_CACHE_DIR: '' } }));
vi.mock('$env/dynamic/private', () => ({ env: privateEnv }));

test('shares concurrent renders and refreshes the on-disk PNG after 30 days', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'social-cards-'));
	privateEnv.TS_PRIVATE_SOCIAL_CARD_CACHE_DIR = directory;
	try {
		const { cachedSocialCardResponse } = await import('./cache.server');
		const firstImage = Buffer.from('initial PNG');
		const nextImage = Buffer.from('refreshed PNG');
		const render = vi.fn().mockResolvedValueOnce(firstImage).mockResolvedValueOnce(nextImage);

		const key = 'logo-protocol-yearn';
		const path = join(directory, `${key}.png`);
		const responses = await Promise.all([cachedSocialCardResponse(key, render), cachedSocialCardResponse(key, render)]);
		expect(render).toHaveBeenCalledOnce();
		expect(responses[0].headers.get('cache-control')).toBe('public, max-age=2592000');
		expect(await readFile(path)).toEqual(firstImage);

		const cached = await cachedSocialCardResponse(key, render);
		expect(Buffer.from(await cached.arrayBuffer())).toEqual(firstImage);
		expect(render).toHaveBeenCalledOnce();

		const expiredAt = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000 - 1000);
		await utimes(path, expiredAt, expiredAt);
		const refreshed = await cachedSocialCardResponse(key, render);
		expect(Buffer.from(await refreshed.arrayBuffer())).toEqual(nextImage);
		expect(await readFile(path)).toEqual(nextImage);
		expect(render).toHaveBeenCalledTimes(2);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});
