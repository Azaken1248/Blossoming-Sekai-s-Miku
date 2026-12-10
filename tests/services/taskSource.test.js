import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createOnce } from '../../Services/taskSource.ts';
import { DomainError } from '../../Utils/domain/errors.ts';

const store = (rows = new Map()) => ({
    rows,
    find: async (id) => rows.get(id) ?? null,
});

describe('createOnce', () => {
    test('without a source it always creates', async () => {
        assert.deepEqual(await createOnce(undefined, store().find, async () => 'made'), {
            value: 'made',
            replayed: false,
        });
    });

    test('creates once, then replays the stored record when the hash matches', async () => {
        const known = store(new Map([['api:key:1:a', { value: 'earlier', hash: 'h' }]]));
        let created = 0;
        const create = async () => {
            created += 1;
            return 'new';
        };
        assert.deepEqual(await createOnce({ id: 'api:key:1:b', hash: 'h' }, known.find, create), {
            value: 'new',
            replayed: false,
        });
        assert.deepEqual(await createOnce({ id: 'api:key:1:a', hash: 'h' }, known.find, create), {
            value: 'earlier',
            replayed: true,
        });
        assert.equal(created, 1);
    });

    test('a source with no hash matches a record with no hash', async () => {
        const known = store(new Map([['discord:1', { value: 'task', hash: null }]]));
        const once = await createOnce({ id: 'discord:1' }, known.find, async () => assert.fail('created twice'));
        assert.deepEqual(once, { value: 'task', replayed: true });
    });

    test('a different body under the same key is refused', async () => {
        const known = store(new Map([['api:key:1:a', { value: 'earlier', hash: 'one' }]]));
        await assert.rejects(
            createOnce({ id: 'api:key:1:a', hash: 'two' }, known.find, async () => 'new'),
            (error) => error instanceof DomainError && error.code === 'IDEMPOTENCY_KEY_REUSED',
        );
    });

    test('losing a race returns the winner', async () => {
        const known = store();
        const create = async () => {
            known.rows.set('discord:2', { value: 'winner', hash: null });
            throw new DomainError('TASK_SOURCE_TAKEN');
        };
        assert.deepEqual(await createOnce({ id: 'discord:2' }, known.find, create), {
            value: 'winner',
            replayed: true,
        });
    });

    test('other failures, or a taken source that cannot be found, are passed on', async () => {
        await assert.rejects(
            createOnce({ id: 'x' }, store().find, async () => {
                throw new Error('boom');
            }),
            /boom/,
        );
        await assert.rejects(
            createOnce({ id: 'x' }, store().find, async () => {
                throw new DomainError('TASK_SOURCE_TAKEN');
            }),
            (error) => error.code === 'TASK_SOURCE_TAKEN',
        );
    });
});
