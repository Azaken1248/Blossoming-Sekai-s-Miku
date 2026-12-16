import type { Db } from 'mongodb';
import { compareWithBackup, newestBackup, restoreBackup, verifyBackup } from '../Backup/backupStore.js';
import type { Migrator } from './migrator.ts';

export const REHEARSAL_DATABASE = 'sekai_rehearsal';

export class RehearsalFailedError extends Error {
    constructor(problem: string) {
        super(problem);
        this.name = 'RehearsalFailedError';
    }
}

export interface Rehearsal {
    readonly db: Db;
    readonly directory: string;
    readonly migrator: Migrator;
    readonly print: (line: string) => void;
}

interface Compared {
    readonly matches: boolean;
    readonly collections: readonly { readonly name: string; readonly matches: boolean }[];
    readonly extraCollections: readonly string[];
}

const checkRestored = async (db: Db, backup: string): Promise<void> => {
    const { matches, collections, extraCollections } = (await compareWithBackup(db, backup)) as Compared;
    if (matches) return;
    const different = collections.filter((collection) => !collection.matches).map(({ name }) => name);
    throw new RehearsalFailedError(
        `Going back down did not give the backup's counts and indexes: ${[...different, ...extraCollections].join(', ')}`,
    );
};

export const rehearse = async ({ db, directory, migrator, print }: Rehearsal): Promise<void> => {
    const backup = await newestBackup(directory);
    await verifyBackup(backup);
    await db.dropDatabase();
    try {
        await restoreBackup(db, backup);
        print(`Restored ${backup} into ${db.databaseName}`);
        const { applied, pending } = await migrator.status();
        if (pending.length === 0) {
            print('This release has no new migrations');
            return;
        }
        const newest = applied.at(-1);
        if (!newest) throw new RehearsalFailedError('The backup has no migrations, so there is no state to go back to');
        print(`Up: ${(await migrator.up()).ids.join(', ')}`);
        print(`Down: ${(await migrator.down(newest._id)).ids.join(', ')}`);
        await checkRestored(db, backup);
        print(`Up again: ${(await migrator.up()).ids.join(', ')}`);
        print('Rehearsal passed');
    } finally {
        await db.dropDatabase();
    }
};
