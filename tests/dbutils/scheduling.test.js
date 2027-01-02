import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { REMINDER_THRESHOLDS } from '../../Config/roleTable.ts';
import {
    DAY,
    HOUR,
    NOW,
    at,
    assertPlain,
    member,
    stored,
    task,
    tasks,
    members,
    useRepositories,
    User,
    Assignment,
} from './repositorySupport.js';
import { limits } from '../support/limits.js';

useRepositories();

let Lease;
let AuditEvent;
let leases;
let createLeaseService;
let createReminderService;
let audit;

before(async () => {
    Lease = (await import('../../DB/Schemas/lease.ts')).default;
    AuditEvent = (await import('../../DB/Schemas/auditEvent.ts')).default;
    leases = (await import('../../Utils/DBUtils/leases.ts')).createLeaseRepository({ leases: Lease });
    ({ createLeaseService } = await import('../../Services/leaseService.ts'));
    ({ createReminderService } = await import('../../Services/reminderService.ts'));
    const { createAuditTrail } = await import('../../Utils/DBUtils/auditTrail.ts');
    const { createTransactionRunner } = await import('../../Utils/DBUtils/transaction.ts');
    audit = createAuditTrail({
        events: AuditEvent,
        transaction: createTransactionRunner(mongoose.connection),
        clock: { now: () => NOW },
        context: () => ({ runId: 'run-1' }),
    });
});

const collect = async (pages) => {
    const all = [];
    for await (const page of pages) all.push(page);
    return all;
};

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const gate = () => {
    let open;
    const opened = new Promise((resolve) => {
        open = resolve;
    });
    return { open, opened };
};

describe('scheduler lease', () => {
    test('one owner at a time; the holder renews it; only the holder releases it', async () => {
        assert.equal(await leases.claim('scheduler', 'a', 60_000), true);
        assert.equal(await leases.claim('scheduler', 'b', 60_000), false);
        assert.equal(await leases.claim('scheduler', 'a', 60_000), true);
        await leases.release('scheduler', 'b');
        assert.equal(await leases.claim('scheduler', 'b', 60_000), false);
        await leases.release('scheduler', 'a');
        assert.equal(await leases.claim('scheduler', 'b', 60_000), true);
        assert.equal(await leases.claim('other', 'a', 60_000), true);
    });

    test('an expired lease goes to whoever claims next', async () => {
        assert.equal(await leases.claim('scheduler', 'a', 1), true);
        await pause(20);
        assert.equal(await leases.claim('scheduler', 'b', 60_000), true);
        assert.equal(await leases.claim('scheduler', 'a', 60_000), false);
        const held = await Lease.findById('scheduler').lean();
        assert.equal(held.owner, 'b');
        assert.ok(held.expiresAt.getTime() > Date.now() + 50_000);
    });

    test('lets other database errors through', async (t) => {
        t.mock.method(Lease.collection, 'findOneAndUpdate', () => Promise.reject(new Error('not primary')));
        await assert.rejects(leases.claim('scheduler', 'a', 60_000), /not primary/);
    });

    test('two copies racing: one runs, the other stands by, and the lease is free again after', async () => {
        const services = ['a', 'b', 'c'].map((owner) => createLeaseService({ leases, owner, ttlMs: 60_000 }));
        const held = gate();
        let runs = 0;
        const work = async (keepGoing) => {
            runs += 1;
            assert.equal(await keepGoing(), true);
            await held.opened;
            return 'done';
        };
        const racing = services.map((service) => service.hold('scheduler', work));
        await pause(50);
        held.open();
        const results = await Promise.all(racing);
        assert.deepEqual(results.filter((result) => result === 'done').length, 1);
        assert.deepEqual(results.filter((result) => result === null).length, 2);
        assert.equal(runs, 1);
        assert.equal(await Lease.countDocuments(), 0);
        assert.equal(await services[1].hold('scheduler', async () => 'later'), 'later');
    });

    test('releases the lease when the work fails', async () => {
        const service = createLeaseService({ leases, owner: 'a', ttlMs: 60_000 });
        await assert.rejects(
            service.hold('scheduler', () => Promise.reject(new Error('boom'))),
            /boom/,
        );
        assert.equal(await Lease.countDocuments(), 0);
    });
});

