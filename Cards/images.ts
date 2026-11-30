import { createLru } from './cache.ts';

type Fetch = (url: string) => Promise<Response>;

export const AVATAR_TTL_MS = 10 * 60 * 1000;
export const AVATARS_KEPT = 500;

export const IMAGE_HOSTS: ReadonlySet<string> = new Set(['cdn.discordapp.com', 'api.dicebear.com']);

const isImageHost = (url: string) => {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && IMAGE_HOSTS.has(hostname);
};

export const createImageLoader =
    (fetch: Fetch) =>
    async (url: string): Promise<string> => {
        try {
            if (!isImageHost(url)) return '';
            const response = await fetch(url);
            const mimeType = response.headers.get('content-type') || 'image/png';
            if (!response.ok || !mimeType.startsWith('image/')) return '';
            const buffer = Buffer.from(await response.arrayBuffer());
            return `data:${mimeType};base64,${buffer.toString('base64')}`;
        } catch {
            return '';
        }
    };

type Load = (url: string) => Promise<string>;

export const createCachedLoader = (load: Load, now: () => number, ttlMs = AVATAR_TTL_MS, kept = AVATARS_KEPT): Load => {
    const cache = createLru<{ readonly at: number; readonly data: string }>(kept);
    return async (url) => {
        const hit = cache.get(url);
        if (hit && now() - hit.at < ttlMs) return hit.data;
        const data = await load(url);
        if (data) cache.set(url, { at: now(), data });
        return data;
    };
};

export const loadImage = createImageLoader((url) => globalThis.fetch(url));

export const loadCachedImage = createCachedLoader(loadImage, () => Date.now());
