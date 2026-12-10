import type { Collection, Document, Filter } from 'mongodb';

export class MigrationCheckError extends Error {
    constructor(check: string, found: number) {
        super(`${check}: expected none, found ${String(found)}`);
        this.name = 'MigrationCheckError';
    }
}

export const requireNone = async <T extends Document>(
    collection: Collection<T>,
    filter: Filter<T>,
    check: string,
): Promise<void> => {
    const found = await collection.countDocuments(filter);
    if (found > 0) throw new MigrationCheckError(check, found);
};

export const indexNames = async (collection: Collection): Promise<Set<string>> =>
    new Set((await collection.listIndexes().toArray()).map(({ name }) => name as string));

export const requireIndexes = async (
    collection: Collection,
    present: readonly string[],
    absent: readonly string[],
): Promise<void> => {
    const names = await indexNames(collection);
    const wrong = [...present.filter((name) => !names.has(name)), ...absent.filter((name) => names.has(name))];
    if (wrong.length > 0)
        throw new MigrationCheckError(`indexes in the wrong state (${wrong.join(', ')})`, wrong.length);
};
