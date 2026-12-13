import { fakeAudit } from '../support/audit.js';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createProfileService, ROSTER_SORT } from '../../Services/profileService.ts';
import { decodeCursor } from '../../Utils/domain/cursor.ts';
import { createRecordService } from '../../Services/recordService.ts';

const ROLE_NAMES = new Map([
    ['111', 'VA'],
    ['222', '@everyone'],
]);

const groupsOf = (tasks) =>
    tasks.map(({ status = null, roleName = null }, index) => ({
        status,
        roleName,
        month: null,
        onTime: null,
        count: 1,
        extensions: 0,
        first: String(index).padStart(3, '0'),
    }));

const setUp = ({ users = [], member = null, tasks = [], roles = null, person = null, avatar = null } = {}) => {
    const calls = [];
    const note =
        (name, value) =>
        async (...args) => {
            calls.push([name, ...args]);
            return value;
        };
    const service = createProfileService({
        records: {
            listUsers: note('listUsers', users),
            pageUsers: note('pageUsers', users),
            summaryRecord: note('summaryRecord', member),
            storedMember: note('storedMember', member),
            profile: note('profile', member),
            taskGroups: note('taskGroups', groupsOf(tasks)),
        },
        guild: {
            avatar: note('avatar', { avatarUrl: avatar }),
            roles: note('roles', roles),
            find: note('find', person),
        },
        roleName: (stored) => ROLE_NAMES.get(stored),
        describe: (facts) => JSON.stringify(facts),
    });
    return { calls, service };
};

describe('roster page', () => {
    test('pages newest first with a cursor, naming roles like the roster', async () => {
        const users = [
            { _id: 'a', discordId: '1', joinedAt: 'j1', roles: ['111'] },
            { _id: 'b', discordId: '2', joinedAt: 'j2' },
        ];
        const { calls, service } = setUp({ users });
        assert.equal(ROSTER_SORT, '-joinedAt');
        const page = await service.rosterPage({ search: 'x', limit: 1, cursor: 'c' });
        assert.deepEqual(page.data, [{ ...users[0], storedRoles: ['VA'], actualRoles: ['VA'] }]);
        assert.deepEqual(decodeCursor('-joinedAt', page.next), ['j1', 'a']);
        assert.deepEqual(calls, [
            ['pageUsers', { search: 'x', page: { sort: '-joinedAt', limit: 1, cursor: 'c' } }],
            ['roles'],
        ]);
    });
});

describe('roster', () => {
    const synced = (fields) => ({ inGuild: true, syncedAt: 'now', ...fields });
    const users = [
        {
            discordId: '1',
            username: 'one',
            roles: ['111', '222', 'Custom', ''],
            discord: synced({ displayName: 'One!', avatar: 'a1', roleIds: ['r9'] }),
        },
        { discordId: '2', username: 'two' },
        {
            discordId: '3',
            username: '',
            roles: 'not a list',
            discord: synced({ displayName: null, avatar: null, roleIds: ['222', '111', 'r2'] }),
        },
    ];
    const withoutDiscord = ({ discord: _discord, ...user }) => user;

    test('without a guild, every member with their stored roles named and nothing from Discord', async () => {
        const { calls, service } = setUp({ users });
        assert.deepEqual(await service.roster({ limit: 5, search: 'o' }), [
            { ...withoutDiscord(users[0]), storedRoles: ['VA', 'Custom'], actualRoles: ['VA', 'Custom'] },
            { ...users[1], storedRoles: [], actualRoles: [] },
            { ...withoutDiscord(users[2]), storedRoles: [], actualRoles: [] },
        ]);
        assert.deepEqual(calls, [['listUsers', { limit: 5, search: 'o' }], ['roles']]);
    });

    test('with a guild, named, pictured and given live roles from what the bot stored', async () => {
        const { service } = setUp({ users, roles: ROLE_NAMES });
        assert.deepEqual(await service.roster({}), [
            {
                ...withoutDiscord(users[0]),
                username: 'One!',
                avatarUrl: 'https://cdn.discordapp.com/avatars/1/a1.png?size=512',
                storedRoles: ['VA', 'Custom'],
                actualRoles: ['VA', 'Custom'],
            },
            { ...users[1], username: 'two', avatarUrl: null, storedRoles: [], actualRoles: [] },
            {
                ...withoutDiscord(users[2]),
                username: 'Unknown User',
                avatarUrl: null,
                storedRoles: [],
                actualRoles: ['VA'],
            },
        ]);
    });
});

