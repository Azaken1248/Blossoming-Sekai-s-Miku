import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createAssignmentService } from '../../Services/assignmentService.ts';
import { createAuditService } from '../../Services/auditService.ts';
import { createMemberService } from '../../Services/memberService.ts';
import { createStrikeService, STRIKES_PAGE_SIZE } from '../../Services/strikeService.ts';
import { WEEK } from '../../Utils/domain/durations.ts';
import { fakeAudit } from '../support/audit.js';
import { RULES, fakes, task, member, refuses } from './fakes.js';

describe('layering', () => {
    test('no service imports Discord, Express, Mongoose or a schema', async () => {
        const directory = new URL('../../Services/', import.meta.url);
        for (const file of await readdir(directory)) {
            const source = await readFile(new URL(file, directory), 'utf8');
            assert.doesNotMatch(
                source,
                /from '(discord\.js|express|mongoose)'|DB\/Schemas|Date\.now|Math\.random/,
                file,
            );
        }
    });
});

describe('strikes', () => {
    const strikeWorld = (answers) => {
        const { port, calls } = fakes({ findByDiscordId: member(), ...answers });
        const audit = fakeAudit();
        return { calls, entries: audit.entries, service: createStrikeService({ members: port, audit }) };
    };

    for (const [action, call, entry, count] of [
        ['add', 'addStrike', 'strike.added', 2],
        ['remove', 'removeStrike', 'strike.removed', 0],
    ]) {
        test(`${action} changes an onboarded member and records it`, async () => {
            const { calls, entries, service } = strikeWorld({ [call]: count });
            assert.deepEqual(await service[action]('1', 'late'), { strikes: count, changed: true });
            assert.deepEqual(calls, [
                ['findByDiscordId', '1'],
                [call, '1'],
            ]);
            assert.deepEqual(entries, [
                {
                    action: entry,
                    target: { discordId: '1' },
                    reason: action === 'add' ? 'late' : undefined,
                    change: { strikes: { from: 1, to: count } },
                },
            ]);
        });

        test(`${action} refuses a member with no record, and records nothing when the count holds`, async () => {
            const vanished = strikeWorld({ [call]: null });
            await refuses(vanished.service[action]('1'), 'MEMBER_NOT_FOUND');
            const missing = strikeWorld({ findByDiscordId: null, [call]: 1 });
            await refuses(missing.service[action]('1'), 'MEMBER_NOT_FOUND');
            assert.deepEqual(missing.calls, [['findByDiscordId', '1']]);
            const held = strikeWorld({ [call]: 1 });
            assert.deepEqual(await held.service[action]('1'), { strikes: 1, changed: false });
            assert.deepEqual([vanished.entries, missing.entries, held.entries], [[], [], []]);
        });

        test(`${action} on an existing member records the change, or answers null for no member`, async () => {
            const existing = strikeWorld({ [call]: count });
            assert.equal(await existing.service[`${action}Existing`]('1'), count);
            assert.deepEqual(existing.entries, [
                {
                    action: entry,
                    target: { discordId: '1' },
                    reason: undefined,
                    change: { strikes: { from: 1, to: count } },
                },
            ]);
            const missing = strikeWorld({ findByDiscordId: null, [call]: count });
            assert.equal(await missing.service[`${action}Existing`]('1'), null);
            assert.deepEqual(missing.calls, [['findByDiscordId', '1']]);
        });
    }

    test('pages the members with strikes, 20 at a time, keeping the page in range', async () => {
        const listed = [member()];
        const world = strikeWorld({ countWithStrikes: 45, pageWithStrikes: listed });
        assert.deepEqual(await world.service.listPage(1), { members: listed, page: 1, totalPages: 3, total: 45 });
        assert.deepEqual((await world.service.listPage(9)).page, 2);
        assert.deepEqual((await world.service.listPage(-1)).page, 0);
        assert.deepEqual(
            world.calls.filter(([name]) => name === 'pageWithStrikes'),
            [
                ['pageWithStrikes', 20, 20],
                ['pageWithStrikes', 40, 20],
                ['pageWithStrikes', 0, 20],
            ],
        );
        assert.equal(STRIKES_PAGE_SIZE, 20);
    });

    test('reads no page when nobody has a strike', async () => {
        const world = strikeWorld({ countWithStrikes: 0 });
        assert.deepEqual(await world.service.listPage(0), { members: [], page: 0, totalPages: 0, total: 0 });
        assert.deepEqual(world.calls, [['countWithStrikes']]);
    });
});

