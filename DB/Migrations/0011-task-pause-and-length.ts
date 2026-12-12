import type { AnyBulkWriteOperation, Collection, Db, ObjectId } from 'mongodb';
import { requireNone } from './checks.ts';
import type { Migration } from './types.ts';

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const BATCH = 1_000;
const PENDING = 'PENDING';
const FAR = new Date('2099-01-01');
const OLD_PAUSE = new Date('2099-12-31');

interface RoleLengths {
    readonly tasks: Readonly<Record<string, number>>;
    readonly extension?: number;
}

const ROLE_LENGTHS: Readonly<Record<string, RoleLengths>> = {
    VA: { tasks: { skit: 2 * WEEK, story: 3 * WEEK, joke_cover: 3 * WEEK }, extension: WEEK },
    SVA: { tasks: { short_cover: 3 * WEEK, full_cover: 4 * WEEK, joke_cover: 3 * WEEK }, extension: 2 * WEEK },
    translyricist: { tasks: { short_cover: 2 * WEEK, full_cover: 3 * WEEK }, extension: 2 * WEEK },
    lyricist: { tasks: { short_song: 4 * WEEK, long_song: 5 * WEEK }, extension: 2 * WEEK },
    composer: { tasks: { short_song: 5 * WEEK, long_song: 7 * WEEK }, extension: 3 * WEEK },
    editor: { tasks: { skit: 2 * WEEK, story: 3 * WEEK, color_mv: 3 * WEEK, '2d_mv': 5 * WEEK } },
    mixer: { tasks: { short_cover: 3 * WEEK, full_cover: 4 * WEEK }, extension: 2 * WEEK },
    artist: { tasks: { custom_task: WEEK }, extension: 2 * WEEK },
    skit_writer: { tasks: { custom_task: WEEK }, extension: WEEK },
    'BOT DEV': { tasks: { bot_feature: 7 * DAY, bug_fix: 3 * DAY }, extension: 3 * DAY },
};

export interface TaskRow {
    readonly _id: ObjectId;
    readonly roleName?: string | null;
    readonly taskType: string;
    readonly assignedAt?: Date | null;
    readonly deadline?: Date | null;
    readonly extensionCount?: number | null;
    readonly customExtension?: number | null;
}

const roleOf = (row: TaskRow): RoleLengths | undefined => ROLE_LENGTHS[row.roleName ?? ''];

const tableLength = (row: TaskRow): number | undefined => {
    const role = roleOf(row);
    return role && Object.hasOwn(role.tasks, row.taskType) ? role.tasks[row.taskType] : undefined;
};

const positive = (length: number): number | undefined => (length > 0 ? length : undefined);

const measuredLength = (row: TaskRow): number | undefined => {
    if (!row.assignedAt || !row.deadline || row.deadline >= FAR) return undefined;
    const extension = row.customExtension || roleOf(row)?.extension || 0;
    return positive(row.deadline.getTime() - row.assignedAt.getTime() - (row.extensionCount ?? 0) * extension);
};

const auditedLength = (row: TaskRow, assignedDeadline: Date | undefined): number | undefined =>
    assignedDeadline && row.assignedAt ? positive(assignedDeadline.getTime() - row.assignedAt.getTime()) : undefined;

export const lengthOf = (row: TaskRow, assignedDeadline?: Date): number =>
    tableLength(row) ?? auditedLength(row, assignedDeadline) ?? measuredLength(row) ?? WEEK;

const assignedDeadline = async (db: Db, row: TaskRow): Promise<Date | undefined> => {
    if (tableLength(row) !== undefined) return undefined;
    const event = await db
        .collection('auditevents')
        .findOne({ action: 'task.assigned', 'target.taskId': row._id.toString() }, { sort: { at: 1 } });
    const to = (event?.['change'] as { readonly deadline?: { readonly to?: unknown } } | undefined)?.deadline?.to;
    return to instanceof Date ? to : undefined;
};

const flush = async (tasks: Collection, batch: AnyBulkWriteOperation[]): Promise<void> => {
    if (batch.length > 0) await tasks.bulkWrite(batch, { ordered: false });
    batch.length = 0;
};

const fillLengths = async (db: Db, tasks: Collection): Promise<void> => {
    const batch: AnyBulkWriteOperation[] = [];
    for await (const row of tasks.find<TaskRow>({ durationMs: { $exists: false } })) {
        const durationMs = lengthOf(row, await assignedDeadline(db, row));
        batch.push({ updateOne: { filter: { _id: row._id }, update: { $set: { durationMs } } } });
        if (batch.length === BATCH) await flush(tasks, batch);
    }
    await flush(tasks, batch);
};

const membersAway = async (db: Db): Promise<string[]> =>
    (
        await db
            .collection('users')
            .find({ isOnHiatus: true }, { projection: { discordId: 1 } })
            .toArray()
    ).map(({ discordId }) => String(discordId));

const hiatusStart = async (db: Db, discordId: string, now: Date): Promise<Date> => {
    const started = await db
        .collection('auditevents')
        .findOne({ action: 'hiatus.started', 'target.discordId': discordId }, { sort: { at: -1 } });
    return started?.['at'] instanceof Date ? started['at'] : now;
};

const pauseAway = async (db: Db, tasks: Collection, now: Date): Promise<void> => {
    for (const discordId of await membersAway(db)) {
        await tasks.updateMany(
            { discordUserId: discordId, status: PENDING, pausedAt: null },
            { $set: { deadline: null, pausedAt: await hiatusStart(db, discordId, now) } },
        );
    }
};

const resumeReturned = (tasks: Collection, now: Date) =>
    tasks.updateMany({ status: PENDING, deadline: { $gte: FAR } }, [
        {
            $set: {
                deadline: { $add: [now, '$durationMs'] },
                pausedAt: null,
                firstReminderSent: false,
                finalReminderSent: false,
            },
        },
    ]);

const migration: Migration = {
    id: '0011-task-pause-and-length',
    description: 'Tasks keep their length; a hiatus pauses them with no deadline instead of 2099',
    up: async ({ db }) => {
        const tasks = db.collection('assignments');
        const now = new Date();
        await fillLengths(db, tasks);
        await pauseAway(db, tasks, now);
        await resumeReturned(tasks, now);
    },
    down: async ({ db }) => {
        const tasks = db.collection('assignments');
        await tasks.updateMany(
            { deadline: null },
            { $set: { deadline: OLD_PAUSE, firstReminderSent: true, finalReminderSent: true } },
        );
        await tasks.updateMany(
            { $or: [{ pausedAt: { $exists: true } }, { durationMs: { $exists: true } }] },
            { $unset: { pausedAt: '', durationMs: '' } },
        );
    },
    verify: async ({ db }, direction) => {
        const tasks = db.collection('assignments');
        if (direction === 'down') {
            await requireNone(tasks, { deadline: null }, 'tasks with no deadline');
            await requireNone(
                tasks,
                { $or: [{ pausedAt: { $exists: true } }, { durationMs: { $exists: true } }] },
                'tasks with a pause or a length',
            );
            return;
        }
        await requireNone(tasks, { durationMs: { $not: { $gt: 0 } } }, 'tasks without a length');
        await requireNone(tasks, { status: PENDING, deadline: { $gte: FAR } }, 'pending tasks still at 2099');
        await requireNone(
            tasks,
            { status: PENDING, deadline: null, pausedAt: null },
            'unpaused tasks with no deadline',
        );
        await requireNone(
            tasks,
            { status: PENDING, discordUserId: { $in: await membersAway(db) }, pausedAt: null },
            'tasks of members on hiatus that are not paused',
        );
    },
};

export default migration;
