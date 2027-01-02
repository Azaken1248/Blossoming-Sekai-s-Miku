import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createExtensionService } from '../../Services/extensionService.ts';
import { createHiatusService } from '../../Services/hiatusService.ts';
import { createRequestCardService } from '../../Services/requestCardService.ts';
import { createSubmissionService } from '../../Services/submissionService.ts';
import { DAY, WEEK } from '../../Utils/domain/durations.ts';
import { at, clock, RULES, fakes, task, member, profile, refuses } from './fakes.js';
import { fakeAudit } from '../support/audit.js';
import { limits } from '../support/limits.js';

const openTasks = (found) => (found?.assignments ?? []).filter(({ status }) => ['PENDING', 'LATE'].includes(status));

const withOpen = (tasks, found, asked) => ({
    setSubmissionChannel: tasks.port.setSubmissionChannel,
    findById: tasks.port.findById,
    resumeAfterReview: tasks.port.resumeAfterReview,
    listOpen: async (discordId) => {
        asked.push(discordId);
        return openTasks(found);
    },
});

const opened = (created = true, answers = {}) =>
    fakes({
        unansweredFor: null,
        waitingFor: [],
        ...answers,
        open: (request) => ({ request: { id: `r-${request.taskId}`, ...request }, created }),
    });

describe('submissions', () => {
    const service = (found, created = true) => {
        const tasks = fakes({ setSubmissionChannel: undefined });
        const asked = [];
        const requests = opened(created);
        return {
            calls: tasks.calls,
            asked,
            looked: requests.calls,
            get requested() {
                return requests.calls.filter(([name]) => name === 'open');
            },
            ...createSubmissionService({
                tasks: withOpen(tasks, found, asked),
                requests: requests.port,
                audit: fakeAudit(),
            }),
        };
    };
    const named = task('a', { taskName: 'Intro', taskType: 'story' });
    const late = task('b', { status: 'LATE' });
    const done = task('c', { status: 'COMPLETED', taskName: 'Done' });

    test('sends the only open task, remembers the channel and stores the request', async () => {
        const run = service(profile(late, done));
        const asked = {
            kind: 'submission',
            taskId: 'b',
            discordId: '1',
            requestedBy: '9',
            reason: null,
            channelId: '7',
        };
        assert.deepEqual(await run.request({ discordId: '1', requestedBy: '9', channelId: '7' }), {
            kind: 'request',
            task: late,
            request: { ...asked, id: 'r-b' },
            created: true,
        });
        assert.deepEqual(run.calls, [['setSubmissionChannel', 'b', '7']]);
        assert.deepEqual(run.asked, ['1']);
        assert.deepEqual(run.looked, [
            ['unansweredFor', 'submission', 'b'],
            ['open', asked],
        ]);
    });

    test('leaves the channel alone when there is none', async () => {
        const run = service(profile(late));
        await run.request({ discordId: '1', requestedBy: '1', channelId: null });
        await run.request({ discordId: '1', requestedBy: '1' });
        assert.deepEqual(run.calls, []);
        assert.deepEqual(
            run.requested.map(([, request]) => request.channelId),
            [null, null],
        );
    });

    test('offers a choice of open tasks without changing anything', async () => {
        const run = service(profile(named, late, done));
        assert.deepEqual(await run.request({ discordId: '1', channelId: '7' }), {
            kind: 'choose',
            tasks: [named, late],
        });
        assert.deepEqual(run.calls, []);
    });

    test('finds a task by id, or by name or type in any case', async () => {
        const pick = async (request) =>
            (await service(profile(named, late, done)).request({ discordId: '1', ...request })).task.id;
        assert.equal(await pick({ taskId: 'b', taskName: 'Intro' }), 'b');
        assert.equal(await pick({ taskName: 'INTRO' }), 'a');
        assert.equal(await pick({ taskName: 'SKIT' }), 'b');
        assert.equal(await pick({ taskName: 'Story' }), 'a');
    });

    test('refuses when nothing is open or nothing matches', async () => {
        for (const found of [null, profile(), profile(done)]) {
            await refuses(service(found).request({ discordId: '1' }), 'NO_PENDING_TASKS');
        }
        await refuses(service(profile(late)).request({ discordId: '1', taskId: 'c' }), 'TASK_GONE');
        await refuses(service(profile(late, done)).request({ discordId: '1', taskName: 'Done' }), 'TASK_NAME_UNKNOWN', {
            taskName: 'Done',
        });
    });
});

