import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Assignment, tasks, member, newTask, useRepositories } from './repositorySupport.js';

useRepositories();

describe('task sources', () => {
    test('keeps one task per source and finds it again', async () => {
        const user = await member();
        const created = await tasks.create(newTask(user, { sourceId: 'discord:1', sourceHash: 'h' }));
        await assert.rejects(tasks.create(newTask(user, { sourceId: 'discord:1' })), { message: 'TASK_SOURCE_TAKEN' });
        assert.deepEqual(await tasks.findBySource('discord:1'), { value: created, hash: 'h' });
        const unhashed = await tasks.create(newTask(user, { sourceId: 'discord:2' }));
        assert.deepEqual(await tasks.findBySource('discord:2'), { value: unhashed, hash: null });
        assert.equal(await tasks.findBySource('discord:3'), null);
        await assert.rejects(tasks.create(newTask(await member('12'), { sourceId: 'discord:1' })), {
            message: 'TASK_SOURCE_TAKEN',
        });
        const stored = await Assignment.findById(created.id).lean();
        assert.equal(stored.sourceId, undefined);
        assert.equal(Object.hasOwn(created, 'sourceId'), false);
        assert.equal(await Assignment.countDocuments({ sourceId: 'discord:1' }), 1);
    });

    test('passes on other write failures', async (t) => {
        const user = await member();
        t.mock.method(Assignment.prototype, 'save', () => Promise.reject(new Error('write failed')));
        await assert.rejects(tasks.create(newTask(user, { sourceId: 'discord:9' })), /write failed/);
    });
});
