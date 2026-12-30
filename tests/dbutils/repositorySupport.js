import { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startDatabase } from '../support/database.js';
import { limits } from '../support/limits.js';

export const NOW = new Date('2026-06-15T12:00:00.000Z');
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
export const MISSING = '0123456789abcdef01234567';
export const ROUNDS = 12;
export const at = (offset) => new Date(NOW.getTime() + offset);

export let database;
export let User;
export let Assignment;
export let tasks;
export let members;
export let aborted;
export let lowered;

export const useRepositories = () => {
    before(async () => {
        database = await startDatabase('sekai_repositories');
        User = (await import('../../DB/Schemas/user.ts')).default;
        Assignment = (await import('../../DB/Schemas/assignment.ts')).default;
        const { createTaskRepository } = await import('../../Utils/DBUtils/taskRepository.ts');
        const { createMemberRepository } = await import('../../Utils/DBUtils/memberRepository.ts');
        const { createTransactionRunner } = await import('../../Utils/DBUtils/transaction.ts');
        const dependencies = {
            tasks: Assignment,
            members: User,
            transaction: createTransactionRunner(mongoose.connection),
            clock: { now: () => NOW },
            limits,
        };
        tasks = createTaskRepository(dependencies);
        members = createMemberRepository(dependencies);
        const lower = { ...dependencies, limits: () => ({ ...limits(), strikes: 2, extensionsPerTask: 1 }) };
        lowered = { tasks: createTaskRepository(lower), members: createMemberRepository(lower) };
        const abortAtEnd = (work) =>
            dependencies.transaction(async (session) => {
                await work(session);
                throw new Error('commit refused');
            });
        aborted = {
            tasks: createTaskRepository({ ...dependencies, transaction: abortAtEnd }),
            members: createMemberRepository({ ...dependencies, transaction: abortAtEnd }),
        };
    });

    beforeEach(() => database.reset());
    after(() => database.stop());
};

export const member = (discordId = '11', extra = {}) =>
    User.create({ discordId, username: `member.${discordId}`, joinedAt: at(-30 * DAY), ...extra });

const lengthOf = ({ assignedAt, deadline }) =>
    deadline instanceof Date && deadline > assignedAt ? deadline.getTime() - assignedAt.getTime() : 8 * DAY;

export const task = async (user, overrides = {}) => {
    const fields = {
        userId: user._id,
        discordUserId: user.discordId,
        roleCategoryId: '1',
        roleName: 'VA',
        taskType: 'skit',
        assignedAt: at(-3 * DAY),
        deadline: at(5 * DAY),
        ...overrides,
    };
    const unrecorded = fields.status === 'COMPLETED' && !fields.completedAt;
    const created = await Assignment.create({
        durationMs: lengthOf(fields),
        ...(unrecorded ? { createdAt: fields.assignedAt } : {}),
        ...fields,
    });
    return created._id.toString();
};

export const withoutLength = (id) =>
    Assignment.collection.updateOne(
        { _id: new mongoose.Types.ObjectId(id) },
        { $unset: { durationMs: '' } },
        { bypassDocumentValidation: true },
    );

export const stored = (id) => Assignment.findById(id).lean();
export const storedMember = (discordId = '11') => User.findOne({ discordId }).lean();
export const dump = async () =>
    JSON.stringify([await User.find().sort('_id').lean(), await Assignment.find().sort('_id').lean()]);

export const failing = (t, model, method) =>
    t.mock.method(model, method, () => {
        throw new Error('write failed');
    });

export const assertPlain = (value) => {
    assert.equal(Object.getPrototypeOf(value), Object.prototype);
    assert.equal(typeof value.id, 'string');
    assert.equal('_id' in value, false);
};

export const newTask = (user, extra = {}) => ({
    memberId: user._id.toString(),
    discordUserId: user.discordId,
    roleCategoryId: '1',
    roleName: 'VA',
    taskType: 'skit',
    durationMs: DAY,
    ...extra,
});