describe('racing scheduler runs', () => {
    test('strike each overdue task once and leave one notice each', async () => {
        const reminders = () =>
            createReminderService({
                tasks,
                requests: { waitingFor: async () => [] },
                members,
                thresholds: () => REMINDER_THRESHOLDS,
                limits,
                audit,
                clock: { now: () => NOW },
            });
        const users = [];
        for (let index = 0; index < 8; index += 1) users.push(await member(String(20 + index), { strikes: 0 }));
        for (const user of users) await task(user, { deadline: at(-HOUR), finalReminderSent: true });
        const struck = [];
        const handlers = { struck: (late, strikes) => struck.push([late.id, strikes]), skip: () => {} };
        await Promise.all([reminders().strikeOverdue(handlers), reminders().strikeOverdue(handlers)]);
        assert.equal(struck.length, 8);
        assert.deepEqual(
            (await User.find({ discordId: { $in: users.map(({ discordId }) => discordId) } }).lean()).map(
                ({ strikes }) => strikes,
            ),
            Array(8).fill(1),
        );
        assert.equal(await Assignment.countDocuments({ status: 'LATE', lateNotice: true, lateStrikes: 1 }), 8);
        assert.equal(await AuditEvent.countDocuments({ action: 'strike.added' }), 8);
    });
});

describe('scheduler reads', () => {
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
            .find({ op: 'query', ns: /assignments$/ })
            .toArray();
    };

    const drain = async (pages) => {
        let count = 0;
        for await (const page of pages) count += page.length;
        return count;
    };

    test('examine only the due window, not every pending or late task', async () => {
        const user = await member();
        const bulk = (fields) =>
            Array.from({ length: 2000 }, () => ({
                userId: user._id,
                discordUserId: '11',
                roleCategoryId: '1',
                roleName: 'VA',
                taskType: 'skit',
                assignedAt: at(-DAY),
                durationMs: 31 * DAY,
                extensionCount: 0,
                firstReminderSent: false,
                finalReminderSent: false,
                ...fields,
            }));
        await Assignment.insertMany(bulk({ status: 'PENDING', deadline: at(30 * DAY) }), { lean: true });
        await Assignment.insertMany(bulk({ status: 'LATE', deadline: at(-30 * DAY) }), { lean: true });
        await task(user, { assignedAt: at(-5 * DAY), deadline: at(HOUR) });
        await task(user, { deadline: at(-HOUR), finalReminderSent: true });
        await task(user, { deadline: at(-HOUR), status: 'LATE', lateNotice: true, lateStrikes: 1 });
        const reads = await profiled(async () => {
            assert.equal(await drain(tasks.dueReminders(REMINDER_THRESHOLDS, 1)), 1);
            assert.equal(await drain(tasks.overdue(1)), 1);
            assert.equal(await drain(tasks.lateNotices(1)), 1);
        });
        assert.ok(reads.length >= 6, `only ${String(reads.length)} reads were profiled`);
        for (const { planSummary, docsExamined, keysExamined } of reads) {
            assert.doesNotMatch(planSummary, /COLLSCAN/);
            assert.ok(docsExamined <= 3, `${planSummary} examined ${String(docsExamined)} documents`);
            assert.ok(keysExamined <= 5, `${planSummary} examined ${String(keysExamined)} keys`);
        }
    });
});

describe('due reminder pages', () => {
    test('pages due reminders and leaves out pages with nothing due', async () => {
        const user = await member();
        const due = (fields) => task(user, { assignedAt: at(-5 * DAY), deadline: at(HOUR), ...fields });
        const missed = await due({ deadline: at(-DAY) });
        const first = await due({});
        const second = await due({});
        await due({ finalReminderSent: true, firstReminderSent: true });
        await task(user, { assignedAt: at(-DAY), deadline: at(3 * DAY) });
        await task(user, { assignedAt: at(-DAY), deadline: at(4 * DAY) });
        const third = await due({ deadline: at(2 * HOUR) });
        const pages = await collect(tasks.dueReminders(REMINDER_THRESHOLDS, 2));
        assert.deepEqual(
            pages.map((page) => page.map(({ task: dueTask, reminderType }) => [dueTask.id, reminderType])),
            [
                [
                    [missed, 'final'],
                    [first, 'final'],
                ],
                [
                    [second, 'final'],
                    [third, 'final'],
                ],
            ],
        );
    });
});

