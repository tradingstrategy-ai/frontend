import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '$env/dynamic/private';
import { TRADING_STRATEGY_SOCIAL_IMAGE_PATH } from './helpers';

const CACHE_DURATION_SECONDS = 30 * 24 * 60 * 60;
const cacheDirectory = env.TS_PRIVATE_SOCIAL_CARD_CACHE_DIR || join(process.cwd(), '.cache', 'social-cards');

interface CachedCard {
	image: Uint8Array<ArrayBuffer>;
	writtenAt: number;
}

const pendingCards = new Map<string, Promise<CachedCard | undefined>>();

async function loadCard(key: string, render: () => Promise<Buffer | undefined>): Promise<CachedCard | undefined> {
	const destination = join(cacheDirectory, `${key}.png`);
	try {
		const { mtimeMs } = await stat(destination);
		if (Date.now() - mtimeMs < CACHE_DURATION_SECONDS * 1000) {
			return { image: new Uint8Array(await readFile(destination)), writtenAt: mtimeMs };
		}
	} catch {
		// A missing or unreadable cache entry can be regenerated.
	}

	const rendered = await render();
	if (!rendered) return undefined;
	const image = new Uint8Array(rendered);

	const temporary = `${destination}.${randomUUID()}.tmp`;
	try {
		await mkdir(cacheDirectory, { recursive: true });
		await writeFile(temporary, image);
		await rename(temporary, destination);
	} catch {
		// Serve the rendered image even if the cache cannot be written.
		await unlink(temporary).catch(() => undefined);
	}
	return { image, writtenAt: Date.now() };
}

/**
 * Serve a logo card from disk and share concurrent renders for the same card.
 *
 * @param key Cache key formed from a known logo kind and a validated slug
 * @param render Generate a PNG on cache miss, or return undefined if the logo is unavailable
 */
export async function cachedSocialCardResponse(
	key: string,
	render: () => Promise<Buffer | undefined>
): Promise<Response> {
	let pending = pendingCards.get(key);
	if (!pending) {
		pending = loadCard(key, render).finally(() => pendingCards.delete(key));
		pendingCards.set(key, pending);
	}
	const card = await pending;
	if (!card) {
		return new Response(null, {
			status: 302,
			headers: { location: TRADING_STRATEGY_SOCIAL_IMAGE_PATH, 'cache-control': 'no-store' }
		});
	}

	const age = Math.max(0, Math.floor((Date.now() - card.writtenAt) / 1000));
	return new Response(card.image, {
		headers: {
			'cache-control': `public, max-age=${Math.max(0, CACHE_DURATION_SECONDS - age)}`,
			'content-type': 'image/png',
			'content-length': String(card.image.byteLength),
			'x-content-type-options': 'nosniff'
		}
	});
}
