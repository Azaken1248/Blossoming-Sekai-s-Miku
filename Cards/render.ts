import './fontSetup.ts';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { createLru } from './cache.ts';
import { drawIdCard, type IdCard } from './idCard.ts';
import { loadCachedImage } from './images.ts';
import { stickerImage } from './stickers.ts';

export const CARDS_KEPT = 200;

export interface RenderedCard {
    readonly png: Buffer;
    readonly etag: string;
}

interface Dependencies {
    readonly loadImage: (url: string) => Promise<string>;
    readonly rasterise: (svg: string) => Promise<Buffer>;
    readonly decor: string;
    readonly kept?: number;
}

export const initialsAvatar = (name: string): string =>
    `https://api.dicebear.com/9.x/initials/png?seed=${encodeURIComponent(name)}&backgroundColor=313244&textColor=94e2d5`;

export const createCardRenderer = ({ loadImage, rasterise, decor, kept = CARDS_KEPT }: Dependencies) => {
    const cache = createLru<RenderedCard>(kept);
    return async (card: IdCard): Promise<RenderedCard> => {
        const avatar = await loadImage(card.avatarUrl || initialsAvatar(card.username));
        const svg = drawIdCard(card, { avatar, decor });
        const key = createHash('sha256').update(svg).digest('hex');
        const hit = cache.get(key);
        if (hit) return hit;
        const rendered = { png: await rasterise(svg), etag: `"${key.slice(0, 32)}"` };
        cache.set(key, rendered);
        return rendered;
    };
};

export const renderCard = createCardRenderer({
    loadImage: loadCachedImage,
    rasterise: (svg) => sharp(Buffer.from(svg)).png({ force: true }).toBuffer(),
    decor: stickerImage('PNG 2.png'),
});
