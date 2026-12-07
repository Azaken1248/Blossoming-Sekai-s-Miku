import sharp from 'sharp';
import { createLru } from './cache.ts';

type Fetch = (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>;
type Shrink = (image: Buffer) => Promise<Buffer>;

export const AVATAR_TTL_MS = 10 * 60 * 1000;
export const FAILED_TTL_MS = 60 * 1000;
export const AVATARS_KEPT = 500;
export const FETCH_TIMEOUT_MS = 3000;
export const AVATAR_PIXELS = 150;
export const MAX_INPUT_PIXELS = 4096 * 4096;

export const IMAGE_HOSTS: ReadonlySet<string> = new Set(['cdn.discordapp.com']);

const isImageHost = (url: string) => {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && IMAGE_HOSTS.has(hostname);
};

export const shrinkAvatar: Shrink = (image) =>
    sharp(image, { limitInputPixels: MAX_INPUT_PIXELS })
        .resize(AVATAR_PIXELS, AVATAR_PIXELS, { fit: 'cover' })
        .png()
        .toBuffer();

export const createImageLoader =
    (fetch: Fetch, shrink: Shrink = shrinkAvatar, timeoutMs = FETCH_TIMEOUT_MS) =>
    async (url: string): Promise<string> => {
        try {
            if (!isImageHost(url)) return '';
            const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
            const mimeType = response.headers.get('content-type') || 'image/png';
            if (!response.ok || !mimeType.startsWith('image/')) return '';
            const png = await shrink(Buffer.from(await response.arrayBuffer()));
            return `data:image/png;base64,${png.toString('base64')}`;
        } catch {
            return '';
        }
    };

type Load = (url: string) => Promise<string>;

export interface CacheTimes {
    readonly ttlMs?: number;
    readonly failedTtlMs?: number;
    readonly kept?: number;
}

export const createCachedLoader = (
    load: Load,
    now: () => number,
    { ttlMs = AVATAR_TTL_MS, failedTtlMs = FAILED_TTL_MS, kept = AVATARS_KEPT }: CacheTimes = {},
): Load => {
    const cache = createLru<{ readonly at: number; readonly data: string }>(kept);
    const loading = new Map<string, Promise<string>>();
    return (url) => {
        const hit = cache.get(url);
        if (hit && now() - hit.at < (hit.data ? ttlMs : failedTtlMs)) return Promise.resolve(hit.data);
        const running = loading.get(url);
        if (running) return running;
        const started = load(url)
            .catch(() => '')
            .then((data) => {
                cache.set(url, { at: now(), data });
                loading.delete(url);
                return data;
            });
        loading.set(url, started);
        return started;
    };
};

export const loadImage = createImageLoader((url, init) => globalThis.fetch(url, init));

export const loadCachedImage = createCachedLoader(loadImage, () => Date.now());
