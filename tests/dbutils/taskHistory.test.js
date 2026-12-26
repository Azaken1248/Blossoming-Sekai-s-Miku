import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { at, member, task, tasks, useRepositories } from './repositorySupport.js';

useRepositories();

describe('task history', () => {
    test('pages cover every task once, also when many were assigned at the same moment', async () => {
        const user = await member();
        for (let index = 0; index < 53; index += 1) await task(user, { assignedAt: at(0) });
        assert.equal(await tasks.countHistory({}), 53);
        const pages = [];
        for (let skip = 0; skip < 53; skip += 5) pages.push(await tasks.pageHistory({}, skip, 5));
        assert.deepEqual([pages.length, pages.at(-1).length], [11, 3]);
        assert.equal(new Set(pages.flat().map(({ id }) => id)).size, 53);
    });
});