describe('members', () => {
    const service = (answers) => {
        const { port, calls } = fakes({ waitingFor: [], ...answers });
        const audit = fakeAudit();
        return {
            calls,
            entries: audit.entries,
            ...createMemberService({ members: port, tasks: port, requests: port, defaultFarewell: 'Farewell', audit }),
        };
    };

    test('knows who is onboarded', async () => {
        assert.equal(await service({ isActive: true }).isOnboarded('1'), true);
        assert.equal(await service({ isActive: false }).isOnboarded('1'), false);
    });

    test('onboards a new, an existing and a returning member, recording only real changes', async () => {
        const fresh = service({ findOrCreate: { member: member(), created: true } });
        assert.deepEqual(await fresh.onboard('1', 'one'), { status: 'created', strikes: 1 });
        assert.deepEqual(fresh.entries, [{ action: 'member.onboarded', target: { discordId: '1' } }]);
        const existing = service({ findOrCreate: { member: member(), created: false } });
        assert.deepEqual(await existing.onboard('1', 'one'), { status: 'existing', strikes: 1 });
        assert.deepEqual(existing.entries, []);
        const gone = { member: member({ isDeboarded: true }), created: false };
        const returning = service({ findOrCreate: gone, reactivate: member({ strikes: 2 }) });
        assert.deepEqual(await returning.onboard('1', 'renamed'), { status: 'restored', strikes: 2 });
        assert.deepEqual(returning.calls.at(-1), ['reactivate', '1', 'renamed']);
        assert.deepEqual(returning.entries, [{ action: 'member.reactivated', target: { discordId: '1' } }]);
        assert.deepEqual(await service({ findOrCreate: gone, reactivate: null }).onboard('1', 'one'), {
            status: 'restored',
            strikes: 1,
        });
    });

    test('deboards with the given or default message, recording the given one', async () => {
        const deboard = (_id, message) => member({ isDeboarded: true, deboardedMessage: message });
        const excuseOpen = [];
        const run = (message) =>
            service({ findByDiscordId: member(), deboard, excuseOpen, closeForTasks: [] }).deboard('1', message);
        const recorded = service({ findByDiscordId: member(), deboard, excuseOpen, closeForTasks: [] });
        await recorded.deboard('1', 'Bye');
        assert.deepEqual(recorded.entries, [{ action: 'member.deboarded', target: { discordId: '1' }, reason: 'Bye' }]);
        assert.deepEqual(await run('Bye'), { statusMessage: 'Bye', excused: [], closed: [] });
        assert.deepEqual(await run(null), { statusMessage: 'Farewell', excused: [], closed: [] });
        assert.deepEqual(await run(''), { statusMessage: 'Farewell', excused: [], closed: [] });
    });

    test('deboarding excuses the open tasks and records each one', async () => {
        const open = [task('a'), task('b', { taskName: 'Intro' })];
        const closed = [{ id: 'r1' }];
        const run = service({
            findByDiscordId: member(),
            deboard: member(),
            excuseOpen: open,
            closeForTasks: closed,
        });
        assert.deepEqual(await run.deboard('1', null), { statusMessage: 'Bye', excused: open, closed });
        assert.deepEqual(run.calls.slice(-2), [
            ['excuseOpen', '1'],
            ['closeForTasks', ['a', 'b']],
        ]);
        assert.deepEqual(run.entries.slice(1), [
            {
                action: 'task.excused',
                target: { discordId: '1', taskId: 'a', taskTitle: 'skit' },
                reason: 'Member deboarded',
            },
            {
                action: 'task.excused',
                target: { discordId: '1', taskId: 'b', taskTitle: 'Intro' },
                reason: 'Member deboarded',
            },
        ]);
    });

    test('refuses to deboard a missing, deboarded or just deboarded member', async () => {
        await refuses(service({ findByDiscordId: null }).deboard('1', null), 'MEMBER_NOT_FOUND');
        const already = service({ findByDiscordId: member({ isDeboarded: true }), deboard: member() });
        await refuses(already.deboard('1', null), 'MEMBER_ALREADY_DEBOARDED');
        assert.deepEqual(already.calls, [['findByDiscordId', '1']]);
        await refuses(
            service({ findByDiscordId: member(), deboard: null }).deboard('1', null),
            'MEMBER_ALREADY_DEBOARDED',
        );
    });

    const NO_TASKS = { total: 0, pending: 0, completed: 0, late: 0, excused: 0 };
    const counted = (counts, open = [], recentCompleted = [], extra = {}) =>
        member({ counts: { ...NO_TASKS, ...counts }, open, recentCompleted, ...extra });

    test('summarises a profile as counts, the pending tasks and the newest finished ones', async () => {
        const pending = task('a');
        const late = task('b', { status: 'LATE' });
        const done = task('c', { status: 'COMPLETED' });
        const counts = { total: 9, pending: 1, completed: 5, late: 1, excused: 2 };
        const asked = [
            { taskId: 'a', requestedAt: new Date(3) },
            { taskId: 'a', requestedAt: new Date(2) },
            { taskId: 'a', requestedAt: new Date(4) },
        ];
        const run = service({ findProfile: counted(counts, [pending, late], [done]), waitingFor: asked });
        const summary = await run.profile('1');
        assert.deepEqual(run.calls.at(-1), ['waitingFor', ['a']]);
        assert.deepEqual(summary, {
            member: member(),
            counts: { ...NO_TASKS, ...counts },
            pending: [pending],
            recentCompleted: [done],
            waiting: new Map([['a', new Date(2)]]),
        });
        await refuses(service({ findProfile: null }).profile('1'), 'MEMBER_NOT_FOUND');
    });

    test('lists active tasks, or says why there are none', async () => {
        const open = [task('a'), task('b', { status: 'LATE' })];
        const found = service({ findProfile: counted({ total: 3 }, open, [task('c')]) });
        assert.deepEqual(await found.activeTasks('1'), { member: member(), tasks: open, waiting: new Map() });
        assert.deepEqual(found.calls.at(-1), ['waitingFor', ['a', 'b']]);
        await refuses(service({ findProfile: null }).activeTasks('1'), 'MEMBER_NOT_FOUND');
        const gone = counted({ total: 1 }, [task('a')], [], { isDeboarded: true });
        await refuses(service({ findProfile: gone }).activeTasks('1'), 'MEMBER_DEBOARDED');
        await refuses(service({ findProfile: counted({}) }).activeTasks('1'), 'NO_TASKS');
        await refuses(service({ findProfile: counted({ total: 1 }) }).activeTasks('1'), 'NO_ACTIVE_TASKS');
    });

    test('reports availability and splits free members by hiatus', async () => {
        const answer = { isFree: true };
        assert.equal(await service({ findAvailability: answer }).availability('1'), answer);
        await refuses(service({ findAvailability: null }).availability('1'), 'MEMBER_NOT_FOUND');
        await refuses(service({ findAvailability: { isDeboarded: true } }).availability('1'), 'MEMBER_DEBOARDED');
        const [a, b] = [{ isOnHiatus: false }, { isOnHiatus: true }];
        assert.deepEqual(await service({ listFree: [a, b] }).freeMembers(), { active: [a], onHiatus: [b] });
    });
});

