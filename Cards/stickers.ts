import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const STICKERS = path.join(import.meta.dirname, 'stickers');

export const stickerFile = (fileName: string): Buffer => {
    try {
        return fs.readFileSync(path.join(STICKERS, fileName));
    } catch {
        return Buffer.alloc(0);
    }
};

export const shrunkSticker = async (fileName: string, pixels: number): Promise<Buffer> => {
    const file = stickerFile(fileName);
    if (file.length === 0) return file;
    return sharp(file).resize(pixels, pixels, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
};

export const onFirstUse = <T>(work: () => Promise<T>): (() => Promise<T>) => {
    let result: Promise<T> | undefined;
    return () => (result ??= work());
};

export const asDataUri = (png: Buffer): string =>
    png.length === 0 ? '' : `data:image/png;base64,${png.toString('base64')}`;