describe('extensions', () => {
    const service = (found, created = true, answers = {}) => {
        const tasks = fakes({ setSubmissionChannel: undefined });
        const asked = [];
        const requests = opened(created, answers);
        return {
            calls: tasks.calls,
            asked,
            looked: requests.calls,
            get requested() {
                return requests.calls.filter(([name]) => name === 'open');
            },
            ...createExtensionService({
                tasks: withOpen(tasks, found, asked),
                rules: () => RULES,
                limits,
                requests: requests.port,
                audit: fakeAudit(),
                clock,
            }),
        };
    };
    const ask = (found, extra = {}) =>
        service(found).request({ discordId: '1', requestedBy: '1', reason: 'busy', ...extra });

    test('answers with the task and its length, remembers the channel and stores the request', async () => {
        const run = service(profile(task('a')), false);
        const outcome = await run.request({ discordId: '1', requestedBy: '9', reason: 'busy', channelId: '7' });
        assert.deepEqual(
            [outcome.task, outcome.extensionMs, outcome.request.id, outcome.created],
            [task('a'), WEEK, 'r-a', false],
        );
        assert.deepEqual(run.calls, [['setSubmissionChannel', 'a', '7']]);
        assert.deepEqual(run.asked, ['1']);
        assert.deepEqual(run.requested, [
            [
                'open',
                { kind: 'extension', taskId: 'a', discordId: '1', requestedBy: '9', reason: 'busy', channelId: '7' },
            ],
        ]);
        const quiet = service(profile(task('a', { customExtension: DAY })));
        assert.equal((await quiet.request({ discordId: '1', requestedBy: '1', reason: 'busy' })).extensionMs, DAY);
        assert.deepEqual(quiet.calls, []);
        assert.equal(quiet.requested[0][1].channelId, null);
    });

    test('matches a name or a type in any case, like /submit', async () => {
        const found = profile(task('a', { taskName: 'Intro', taskType: 'story' }), task('b'));
        assert.equal((await ask(found, { taskName: 'INTRO' })).task.id, 'a');
        assert.equal((await ask(found, { taskName: 'skit' })).task.id, 'b');
        assert.equal((await ask(found, { taskName: 'SKIT' })).task.id, 'b');
        await refuses(ask(found, { taskName: 'song' }), 'TASK_NAME_UNKNOWN', { taskName: 'song' });
    });

    test('refuses when nothing is pending, before looking at the reason', async () => {
        for (const found of [null, profile(), profile(task('a', { status: 'LATE' }))]) {
            await refuses(ask(found, { reason: '' }), 'NO_PENDING_TASKS');
        }
    });

    test('refuses a blank reason, before choosing a task', async () => {
        await refuses(ask(profile(task('a'), task('b')), { reason: '  ' }), 'REASON_REQUIRED');
    });

    test('refuses an ambiguous or fully extended task', async () => {
        const pair = [task('a'), task('b')];
        await refuses(ask(profile(...pair)), 'TASK_AMBIGUOUS', { tasks: pair });
        await refuses(ask(profile(task('a', { extensionCount: 2 }))), 'ALREADY_EXTENDED');
        await refuses(ask(profile(task('a', { deadline: null, extensionCount: 2 }))), 'TASK_PAUSED');
    });

    test('refuses once the deadline has passed, unless an extension is already waiting', async () => {
        const late = (taskId = 'a') => task(taskId, { taskName: 'Intro', deadline: at(0) });
        const refused = service(profile(late()), true, { waitingFor: [{ kind: 'submission' }] });
        await refuses(
            refused.request({ discordId: '1', requestedBy: '1', reason: 'busy', channelId: '7' }),
            'DEADLINE_PASSED',
            { title: 'Intro' },
        );
        assert.deepEqual([refused.calls, refused.requested], [[], []]);
        assert.deepEqual(refused.looked, [
            ['unansweredFor', 'extension', 'a'],
            ['waitingFor', ['a']],
        ]);
        await refuses(ask(profile(late())), 'DEADLINE_PASSED', { title: 'Intro' });
        const waiting = service(profile(late()), false, { waitingFor: [{ kind: 'extension' }] });
        const outcome = await waiting.request({ discordId: '1', requestedBy: '1', reason: 'busy' });
        assert.equal(outcome.created, false);
        assert.equal((await ask(profile(task('a', { deadline: at(1) })))).created, true);
    });

    test('answers with the length of the task type when the role has one for it', async () => {
        const outcome = await ask(profile(task('a', { roleCategoryId: 'editor' })));
        assert.equal(outcome.extensionMs, DAY);
    });

    test('reports an unknown role and stores nothing', async () => {
        const run = service(profile(task('a', { roleCategoryId: 'gone' })));
        await assert.rejects(run.request({ discordId: '1', requestedBy: '1', reason: 'busy', channelId: '7' }), {
            name: 'ConfigError',
            code: 'CONFIG_MISSING_ROLE',
        });
        assert.deepEqual(run.calls, []);
    });
});

describe('request cards', () => {
    const service = () => {
        const requests = fakes({ rememberCard: undefined, withdraw: undefined, close: undefined });
        return { calls: requests.calls, ...createRequestCardService({ requests: requests.port, clock }) };
    };

    test('remembers the message of a card and closes a request', async () => {
        const run = service();
        await run.posted({ id: 'r1' }, 'm1');
        await run.close({ id: 'r1' });
        assert.deepEqual(run.calls, [
            ['rememberCard', 'r1', 'm1'],
            ['close', 'r1'],
        ]);
    });

    test('withdraws a request it created when the card could not be posted, and only then', async () => {
        const run = service();
        await run.notPosted({ request: { id: 'r1' }, created: true });
        await run.notPosted({ request: { id: 'old' }, created: false });
        assert.deepEqual(run.calls, [['withdraw', 'r1']]);
    });

    test('knows a card that may still be on its way', () => {
        assert.equal(service().isBeingPosted({ requestedAt: at(-1000) }), true);
        assert.equal(service().isBeingPosted({ requestedAt: at(-DAY) }), false);
    });
});

