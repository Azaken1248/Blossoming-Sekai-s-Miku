import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Assignment, DAY, at, useRepositories } from './repositorySupport.js';

useRepositories();

const records = () => import('../../Utils/DBUtils/activityRecords.ts');

const raw = async (fields) => {
    const { insertedId } = await Assignment.collection.insertOne(
        {
            userId: new mongoose.Types.ObjectId(),
            discordUserId: '11',
            roleCategoryId: '1',
            taskType: 'skit',
            deadline: at(DAY),
            ...fields,
        },
        { bypassDocumentValidation: true },
    );
    return insertedId.toString();
};

const byKey = (left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right));

describe('task groups', () => {
    test('groups a member tasks by status, role, finish month and timeliness, in the database', async () => {
        const legacy = await raw({});
        const early = await raw({ status: 'COMPLETED', roleName: 'VA', completedAt: at(-DAY), extensionCount: 1 });
        await raw({ status: 'COMPLETED', roleName: 'VA', completedAt: at(-2 * DAY), extensionCount: 2 });
        const late = await raw({ status: 'COMPLETED', roleName: 'VA', completedAt: at(2 * DAY) });
        const undated = await raw({ status: 'COMPLETED', roleName: 'Mixer', completedAt: null });
        await raw({ discordUserId: '12', status: 'COMPLETED', roleName: 'VA', completedAt: at(-DAY) });
        const { taskGroups } = await records();
        const groups = await taskGroups('11');
        assert.deepEqual(
            groups.sort(byKey),
            [
                { status: null, roleName: null, month: null, onTime: null, count: 1, extensions: 0, first: legacy },
                {
                    status: 'COMPLETED',
                    roleName: 'Mixer',
                    month: null,
                    onTime: null,
                    count: 1,
                    extensions: 0,
                    first: undated,
                },
                {
                    status: 'COMPLETED',
                    roleName: 'VA',
                    month: '2026-06',
                    onTime: false,
                    count: 1,
                    extensions: 0,
                    first: late,
                },
                {
                    status: 'COMPLETED',
                    roleName: 'VA',
                    month: '2026-06',
                    onTime: true,
                    count: 2,
                    extensions: 3,
                    first: early,
                },
            ].sort(byKey),
        );
        assert.deepEqual(await taskGroups('99'), []);
    });

    test('pages a legacy task with every missing field filled in', async () => {
        const id = await raw({});
        const { pageMemberTasks } = await records();
        const [task] = await pageMemberTasks('11', undefined, { sort: '-assignedAt', limit: 5, cursor: undefined });
        assert.deepEqual(task, {
            _id: id,
            taskName: '',
            taskType: 'skit',
            roleName: '',
            status: 'PENDING',
            assignedAt: null,
            deadline: at(DAY),
            completedAt: null,
            extensionCount: 0,
            hasExtended: false,
        });
    });
});
