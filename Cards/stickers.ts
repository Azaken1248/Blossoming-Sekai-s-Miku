import fs from 'node:fs';
import path from 'node:path';

const readAsDataUri = (directory: string, fileName: string): string | null => {
    try {
        return `data:image/png;base64,${fs.readFileSync(path.join(directory, fileName)).toString('base64')}`;
    } catch {
        return null;
    }
};

const STICKERS = path.join(import.meta.dirname, 'stickers');

export const stickerImage = (fileName: string): string => readAsDataUri(STICKERS, fileName) ?? '';

export const stickerFile = (fileName: string): Buffer => {
    try {
        return fs.readFileSync(path.join(STICKERS, fileName));
    } catch {
        return Buffer.alloc(0);
    }
};
