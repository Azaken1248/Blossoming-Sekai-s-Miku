import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { REMINDER_THRESHOLDS } from '../../Config/roleTable.ts';
import { DAY, NOW, at, member, task, tasks, members, useRepositories, User, Assignment } from './repositorySupport.js';

useRepositories();

const keysOf = async (model) =>
    (await model.collection.listIndexes().toArray()).map(({ key }) => JSON.stringify(key)).sort();

const models = async () => {
    await Promise.all([
        import('../../DB/Schemas/auditEvent.ts'),
        import('../../DB/Schemas/taskRequest.ts'),
        import('../../DB/Schemas/hiatusRequest.ts'),
    ]);
};

const profiled = async (work) => {
    const db = mongoose.connection.db;
    await db.command({ profile: 0 });
    await db
        .collection('system.profile')
        .drop()
        .catch(() => {});
    await db.command({ profile: 2 });
    try {
        await work();
    } finally {
        await db.command({ profile: 0 });
    }
    return db
        .collection('system.profile')
        .find({ planSummary: { $exists: true } })
        .toArray();
};

const page = (sort) => ({ sort, limit: 20, cursor: undefined });

const drain = async (pages) => {
    for await (const _page of pages);
};

describe('indexes', () => {
    test('tasks and members carry the indexes their hot reads need', async () => {
        assert.deepEqual(await keysOf(Assignment), [
            '{"_id":1}',
            '{"assignedAt":-1,"_id":1}',
            '{"discordUserId":1,"assignedAt":-1,"_id":1}',
            '{"discordUserId":1,"status":1,"completedAt":-1,"deadline":-1}',
            '{"lateNotice":1,"_id":1}',
            '{"roleName":1,"status":1}',
            '{"sourceId":1}',
            '{"status":1,"deadline":1,"_id":1}',
        ]);
        assert.deepEqual(await keysOf(User), [
            '{"_id":1}',
            '{"discordId":1}',
            '{"discordNameGrams":1,"joinedAt":-1,"_id":1}',
            '{"joinedAt":-1,"_id":1}',
            '{"searchGrams":1,"joinedAt":-1,"_id":1}',
            '{"strikes":-1,"_id":1}',
        ]);
    });

    test('no hot read scans a whole collection', async () => {
        await models();
        const activity = await import('../../Utils/DBUtils/activityRecords.ts');
        const api = await import('../../Utils/DBUtils/apiRecords.ts');
        const analytics = await import('../../Utils/DBUtils/analyticsRecords.ts');
        const user = await member('11', { strikes: 1 });
        const id = await task(user);
        await task(user, { status: 'COMPLETED', completedAt: at(-DAY) });
        await task(user, { status: 'LATE', deadline: at(-DAY) });
        await task(user, { assignedAt: at(-5 * DAY), deadline: at(DAY) });
        await task(user, { deadline: at(-DAY) });
        await task(user, { status: 'LATE', deadline: at(-DAY), lateNotice: true, lateStrikes: 1 });
        const reads = await profiled(async () => {
            await members.findByDiscordId('11');
            await members.findProfile('11');
            await members.findAvailability('11');
            await members.isActive('11');
            await members.countWithStrikes();
            await members.pageWithStrikes(0, 20);
            await tasks.findById(id);
            await tasks.findByIdentifier('11', 'skit');
            await tasks.listOpen('11');
            await members.findByIds([user._id.toString()]);
            await drain(tasks.dueReminders(REMINDER_THRESHOLDS, 1));
            await tasks.remindable(['11'], at(DAY));
            await drain(tasks.overdue(1));
            await drain(tasks.lateNotices(1));
            await tasks.countHistory({ discordUserId: '11' });
            await tasks.pageHistory({ discordUserId: '11' }, 5, 5);
            await tasks.countHistory({});
            await tasks.pageHistory({}, 5, 5);
            await activity.taskGroups('11');
            await activity.pageMemberTasks('11', undefined, page('-assignedAt'));
            await activity.pageMemberTasks('11', 'PENDING', page('-assignedAt'));
            await activity.pageHistory('11', ['task.assigned'], page('-at'));
            await activity.memberRequests('11', 50);
            await api.memberRecord('11');
            await api.storedMember('11');
            await api.summaryRecord('11');
            await api.fetchPendingTask('11');
            await api.pageOverdueTasks(page('deadline'), NOW);
            await api.pageUsers({ search: '', page: page('-joinedAt') });
            await analytics.pageAssignments({}, page('-assignedAt'));
            await analytics.pageAssignments({ status: 'PENDING' }, page('-assignedAt'));
            await analytics.pageAssignments({ roleName: 'VA' }, page('-assignedAt'));
            await analytics.pageRoster(page('-joinedAt'));
        });
        const scans = reads
            .filter(({ planSummary }) => planSummary.includes('COLLSCAN'))
            .map(({ ns, command }) => `${ns} ${JSON.stringify(command.filter ?? command.pipeline ?? command.query)}`);
        assert.deepEqual(scans, []);
        assert.ok(reads.length >= 30, `only ${String(reads.length)} reads were profiled`);
    });
});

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
        const plans = await profiled(() => members.pageWithStrikes(0, 5));
        assertServed(
            plans.filter(({ planSummary }) => !planSummary.startsWith('COUNT')),
            'users',
            'strikes: -1, _id: 1',
        );
    });

    test("a member's task history and task page, newest assigned first", async () => {
        await seed();
        const { pageMemberTasks } = await import('../../Utils/DBUtils/activityRecords.ts');
        const plans = await profiled(async () => {
            await tasks.pageHistory({ discordUserId: '11' }, 0, 5);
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
        const plans = await profiled(() => members.findProfile('11'));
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
        const plans = await profiled(() =>
            pageHistory('11', ['task.assigned'], { sort: '-at', limit: 3, cursor: undefined }),
        );
        assertServed(plans, 'auditevents', 'target.discordId: 1, at: -1, _id: 1');
    });

    test('a member search reads only members holding every piece of the text', async () => {
        await seed();
        await member('31', { username: 'Hatsune Miku' });
        const { pageUsers } = await import('../../Utils/DBUtils/apiRecords.ts');
        let found;
        const plans = await profiled(async () => {
            found = await pageUsers({ search: 'NE mI', page: { sort: '-joinedAt', limit: 5, cursor: undefined } });
        });
        assert.deepEqual(
            found.map(({ discordId }) => discordId),
            ['31'],
        );
        const [read] = plans.filter(({ ns }) => ns.endsWith('.users'));
        assert.equal(
            read.planSummary,
            'IXSCAN { searchGrams: 1, joinedAt: -1, _id: 1 }, IXSCAN { discordNameGrams: 1, joinedAt: -1, _id: 1 }',
        );
        assert.equal(read.hasSortStage ?? false, false);
        assert.equal(read.docsExamined, 1);
    });
});
