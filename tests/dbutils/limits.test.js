import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, at, lowered, member, task, useRepositories } from './repositorySupport.js';

useRepositories();

describe('the limits a server sets', () => {
    test('stop strikes, whoever adds them', async () => {
        const user = await member();
        const counts = [];
        for (let index = 0; index < 3; index += 1) counts.push(await lowered.members.addStrike('11'));
        assert.deepEqual(counts, [1, 2, 2]);
        const late = await task(user, { deadline: at(-DAY) });
        assert.deepEqual(await lowered.tasks.markLateAndStrike(late), {
            outcome: 'late',
            change: { from: 2, to: 2 },
        });
    });

    test('stop extensions', async () => {
        const id = await task(await member());
        assert.equal((await lowered.tasks.extend(id, DAY)).extensionCount, 1);
        await assert.rejects(lowered.tasks.extend(id, DAY), { message: 'ALREADY_EXTENDED' });
    });
});