describe('reminding a member', () => {
    test('reads only their pending tasks that still need a final reminder, soonest first', async () => {
        const mine = await member('11');
        const other = await member('12');
        const later = await task(mine, { deadline: at(DAY) });
        const sooner = await task(mine, { deadline: at(-HOUR) });
        const theirs = await task(other, { deadline: at(0) });
        await task(mine, { deadline: at(DAY + 1) });
        await task(mine, { deadline: null, pausedAt: NOW });
        await task(mine, { deadline: at(HOUR), finalReminderSent: true });
        await task(mine, { deadline: at(HOUR), status: 'LATE' });
        const ids = async (...discordIds) => (await tasks.remindable(discordIds, at(DAY))).map(({ id }) => id);
        assert.deepEqual(await ids('11'), [sooner, later]);
        assert.deepEqual(await ids('11', '12'), [sooner, theirs, later]);
        assertPlain((await tasks.remindable(['11'], at(DAY)))[0]);
    });

    test('marks a reminder as sent only for the deadline it was about', async () => {
        const id = await task(await member(), { deadline: at(DAY) });
        await tasks.markReminderSent(id, 'final', at(HOUR));
        assert.equal((await stored(id)).finalReminderSent, false);
        await tasks.markReminderSent(id, 'first', at(DAY));
        assert.deepEqual([(await stored(id)).firstReminderSent, (await stored(id)).finalReminderSent], [true, false]);
        await tasks.markReminderSent(id, 'final', at(DAY));
        assert.equal((await stored(id)).finalReminderSent, true);
        const skipped = await task(await member('12'), { deadline: at(DAY) });
        await tasks.markReminderSent(skipped, 'final', at(DAY));
        assert.deepEqual(
            [(await stored(skipped)).firstReminderSent, (await stored(skipped)).finalReminderSent],
            [true, true],
        );
    });

    test('moves a deadline only while it is still the one that was read', async () => {
        const id = await task(await member(), { deadline: at(-HOUR) });
        assert.equal(await tasks.postpone(id, { from: at(0), to: at(DAY) }), false);
        assert.deepEqual((await stored(id)).deadline, at(-HOUR));
        assert.equal(await tasks.postpone(id, { from: at(-HOUR), to: at(DAY) }), true);
        const moved = await stored(id);
        assert.deepEqual([moved.deadline, moved.firstReminderSent, moved.finalReminderSent], [at(DAY), true, true]);
        await Assignment.updateOne({ _id: id }, { status: 'LATE' });
        assert.equal(await tasks.postpone(id, { from: at(DAY), to: at(2 * DAY) }), false);
    });
});

describe('late notices', () => {
    test('pages pending notices in id order until each is cleared', async () => {
        const user = await member('11', { strikes: 0 });
        const ids = [];
        for (let index = 0; index < 3; index += 1) ids.push(await task(user, { deadline: at(-HOUR) }));
        await task(user, { deadline: at(-HOUR), status: 'LATE' });
        for (const id of ids) await tasks.markLateAndStrike(id);
        const pages = await collect(tasks.lateNotices(2));
        assert.deepEqual(
            pages.map((page) => page.map(({ task: noticed, strikes }) => [noticed.id, strikes])),
            [
                [
                    [ids[0], 1],
                    [ids[1], 2],
                ],
                [[ids[2], 3]],
            ],
        );
        assertPlain(pages[0][0].task);
        await tasks.markLateNoticePosted(ids[1]);
        const [, second] = (await collect(tasks.lateNotices())).flat();
        assert.deepEqual([second.added, second.posted, pages[0][1].posted], [true, true, false]);
        await tasks.clearLateNotice(ids[1]);
        const cleared = await stored(ids[1]);
        assert.deepEqual([cleared.status, cleared.lateNotice, cleared.lateStrikes], ['LATE', undefined, undefined]);
        assert.deepEqual([cleared.lateStrikeAdded, cleared.lateNoticePosted], [undefined, undefined]);
        assert.deepEqual(
            (await collect(tasks.lateNotices())).flat().map(({ task: noticed }) => noticed.id),
            [ids[0], ids[2]],
        );
    });

    test('announces a task again when it is missed a second time', async () => {
        const id = await task(await member('11', { strikes: 0 }), { deadline: at(-HOUR) });
        await tasks.markLateAndStrike(id);
        await tasks.markLateNoticePosted(id);
        await Assignment.updateOne({ _id: id }, { status: 'PENDING' });
        await tasks.markLateAndStrike(id);
        const [notice] = (await collect(tasks.lateNotices())).flat();
        assert.deepEqual([notice.posted, notice.strikes], [false, 2]);
    });

    test('reads a notice without a stored count as no strikes', async () => {
        const id = await task(await member(), { deadline: at(-HOUR), status: 'LATE', lateNotice: true });
        assert.deepEqual(
            (await collect(tasks.lateNotices()))
                .flat()
                .map(({ task: noticed, strikes, added }) => [noticed.id, strikes, added]),
            [[id, 0, true]],
        );
    });
});
