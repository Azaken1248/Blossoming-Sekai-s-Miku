import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { DAY, at, member, members, task, tasks, useRepositories } from './repositorySupport.js';

useRepositories();

const plansOf = async (work) => {
    const db = mongoose.connection.db;
    await db.command({ profile: 0 });
    await db
        .collection('system.profile')
        .drop()
        .catch(() => undefined);
    await db.command({ profile: 2 });
    try {
        await work();
    } finally {
        await db.command({ profile: 0 });
    }
    return db
        .collection('system.profile')
        .find({ planSummary: { $exists: true } })
        .project({ ns: 1, planSummary: 1, hasSortStage: 1, docsExamined: 1, nreturned: 1 })
        .toArray();
};

const assertServed = (plans, collection, index) => {
    const reads = plans.filter(({ ns }) => ns.endsWith(`.${collection}`));
    assert.ok(reads.length > 0, `no read of ${collection}`);
    for (const read of reads) {
        assert.equal(read.planSummary, `IXSCAN { ${index} }`);
        assert.equal(read.hasSortStage ?? false, false);
    }
    return reads;
};

const seed = async () => {
    const owner = await member('11');
    for (let index = 0; index < 12; index += 1) {
        await task(owner, {
            status: index % 3 === 0 ? 'COMPLETED' : 'PENDING',
            assignedAt: at(-index * DAY),
            completedAt: index % 3 === 0 ? at(-index * DAY + 1) : undefined,
        });
    }
    for (let index = 0; index < 8; index += 1) await member(`2${String(index)}`, { strikes: (index % 3) + 1 });
    return owner;
};

describe('reads served in index order, with no in-memory sort', () => {
    test('members with strikes', async () => {
        await seed();
        const plans = await plansOf(() => members.pageWithStrikes(0, 5));
        assertServed(
            plans.filter(({ planSummary }) => !planSummary.startsWith('COUNT')),
            'users',
            'strikes: -1, _id: 1',
        );
    });

    test("a member's task history and task page, newest assigned first", async () => {
        await seed();
        const { pageMemberTasks } = await import('../../Utils/DBUtils/activityRecords.ts');
        const plans = await plansOf(async () => {
            await tasks.listHistory({ discordUserId: '11', limit: 5 });
            await pageMemberTasks('11', undefined, { sort: '-assignedAt', limit: 5, cursor: undefined });
        });
        const reads = assertServed(
            plans.filter(({ ns }) => ns.endsWith('.assignments')),
            'assignments',
            'discordUserId: 1, assignedAt: -1, _id: 1',
        );
        assert.ok(reads.every(({ docsExamined }) => docsExamined <= 6));
    });

    test("a member's five most recently finished tasks", async () => {
        await seed();
        const plans = await plansOf(() => members.findProfile('11'));
        const recent = plans.filter(({ ns, nreturned }) => ns.endsWith('.assignments') && nreturned === 4);
        assert.equal(recent.length, 1);
        assert.equal(recent[0].planSummary, 'IXSCAN { discordUserId: 1, status: 1, completedAt: -1, deadline: -1 }');
        assert.equal(recent[0].hasSortStage ?? false, false);
    });

    test("a member's audit history page", async () => {
        await seed();
        const events = mongoose.connection.db.collection('auditevents');
        await events.insertMany(
            Array.from({ length: 10 }, (_unused, index) => ({
                at: at(-index * DAY),
                action: index % 2 === 0 ? 'task.assigned' : 'strike.added',
                actor: { kind: 'system', id: 'scheduler' },
                target: { discordId: '11' },
            })),
        );
        const { pageHistory } = await import('../../Utils/DBUtils/activityRecords.ts');
        const plans = await plansOf(() =>
            pageHistory('11', ['task.assigned'], { sort: '-at', limit: 3, cursor: undefined }),
        );
        assertServed(plans, 'auditevents', 'target.discordId: 1, at: -1, _id: 1');
    });

    test('a member search reads only members holding every piece of the text', async () => {
        await seed();
        await member('31', { username: 'Hatsune Miku' });
        const { pageUsers } = await import('../../Utils/DBUtils/apiRecords.ts');
        let found;
        const plans = await plansOf(async () => {
            found = await pageUsers({ search: 'NE mI', page: { sort: '-joinedAt', limit: 5, cursor: undefined } });
        });
        assert.deepEqual(
            found.map(({ discordId }) => discordId),
            ['31'],
        );
        const [read] = plans.filter(({ ns }) => ns.endsWith('.users'));
        assert.equal(read.planSummary, 'IXSCAN { searchGrams: 1 }');
        assert.equal(read.docsExamined, 1);
    });
});
