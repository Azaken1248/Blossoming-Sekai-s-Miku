import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { REMINDER_THRESHOLDS } from '../Config/roleTable.ts';
import Assignment from '../DB/Schemas/assignment.ts';
import User from '../DB/Schemas/user.ts';
import { createTaskRepository } from '../Utils/DBUtils/taskRepository.ts';
import { createTransactionRunner } from '../Utils/DBUtils/transaction.ts';
import { migrateScratch } from './scale/migrate.js';

const DAY = 24 * 60 * 60 * 1000;
const SEED_BATCH = 10_000;

const { values } = parseArgs({
    options: {
        tasks: { type: 'string', default: '1000000' },
        members: { type: 'string', default: '100000' },
        'horizon-days': { type: 'string', default: '365' },
        'overdue-share': { type: 'string', default: '0.01' },
    },
});

const total = Number(values.tasks);
const memberCount = Number(values.members);
const horizon = Number(values['horizon-days']) * DAY;
const overdueShare = Number(values['overdue-share']);

const server = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
await mongoose.connect(server.getUri('sekai_scale'));

try {
    await migrateScratch(mongoose.connection.db);
    const now = new Date();
    const seedStarted = performance.now();
    const memberIds = Array.from({ length: memberCount }, () => new mongoose.Types.ObjectId());
    for (let offset = 0; offset < memberCount; offset += SEED_BATCH) {
        await User.collection.insertMany(
            memberIds.slice(offset, offset + SEED_BATCH).map((_id, index) => ({
                _id,
                discordId: String(100000000000000000n + BigInt(offset + index)),
                strikes: 0,
                isOnHiatus: false,
                isDeboarded: false,
                profileVisibility: 'private',
            })),
            { ordered: false },
        );
    }
    for (let offset = 0; offset < total; offset += SEED_BATCH) {
        const size = Math.min(SEED_BATCH, total - offset);
        await Assignment.collection.insertMany(
            Array.from({ length: size }, (_, index) => {
                const owner = (offset + index) % memberCount;
                const overdue = Math.random() < overdueShare;
                const deadline = new Date(now.getTime() + (overdue ? -Math.random() * DAY : Math.random() * horizon));
                return {
                    userId: memberIds[owner],
                    discordUserId: String(100000000000000000n + BigInt(owner)),
                    roleCategoryId: '1',
                    roleName: 'VA',
                    taskType: 'skit',
                    status: 'PENDING',
                    assignedAt: new Date(deadline.getTime() - 14 * DAY),
                    deadline,
                    pausedAt: null,
                    durationMs: 14 * DAY,
                    extensionCount: 0,
                    firstReminderSent: false,
                    finalReminderSent: overdue,
                };
            }),
            { ordered: false },
        );
    }
    const seeded = Math.round(performance.now() - seedStarted);
    const tasks = createTaskRepository({
        tasks: Assignment,
        members: User,
        transaction: createTransactionRunner(mongoose.connection),
        clock: { now: () => now },
    });
    const timed = async (pages) => {
        const started = performance.now();
        let count = 0;
        for await (const page of pages) count += page.length;
        return { count, ms: Math.round(performance.now() - started) };
    };
    const reminders = await timed(tasks.dueReminders(REMINDER_THRESHOLDS));
    const overdue = await timed(tasks.overdue());
    const notices = await timed(tasks.lateNotices());
    console.log(
        JSON.stringify(
            {
                pendingTasks: await Assignment.countDocuments({ status: 'PENDING' }),
                members: memberCount,
                seededMs: seeded,
                dueReminders: reminders,
                overdue,
                lateNotices: notices,
                findDueWorkMs: reminders.ms + overdue.ms + notices.ms,
            },
            null,
            2,
        ),
    );
} finally {
    await mongoose.disconnect();
    await server.stop();
}
