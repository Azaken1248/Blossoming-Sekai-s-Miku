import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, NOW, at, member, task, tasks, useRepositories } from './repositorySupport.js';

useRepositories();

describe('extending a task', () => {
    test('an extension reopens a late task only when its new deadline is ahead', async () => {
        const user = await member();
        const late = { status: 'LATE', deadline: at(-DAY), firstReminderSent: true, finalReminderSent: true };
        const ahead = await tasks.extend(await task(user, late), DAY + 1);
        assert.deepEqual(
            [ahead.status, ahead.deadline, ahead.firstReminderSent, ahead.finalReminderSent],
            ['PENDING', at(1), false, false],
        );
        assert.equal((await tasks.extend(await task(user, late), DAY)).status, 'LATE');
        const done = await task(user, { status: 'COMPLETED', completedAt: NOW });
        assert.equal((await tasks.extend(done, DAY)).status, 'COMPLETED');
    });
});