describe('summary', () => {
    test('nobody without a record', async () => {
        const { calls, service } = setUp();
        assert.equal(await service.summary('1'), null);
        assert.deepEqual(calls, [['summaryRecord', '1']]);
    });

    test('a member in the guild', async () => {
        const member = { discordId: '1', username: 'one', strikes: 1, isOnHiatus: true, roles: ['111'] };
        const tasks = [{ status: 'COMPLETED', roleName: 'mixer' }, { roleName: 'VA' }, { roleName: 'mixer' }];
        const person = { displayName: 'One!', avatarUrl: 'guild', roleNames: ['Editor'] };
        const { calls, service } = setUp({ member, tasks, person, avatar: 'discord' });
        assert.deepEqual(await service.summary('1'), {
            ...member,
            username: 'One!',
            avatarUrl: 'guild',
            storedRoles: ['VA'],
            actualRoles: ['Editor'],
            totalAssignments: 3,
            tasksCompleted: 1,
            topTaskRoles: ['mixer', 'VA'],
            mikuDescription: JSON.stringify({
                username: 'One!',
                strikes: 1,
                isOnHiatus: true,
                tasksCompleted: 1,
                topTaskRoles: ['mixer', 'VA'],
            }),
            isGuildMember: true,
        });
        assert.deepEqual(calls, [
            ['summaryRecord', '1'],
            ['taskGroups', '1'],
            ['avatar', '1'],
            ['find', '1'],
        ]);
    });

    test('a member with no tasks shows their roles as work roles', async () => {
        const member = { discordId: '1', roles: ['111', 'B', 'C', 'D'] };
        const { service } = setUp({ member, avatar: 'discord' });
        const summary = await service.summary('1');
        assert.deepEqual(summary.topTaskRoles, ['VA', 'B', 'C']);
        assert.equal(summary.avatarUrl, 'discord');
        assert.equal(summary.username, 'Unknown User');
        assert.equal(summary.isGuildMember, false);
        assert.deepEqual(JSON.parse(summary.mikuDescription), {
            username: 'Unknown User',
            strikes: 0,
            isOnHiatus: false,
            tasksCompleted: 0,
            topTaskRoles: ['VA', 'B', 'C'],
        });
    });
});

describe('card', () => {
    test('nobody without a record', async () => {
        const { service } = setUp();
        assert.equal(await service.card('1'), null);
    });

    test('every server role, the top three work roles, and the facts the card draws', async () => {
        const member = {
            discordId: '1',
            username: 'one',
            roles: ['A', 'B', 'C'],
            strikes: 2,
            isOnHiatus: true,
            isDeboarded: true,
            joinedAt: 'j',
        };
        const tasks = [
            { roleName: 'x' },
            { roleName: 'y' },
            { roleName: 'z' },
            { roleName: 'w' },
            { status: 'COMPLETED', roleName: 'x' },
        ];
        const { service } = setUp({ member, tasks, avatar: 'discord' });
        assert.deepEqual(await service.card('1'), {
            discordId: '1',
            username: 'one',
            avatarUrl: 'discord',
            isOnHiatus: true,
            isDeboarded: true,
            strikes: 2,
            joinedAt: 'j',
            serverRoles: ['A', 'B', 'C'],
            workRoles: ['x', 'y', 'z'],
            tasksCompleted: 1,
            description: JSON.stringify({
                username: 'one',
                strikes: 2,
                isOnHiatus: true,
                tasksCompleted: 1,
                topTaskRoles: ['x', 'y', 'z'],
            }),
        });
        const plain = setUp({ member: { discordId: '2' }, tasks: [] });
        const facts = await plain.service.card('2');
        assert.deepEqual(
            [facts.avatarUrl, facts.isOnHiatus, facts.isDeboarded, facts.strikes, facts.joinedAt],
            [null, false, false, 0, null],
        );
    });
});

test('stored records pass through unchanged', async () => {
    const member = { discordId: '1', any: 'thing' };
    const { calls, service } = setUp({ member });
    assert.equal(await service.record('1'), member);
    assert.equal(await service.storedMember('2'), member);
    assert.deepEqual(calls, [
        ['profile', '1'],
        ['storedMember', '2'],
    ]);
});

const RULES = { 10: { name: 'VA', tasks: { skit: 1000 }, extension: 0 } };
const NOW = new Date('2026-06-15T12:00:00.000Z');

const RECORD = { _id: 't', discordUserId: '1', taskType: 'skit', taskName: '', deadline: 'later' };

const recordWorld = (owner, completed = RECORD) => {
    const calls = [];
    const audit = fakeAudit();
    const records = Object.fromEntries(
        [
            'findOrCreateUser',
            'taskOwner',
            'createAssignment',
            'completeAssignment',
            'extendAssignment',
            'fetchPendingTask',
            'fetchOverdueTasks',
            'pageOverdueTasks',
        ].map((name) => [
            name,
            async (...args) => {
                calls.push([name, ...args]);
                if (name === 'taskOwner') return owner;
                if (name === 'pageOverdueTasks')
                    return [
                        { _id: 'a', deadline: 'd1' },
                        { _id: 'b', deadline: 'd2' },
                    ];
                if (name === 'completeAssignment') return completed;
                if (name === 'createAssignment' || name === 'extendAssignment') return RECORD;
                return name === 'fetchOverdueTasks' ? [] : name;
            },
        ]),
    );
    return {
        calls,
        entries: audit.entries,
        service: createRecordService({ records, rules: () => RULES, clock: { now: () => NOW }, audit }),
    };
};
const RECORD_TARGET = { discordId: '1', taskId: 't', taskTitle: 'skit' };

