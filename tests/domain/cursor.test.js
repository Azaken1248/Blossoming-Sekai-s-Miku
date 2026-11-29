import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    afterCursor,
    CursorError,
    cursorFilter,
    decodeCursor,
    encodeCursor,
    pageFrom,
    sortKeys,
    sortWithId,
} from '../../Utils/domain/cursor.ts';

const raw = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('sort keys', () => {
    test('reads each field and its direction, and always ends with _id ascending', () => {
        assert.deepEqual(sortKeys('-deadline  status'), [
            { field: 'deadline', descending: true },
            { field: 'status', descending: false },
            { field: '_id', descending: false },
        ]);
        assert.deepEqual(sortKeys(''), [{ field: '_id', descending: false }]);
        assert.deepEqual(sortKeys('-a-b c-d'), [
            { field: 'a-b', descending: true },
            { field: 'c-d', descending: false },
            { field: '_id', descending: false },
        ]);
        assert.equal(sortWithId('-joinedAt'), '-joinedAt _id');
        assert.equal(sortWithId(''), '_id');
    });
});

describe('cursors', () => {
    const record = {
        _id: { toJSON: () => 'a1' },
        deadline: new Date('2026-06-15T12:00:00.000Z'),
        status: 'PENDING',
        count: 3,
        done: false,
    };

    test('carry the sort and the plain value of each key, and read back the same', () => {
        const sort = '-deadline status count done';
        const cursor = encodeCursor(sort, record);
        assert.match(cursor, /^[A-Za-z0-9_-]+$/);
        assert.deepEqual(JSON.parse(Buffer.from(cursor, 'base64url').toString()), {
            s: sort,
            v: ['2026-06-15T12:00:00.000Z', 'PENDING', 3, false, 'a1'],
        });
        assert.deepEqual(decodeCursor(sort, cursor), ['2026-06-15T12:00:00.000Z', 'PENDING', 3, false, 'a1']);
    });

    test('write a missing or null value as null', () => {
        assert.deepEqual(decodeCursor('completedAt', encodeCursor('completedAt', { _id: 'x', completedAt: null })), [
            null,
            'x',
        ]);
        assert.deepEqual(decodeCursor('roleName', encodeCursor('roleName', { _id: 'x' })), [null, 'x']);
        assert.deepEqual(decodeCursor('', encodeCursor('', { _id: { toJSON: () => null } })), [null]);
    });

    test('refuse anything this API did not issue', () => {
        assert.throws(() => decodeCursor('status', '%%%'), {
            name: 'CursorError',
            message: 'cursor could not be read',
        });
        const refusals = [
            ['not an object', raw('text')],
            ['wrong fields', raw({ s: 'status', v: 'x' })],
            ['an object value', raw({ s: 'status', v: [{}, 'x'] })],
            ['the wrong number of values', raw({ s: 'status', v: ['x'] })],
        ];
        for (const [label, cursor] of refusals) {
            assert.throws(
                () => decodeCursor('status', cursor),
                { name: 'CursorError', message: 'cursor is not one this API issued' },
                label,
            );
        }
        assert.throws(() => decodeCursor('status', raw({ s: '-status', v: ['x', 'y'] })), {
            name: 'CursorError',
            message: 'cursor was issued for a different sort',
        });
        assert.ok(new CursorError('x') instanceof Error);
    });
});

describe('afterCursor', () => {
    test('ascending keys continue after the last value, tie by tie', () => {
        assert.deepEqual(afterCursor('status', ['LATE', 'a1']), {
            $or: [{ status: { $gt: 'LATE' } }, { status: 'LATE', _id: { $gt: 'a1' } }],
        });
    });

    test('descending keys continue below the last value and include the nulls that sort after it', () => {
        assert.deepEqual(afterCursor('-deadline', ['2026-06-15', 'a1']), {
            $or: [
                { $or: [{ deadline: { $lt: '2026-06-15' } }, { deadline: null }] },
                { deadline: '2026-06-15', _id: { $gt: 'a1' } },
            ],
        });
    });

    test('a null value: ascending continues with every set value; descending has nothing below it', () => {
        assert.deepEqual(afterCursor('completedAt', [null, 'a1']), {
            $or: [{ completedAt: { $ne: null } }, { completedAt: null, _id: { $gt: 'a1' } }],
        });
        assert.deepEqual(afterCursor('-completedAt status', [null, 'LATE', 'a1']), {
            $or: [
                { completedAt: null, status: { $gt: 'LATE' } },
                { completedAt: null, status: 'LATE', _id: { $gt: 'a1' } },
            ],
        });
    });

    test('a short list of values reads the missing ones as null', () => {
        assert.deepEqual(afterCursor('', []), { $or: [{ _id: { $ne: null } }] });
    });
});

describe('pages', () => {
    test('no cursor means no extra filter; a cursor becomes the after filter', () => {
        assert.deepEqual(cursorFilter({ sort: 'status', limit: 2 }), {});
        const cursor = encodeCursor('status', { _id: 'a1', status: 'LATE' });
        assert.deepEqual(cursorFilter({ sort: 'status', limit: 2, cursor }), afterCursor('status', ['LATE', 'a1']));
    });

    test('a page keeps the limit and points past its last row only when more were found', () => {
        const rows = [
            { _id: 'a', status: 'A' },
            { _id: 'b', status: 'B' },
            { _id: 'c', status: 'C' },
        ];
        const page = { sort: 'status', limit: 2 };
        const first = pageFrom(rows, page);
        assert.deepEqual(first.data, rows.slice(0, 2));
        assert.deepEqual(decodeCursor('status', first.next), ['B', 'b']);
        assert.deepEqual(pageFrom(rows.slice(0, 2), page), { data: rows.slice(0, 2), next: null });
        assert.deepEqual(pageFrom([], page), { data: [], next: null });
        assert.deepEqual(pageFrom(rows, { sort: 'status', limit: 0 }), { data: [], next: null });
    });
});
