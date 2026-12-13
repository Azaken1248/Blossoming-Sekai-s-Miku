import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { NOW, DAY, at, tasks, member, task, stored, newTask, useRepositories } from './repositorySupport.js';

useRepositories();

describe('paused tasks', () => {
    test('starts paused, with no deadline, for a member on hiatus', async () => {
        const created = await tasks.create(newTask(await member('11', { isOnHiatus: true }), { durationMs: 3 * DAY }));
        assert.deepEqual(
            [created.deadline, created.pausedAt, created.durationMs, created.status],
            [null, NOW, 3 * DAY, 'PENDING'],
        );
    });

    test('a task finished while paused ends its pause and is due when it was finished', async () => {
        const user = await member('11', { isOnHiatus: true });
        const paused = { deadline: null, pausedAt: at(-DAY) };
        const done = await tasks.complete(await task(user, paused));
        assert.deepEqual([done.deadline, done.pausedAt], [NOW, null]);
        const forgiven = await tasks.completeAndForgive(await task(user, paused));
        assert.deepEqual([forgiven.task.deadline, forgiven.task.pausedAt], [NOW, null]);
        const running = await tasks.complete(await task(user));
        assert.deepEqual([running.deadline, running.pausedAt], [at(5 * DAY), null]);
    });

    test('refuses to extend a paused task, which has no deadline', async () => {
        const id = await task(await member(), { deadline: null, pausedAt: at(-DAY) });
        await assert.rejects(tasks.extend(id, DAY), { message: 'TASK_PAUSED' });
        await assert.rejects(tasks.extend(id, DAY, { deadline: null, extensionCount: 0 }), { message: 'TASK_PAUSED' });
        await assert.rejects(tasks.extend(id, DAY, { deadline: at(DAY), extensionCount: 0 }), {
            message: 'TASK_CHANGED',
        });
        assert.equal((await stored(id)).extensionCount, 0);
    });
});