const request = (changes = {}) => ({
    discordId: '1',
    roleCategoryId: '10',
    roleName: undefined,
    taskType: 'skit',
    taskName: 'n',
    description: 'd',
    duration: null,
    ...changes,
});

test('overdue tasks are paged by deadline, as of now', async () => {
    const { calls, service } = recordWorld(null);
    const page = await service.overduePage({ limit: 1 });
    assert.deepEqual(page.data, [{ _id: 'a', deadline: 'd1' }]);
    assert.deepEqual(decodeCursor('deadline', page.next), ['d1', 'a']);
    assert.deepEqual(calls, [['pageOverdueTasks', { sort: 'deadline', limit: 1, cursor: undefined }, NOW]]);
});

test('the record service hands every call to the records and records each write', async () => {
    const { calls, entries, service } = recordWorld(null);
    assert.equal(await service.register('1', 'one'), 'findOrCreateUser');
    assert.equal(await service.complete('t'), RECORD);
    assert.equal(await service.extend('t', 5), RECORD);
    assert.equal(await service.pending('1'), 'fetchPendingTask');
    assert.deepEqual(await service.overdue(), []);
    assert.deepEqual(calls, [
        ['taskOwner', '1'],
        ['findOrCreateUser', '1', 'one'],
        ['completeAssignment', 't'],
        ['extendAssignment', 't', 5],
        ['fetchPendingTask', '1'],
        ['fetchOverdueTasks'],
    ]);
    assert.deepEqual(entries, [
        { action: 'member.onboarded', target: { discordId: '1' } },
        { action: 'task.completed', target: RECORD_TARGET },
        { action: 'task.extended', target: RECORD_TARGET, change: { extensionMs: 5, deadline: { to: 'later' } } },
    ]);
});

test('registering a known member, or completing a task that is not open, records nothing', async () => {
    const { entries, service } = recordWorld({ memberId: 'm', discordId: '1', isDeboarded: false }, null);
    await service.register('1', 'one');
    assert.equal(await service.complete('t'), null);
    assert.deepEqual(entries, []);
});

test('a task record with no title is recorded without one', async () => {
    const { entries, service } = recordWorld(null, { _id: 't', discordUserId: '1', taskType: '', taskName: '' });
    await service.complete('t');
    assert.deepEqual(entries, [{ action: 'task.completed', target: { discordId: '1', taskId: 't' } }]);
});

test('a task record is titled by its name, or by its type when the name is missing', async () => {
    const titleOf = async (names) => {
        const { entries, service } = recordWorld(null, { _id: 't', discordUserId: '1', ...names });
        await service.complete('t');
        return entries[0].target.taskTitle;
    };
    assert.equal(await titleOf({ taskName: 'Intro', taskType: 'skit' }), 'Intro');
    assert.equal(await titleOf({ taskName: null, taskType: 'skit' }), 'skit');
    assert.equal(await titleOf({ taskType: 'skit' }), 'skit');
});

describe('assigning through the API', () => {
    const owner = { memberId: 'm', discordId: '1', isDeboarded: false };

    test('takes the length and role name from the rules, and records the stored deadline', async () => {
        const { calls, entries, service } = recordWorld(owner);
        assert.equal(await service.assign(request()), RECORD);
        assert.deepEqual(entries, [
            {
                action: 'task.assigned',
                target: RECORD_TARGET,
                change: { deadline: { to: 'later' } },
            },
        ]);
        assert.deepEqual(calls, [
            ['taskOwner', '1'],
            [
                'createAssignment',
                {
                    memberId: 'm',
                    discordUserId: '1',
                    roleCategoryId: '10',
                    roleName: 'VA',
                    taskType: 'skit',
                    taskName: 'n',
                    description: 'd',
                    durationMs: 1000,
                },
            ],
        ]);
    });

    test('a given duration wins, and a given role name is stored as the role names it', async () => {
        const { calls, service } = recordWorld(owner);
        await service.assign(request({ duration: 5, roleName: ' va ' }));
        assert.deepEqual([calls[1][1].roleName, calls[1][1].durationMs], ['VA', 5]);
    });

    test('refuses before looking the member up', async () => {
        const { calls, service } = recordWorld(owner);
        await assert.rejects(service.assign(request({ taskType: 'nope' })), { code: 'TASK_TYPE_INVALID' });
        const mismatch = { code: 'ROLE_NAME_MISMATCH', details: { roleName: 'Lead', expected: 'VA' } };
        await assert.rejects(service.assign(request({ roleName: 'Lead' })), mismatch);
        assert.deepEqual(calls, []);
    });

    test('refuses a member who is missing or deboarded', async () => {
        await assert.rejects(recordWorld(null).service.assign(request()), { code: 'MEMBER_NOT_FOUND' });
        const deboarded = recordWorld({ ...owner, isDeboarded: true });
        await assert.rejects(deboarded.service.assign(request()), { code: 'MEMBER_DEBOARDED' });
        assert.deepEqual(deboarded.calls, [['taskOwner', '1']]);
    });
});
