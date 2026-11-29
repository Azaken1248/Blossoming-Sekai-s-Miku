import { z } from 'zod';

export interface SortKey {
    readonly field: string;
    readonly descending: boolean;
}

export type CursorValue = string | number | boolean | null;

export class CursorError extends Error {
    override readonly name = 'CursorError';
}

const ID_KEY: SortKey = { field: '_id', descending: false };

export const sortKeys = (sort: string): readonly SortKey[] => [
    ...sort
        .split(' ')
        .filter(Boolean)
        .map((entry) => {
            const descending = entry.startsWith('-');
            return { field: descending ? entry.slice(1) : entry, descending };
        }),
    ID_KEY,
];

export const sortWithId = (sort: string): string => `${sort} _id`.trim();

const cursorSchema = z.object({
    s: z.string(),
    v: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

const plain = (value: unknown): CursorValue =>
    JSON.parse(JSON.stringify(value === undefined ? null : value)) as CursorValue;

export const encodeCursor = (sort: string, record: Readonly<Record<string, unknown>>): string => {
    const values = sortKeys(sort).map(({ field }) => plain(record[field]));
    return Buffer.from(JSON.stringify({ s: sort, v: values })).toString('base64url');
};

export const decodeCursor = (sort: string, cursor: string): readonly CursorValue[] => {
    let parsed: unknown;
    try {
        parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    } catch {
        throw new CursorError('cursor could not be read');
    }
    const checked = cursorSchema.safeParse(parsed);
    if (!checked.success) throw new CursorError('cursor is not one this API issued');
    if (checked.data.s !== sort) throw new CursorError('cursor was issued for a different sort');
    if (checked.data.v.length !== sortKeys(sort).length) throw new CursorError('cursor is not one this API issued');
    return checked.data.v;
};

type Condition = Record<string, unknown>;

const strictlyAfter = ({ field, descending }: SortKey, value: CursorValue): Condition | null => {
    if (value === null) return descending ? null : { [field]: { $ne: null } };
    if (!descending) return { [field]: { $gt: value } };
    return { $or: [{ [field]: { $lt: value } }, { [field]: null }] };
};

export const afterCursor = (sort: string, values: readonly CursorValue[]): Condition => {
    const keys = sortKeys(sort);
    const branches = keys.flatMap((key, index) => {
        const after = strictlyAfter(key, values[index] ?? null);
        if (after === null) return [];
        const equal = Object.fromEntries(keys.slice(0, index).map(({ field }, at) => [field, values[at] ?? null]));
        return [{ ...equal, ...after }];
    });
    return { $or: branches };
};

export interface PageRequest {
    readonly sort: string;
    readonly limit: number;
    readonly cursor?: string | undefined;
}

export interface Paged<T> {
    readonly data: readonly T[];
    readonly next: string | null;
}

export const cursorFilter = ({ sort, cursor }: PageRequest): Condition =>
    cursor === undefined ? {} : afterCursor(sort, decodeCursor(sort, cursor));

export const pageFrom = <T extends Readonly<Record<string, unknown>>>(
    rows: readonly T[],
    { sort, limit }: PageRequest,
): Paged<T> => {
    const data = rows.slice(0, limit);
    const last = data.at(-1);
    return { data, next: rows.length > limit && last !== undefined ? encodeCursor(sort, last) : null };
};
