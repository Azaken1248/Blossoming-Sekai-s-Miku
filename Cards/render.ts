import './fontSetup.ts';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { createLru } from './cache.ts';
import { drawIdCard, type IdCard } from './idCard.ts';
import { loadCachedImage } from './images.ts';
import { createLimit, type Limit } from './limit.ts';
import { asDataUri, onFirstUse, shrunkSticker } from './stickers.ts';

export const CARDS_KEPT = 200;
export const RENDERS_AT_ONCE = 2;
export const RENDERS_WAITING = 32;
export const DECOR_PIXELS = 120;

sharp.concurrency(1);
sharp.cache(false);

export interface RenderedCard {
    readonly png: Buffer;
    readonly etag: string;
}

interface Dependencies {
    readonly loadImage: (url: string) => Promise<string>;
    readonly rasterise: (svg: string) => Promise<Buffer>;
    readonly decor: () => Promise<string>;
    readonly kept?: number;
    readonly limit?: Limit;
}

export const createCardRenderer = ({
    loadImage,
    rasterise,
    decor,
    kept = CARDS_KEPT,
    limit = createLimit(RENDERS_AT_ONCE, RENDERS_WAITING),
}: Dependencies) => {
    const cache = createLru<RenderedCard>(kept);
    return async (card: IdCard): Promise<RenderedCard> => {
        const avatar = card.avatarUrl ? await loadImage(card.avatarUrl) : '';
        const svg = drawIdCard(card, { avatar, decor: await decor() });
        const key = createHash('sha256').update(svg).digest('hex');
        const hit = cache.get(key);
        if (hit) return hit;
        const rendered = { png: await limit(() => rasterise(svg)), etag: `"${key.slice(0, 32)}"` };
        cache.set(key, rendered);
        return rendered;
    };
};

export const renderCard = createCardRenderer({
    loadImage: loadCachedImage,
    rasterise: (svg) => sharp(Buffer.from(svg)).png({ force: true }).toBuffer(),
    decor: onFirstUse(async () => asDataUri(await shrunkSticker('PNG 2.png', DECOR_PIXELS))),
});
