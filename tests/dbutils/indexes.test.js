import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { REMINDER_THRESHOLDS } from '../../Config/roleTable.ts';
import { DAY, NOW, at, member, task, tasks, members, useRepositories, User, Assignment } from './repositorySupport.js';

useRepositories();

const keysOf = async (model) =>
    (await model.collection.listIndexes().toArray()).map(({ key }) => JSON.stringify(key)).sort();

const models = async () => {
    const [{ default: AuditEvent }, { default: TaskRequest }, { default: HiatusRequest }] = await Promise.all([
        import('../../DB/Schemas/auditEvent.ts'),
        import('../../DB/Schemas/taskRequest.ts'),
        import('../../DB/Schemas/hiatusRequest.ts'),
    ]);
    await Promise.all([AuditEvent.init(), TaskRequest.init(), HiatusRequest.init()]);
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
            '{"discordUserId":1,"status":1}',
            '{"lateNotice":1,"_id":1}',
            '{"roleName":1,"status":1}',
            '{"status":1,"deadline":1,"_id":1}',
        ]);
        assert.deepEqual(await keysOf(User), [
            '{"_id":1}',
            '{"discordId":1}',
            '{"joinedAt":-1,"_id":1}',
            '{"strikes":-1}',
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
            await drain(tasks.overdue(1));
            await drain(tasks.lateNotices(1));
            await tasks.listHistory({ discordUserId: '11' });
            await tasks.listHistory({});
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
