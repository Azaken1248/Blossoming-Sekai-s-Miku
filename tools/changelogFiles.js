import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isEntry, parseEntry } from './changelog.js';

export const readEntries = async (root) => {
    const folder = path.join(root, 'changelog.d');
    const names = (await readdir(folder)).filter(isEntry).sort();
    return Promise.all(
        names.map(async (name) => {
            const file = path.join(folder, name);
            return { name, file, ...parseEntry(`changelog.d/${name}`, await readFile(file, 'utf8')) };
        }),
    );
};

export const versionsIn = (lock) => [lock.version, lock.packages[''].version];