describe('assignments', () => {
    const service = (taskAnswers, memberAnswers = {}) => {
        const tasks = fakes(taskAnswers);
        const members = fakes(memberAnswers);
        const requests = fakes({ closeForTasks: [{ id: 'r1' }] });
        const audit = fakeAudit();
        return {
            tasks: tasks.calls,
            requests: requests.calls,
            members: members.calls,
            entries: audit.entries,
            ...createAssignmentService({
                tasks: tasks.port,
                members: members.port,
                requests: requests.port,
                rules: () => RULES,
                audit,
            }),
        };
    };
    const request = { discordId: '1', taskType: 'skit', roleName: 'VA', roleIds: ['va'] };

    test('assigns a planned task to an onboarded member', async () => {
        const created = task('new');
        const run = service({ create: created }, { findByDiscordId: member() });
        assert.equal(await run.assign({ ...request, taskName: 'N', description: 'D' }), created);
        assert.deepEqual(run.members, [['findByDiscordId', '1']]);
        assert.deepEqual(run.tasks, [
            [
                'create',
                {
                    memberId: 'm1',
                    discordUserId: '1',
                    taskType: 'skit',
                    taskName: 'N',
                    description: 'D',
                    roleCategoryId: 'va',
                    roleName: 'VA',
                    durationMs: 2 * WEEK,
                    customExtension: null,
                },
            ],
        ]);
        await run.assign(request);
        assert.deepEqual([run.tasks[1][1].taskName, run.tasks[1][1].description], ['', '']);
        assert.deepEqual(run.entries[0], {
            action: 'task.assigned',
            target: { discordId: '1', taskId: 'new', taskTitle: 'skit' },
            change: { deadline: { to: created.deadline } },
        });
    });

    test('touches nothing when the plan is refused', async () => {
        const run = service({ create: task('x') }, { findByDiscordId: member() });
        await refuses(run.assign({ ...request, roleIds: [] }), 'ROLE_MISSING', { roleName: 'VA' });
        assert.deepEqual([run.tasks, run.entries], [[], []]);
    });

    test('refuses someone never onboarded, or deboarded, and stores nothing', async () => {
        for (const [found, code] of [
            [null, 'MEMBER_NOT_FOUND'],
            [member({ isDeboarded: true }), 'MEMBER_DEBOARDED'],
        ]) {
            const run = service({ create: task('x') }, { findByDiscordId: found });
            await refuses(run.assign(request), code);
            assert.deepEqual([run.members, run.tasks, run.entries], [[['findByDiscordId', '1']], [], []]);
        }
    });

    test('removes a task, closes its requests and reports its title', async () => {
        const run = service({ findByIdentifier: task('a', { taskName: 'Intro' }), remove: 'removed' });
        assert.deepEqual(await run.remove('1', 'Intro'), { title: 'Intro', closed: [{ id: 'r1' }] });
        assert.deepEqual(run.requests, [['closeForTasks', ['a']]]);
        assert.deepEqual(run.entries, [
            { action: 'task.removed', target: { discordId: '1', taskId: 'a', taskTitle: 'Intro' } },
        ]);
        assert.deepEqual(run.tasks, [
            ['findByIdentifier', '1', 'Intro'],
            ['remove', 'a'],
        ]);
    });

    test('refuses to remove a missing or completed task, before or during the attempt', async () => {
        const details = { title: 'skit' };
        await refuses(service({ findByIdentifier: null }).remove('1', 'x'), 'TASK_NOT_FOUND');
        const done = service({ findByIdentifier: task('a', { status: 'COMPLETED' }), remove: 'removed' });
        await refuses(done.remove('1', 'x'), 'TASK_IS_PERMANENT', details);
        assert.deepEqual([done.tasks.length, done.requests], [1, []]);
        const during = (outcome) => service({ findByIdentifier: task('a'), remove: outcome }).remove('1', 'x');
        await refuses(during('completed'), 'TASK_IS_PERMANENT', details);
        await refuses(during('missing'), 'TASK_NOT_FOUND');
    });

    test('pages history five at a time and keeps the page in range', async () => {
        const run = service({ countHistory: 11, pageHistory: [task('a')] });
        const shown = async (page) => {
            const result = await run.historyPage({ status: 'late' }, page);
            return [result.page, result.totalPages, result.total, result.tasks.length];
        };
        assert.deepEqual(await shown(0), [0, 3, 11, 1]);
        assert.deepEqual(await shown(2), [2, 3, 11, 1]);
        assert.deepEqual(await shown(9), [2, 3, 11, 1]);
        assert.deepEqual(await shown(-1), [0, 3, 11, 1]);
        assert.deepEqual(run.tasks.slice(0, 4), [
            ['countHistory', { status: 'late' }],
            ['pageHistory', { status: 'late' }, 0, 5],
            ['countHistory', { status: 'late' }],
            ['pageHistory', { status: 'late' }, 10, 5],
        ]);
        const empty = service({ countHistory: 0 });
        assert.deepEqual(await empty.historyPage({}, 0), {
            tasks: [],
            page: 0,
            totalPages: 0,
            total: 0,
        });
    });
});

describe('audit', () => {
    test('records a single entry on its own', async () => {
        const audit = fakeAudit();
        const entry = { action: 'member.demoted', target: { discordId: '1' } };
        assert.equal(await createAuditService({ audit }).record(entry), undefined);
        assert.deepEqual(audit.entries, [entry]);
    });
});
