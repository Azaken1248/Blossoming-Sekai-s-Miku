import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { at, DAY, member, members, NOW, stored, task, tasks, useRepositories } from './repositorySupport.js';

useRepositories();

describe('excusing open tasks', () => {
    test('closes the pending and late ones of one member, with nothing left to announce', async () => {
        const user = await member();
        const pending = await task(user, { deadline: at(DAY) });
        const paused = await task(user, { deadline: null, pausedAt: at(-DAY) });
        const late = await task(user, {
            status: 'LATE',
            deadline: at(-DAY),
            lateNotice: true,
            lateStrikes: 2,
            lateStrikeAdded: true,
            lateNoticePosted: true,
        });
        const done = await task(user, { status: 'COMPLETED' });
        const other = await task(await member('12'), { deadline: at(DAY) });
        const excused = await tasks.excuseOpen('11');
        assert.deepEqual(
            excused.map(({ id }) => id),
            [pending, paused, late],
        );
        const rows = await Promise.all([pending, paused, late].map(stored));
        assert.deepEqual(
            rows.map(({ status, deadline, pausedAt }) => [status, deadline, pausedAt]),
            [
                ['EXCUSED', at(DAY), null],
                ['EXCUSED', NOW, null],
                ['EXCUSED', at(-DAY), null],
            ],
        );
        for (const field of ['lateNotice', 'lateStrikes', 'lateStrikeAdded', 'lateNoticePosted']) {
            assert.equal(rows[2][field], undefined, field);
        }
        assert.deepEqual([(await stored(done)).status, (await stored(other)).status], ['COMPLETED', 'PENDING']);
        assert.deepEqual(await tasks.excuseOpen('11'), []);
    });

    test('an extension approved on a card is refused once the task is excused or completed', async () => {
        for (const status of ['EXCUSED', 'COMPLETED']) {
            const id = await task(await member(`2${status.length}`), { status, deadline: at(DAY) });
            const seen = { deadline: at(DAY), extensionCount: 0 };
            await assert.rejects(tasks.extend(id, DAY, seen), { message: 'TASK_CHANGED' });
            assert.deepEqual((await stored(id)).deadline, at(DAY));
        }
    });
});

describe('deboarded members', () => {
    test('leaves deboarded members out of the free list and says they are deboarded', async () => {
        await member('11', { isDeboarded: true });
        await member('12');
        assert.deepEqual(
            (await members.listFree()).map(({ discordId }) => discordId),
            ['12'],
        );
        assert.equal((await members.findAvailability('11')).isDeboarded, true);
        assert.equal((await members.findAvailability('12')).isDeboarded, false);
    });

    test('finds deboarded members who still have open tasks', async () => {
        await task(await member('11', { isDeboarded: true }), { status: 'LATE' });
        await task(await member('12', { isDeboarded: true }), { status: 'EXCUSED' });
        await task(await member('13'));
        assert.deepEqual(await members.listDeboardedWithOpenTasks(), ['11']);
    });
});