describe('hiatus', () => {
    const service = (answers) => {
        const { port, calls } = fakes(answers);
        const audit = fakeAudit();
        return {
            calls,
            entries: audit.entries,
            ...createHiatusService({ members: port, requests: port, audit }),
        };
    };

    const request = (extra = {}) => ({
        id: 'r1',
        discordId: '1',
        reason: 'exams',
        channelId: '7',
        requestedAt: at(0),
        status: 'pending',
        ...extra,
    });

    test('opens, finds and withdraws a request through the store', async () => {
        const run = service({ open: request(), find: request(), discard: undefined });
        assert.deepEqual(await run.request({ discordId: '1', reason: 'exams', channelId: '7' }), request());
        assert.deepEqual(await run.findRequest('r1'), request());
        await run.withdraw('r1');
        assert.deepEqual(run.calls, [
            ['open', { discordId: '1', reason: 'exams', channelId: '7' }],
            ['find', 'r1'],
            ['discard', 'r1'],
        ]);
        assert.deepEqual(run.entries, []);
    });

    test('approving a request starts the hiatus and records it with the reason given', async () => {
        const run = service({ decide: request({ status: 'approved' }), startHiatus: 2 });
        assert.deepEqual(await run.decide('r1', 'approve', '9'), {
            request: request({ status: 'approved' }),
            pausedCount: 2,
        });
        assert.deepEqual(run.calls, [
            ['decide', 'r1', 'approve', '9'],
            ['startHiatus', '1'],
        ]);
        assert.deepEqual(run.entries, [
            { action: 'hiatus.started', target: { discordId: '1' }, reason: 'exams', change: { pausedTasks: 2 } },
        ]);
    });

    test('denying a request records it and pauses nothing', async () => {
        const run = service({ decide: request({ status: 'denied' }), startHiatus: 5 });
        assert.deepEqual(await run.decide('r1', 'deny', '9'), {
            request: request({ status: 'denied' }),
            pausedCount: 0,
        });
        assert.deepEqual(run.calls, [['decide', 'r1', 'deny', '9']]);
        assert.deepEqual(run.entries, [{ action: 'hiatus.denied', target: { discordId: '1' }, reason: 'exams' }]);
    });

    test('refuses a request already decided, or one that is gone, recording nothing', async () => {
        const decided = service({ decide: null, find: request({ status: 'approved' }) });
        await refuses(decided.decide('r1', 'approve', '9'), 'HIATUS_REQUEST_DECIDED');
        assert.deepEqual(decided.entries, []);
        await refuses(service({ decide: null, find: null }).decide('r1', 'deny', '9'), 'HIATUS_REQUEST_NOT_FOUND');
    });

    test('starts, reports how many tasks were paused, and records it', async () => {
        const run = service({ startHiatus: 3 });
        assert.deepEqual(await run.start('1', 'exams'), { pausedCount: 3 });
        assert.deepEqual(run.calls, [['startHiatus', '1']]);
        assert.deepEqual(run.entries, [
            { action: 'hiatus.started', target: { discordId: '1' }, reason: 'exams', change: { pausedTasks: 3 } },
        ]);
    });

    test('records a denied hiatus request', async () => {
        const run = service({});
        await run.deny('1');
        assert.deepEqual(run.entries, [{ action: 'hiatus.denied', target: { discordId: '1' } }]);
    });

    test('ends the hiatus, reporting restored and skipped titles', async () => {
        const paused = [task('a', { taskName: 'Intro' }), task('b', { taskType: 'custom' })];
        const asked = [];
        const endHiatus = (...args) => {
            asked.push(args);
            return { restored: [paused[0]], skipped: [paused[1]] };
        };
        const run = service({ findByDiscordId: member({ isOnHiatus: true }), endHiatus });
        assert.deepEqual(await run.end('1'), { restored: ['Intro'], skipped: ['custom'] });
        assert.deepEqual(asked, [['1']]);
        assert.deepEqual(run.entries, [
            { action: 'hiatus.ended', target: { discordId: '1' }, change: { restoredTasks: 1, skippedTasks: 1 } },
        ]);
    });

    test('refuses a missing member, one not on hiatus, or one whose hiatus just ended', async () => {
        await refuses(service({ findByDiscordId: null }).end('1'), 'MEMBER_NOT_FOUND');
        const active = service({ findByDiscordId: member(), endHiatus: { restored: [], skipped: [] } });
        await refuses(active.end('1'), 'NOT_ON_HIATUS');
        assert.equal(active.calls.length, 1);
        await refuses(
            service({ findByDiscordId: member({ isOnHiatus: true }), endHiatus: null }).end('1'),
            'NOT_ON_HIATUS',
        );
    });
});
