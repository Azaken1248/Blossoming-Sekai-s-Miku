import Assignment from '../../DB/Schemas/assignment.ts';
import User from '../../DB/Schemas/user.ts';
import { members, tasks } from './index.ts';
import { containsText } from './searchPattern.ts';
import { TASK_STATUS } from '../domain/model.ts';
import { cursorFilter, sortWithId, type PageRequest } from '../domain/cursor.ts';
import type { NewTask } from './types.ts';
import { withExtended } from '../domain/extensions.ts';
import { gramsToFind, SEARCH_TIME_MS } from '../domain/search.ts';

export type ApiRecord = { readonly discordId: string; readonly [field: string]: unknown };

const DEFAULT_LIST_LIMIT = 100;
const MAX_LIST_LIMIT = 500;

interface ListOptions {
    readonly limit?: unknown;
    readonly search?: string | null | undefined;
}

const taskRecord = (id: string) => Assignment.findById(id);

export const createAssignment = async (task: NewTask) => taskRecord((await tasks.create(task)).id);

export const findAssignmentBySource = async (sourceId: string) => {
    const found = await tasks.findBySource(sourceId);
    return found ? { value: await taskRecord(found.value.id), hash: found.hash } : null;
};

export const completeAssignment = async (id: string) => {
    const completed = await tasks.complete(id);
    return completed ? taskRecord(completed.id) : null;
};

export const extendAssignment = async (id: string, extensionMs: number) =>
    taskRecord((await tasks.extend(id, extensionMs)).id);

export const fetchPendingTask = async (discordUserId: string) => {
    if (!(await User.exists({ discordId: discordUserId }))) return null;
    return Assignment.findOne({ discordUserId, status: TASK_STATUS.Pending }).sort({ deadline: 1 });
};

export const pageOverdueTasks = async (page: PageRequest, now: Date) =>
    (
        await Assignment.find({ $and: [{ status: TASK_STATUS.Pending, deadline: { $lt: now } }, cursorFilter(page)] })
            .populate('userId')
            .sort(sortWithId(page.sort))
            .limit(page.limit + 1)
            .lean<ApiRecord[]>()
    ).map(withExtended);

export const fetchOverdueTasks = () =>
    Assignment.find({ status: TASK_STATUS.Pending, deadline: { $lt: new Date() } }).populate('userId');

export const taskOwner = async (discordId: string) => {
    const owner = await User.findOne({ discordId }).select('_id discordId isDeboarded').lean();
    return owner
        ? { memberId: owner._id.toString(), discordId: owner.discordId, isDeboarded: Boolean(owner.isDeboarded) }
        : null;
};

export const findOrCreateUser = async (discordId: string, username: string) => {
    await members.findOrCreate(discordId, username);
    return User.findOne({ discordId });
};

export const memberRecord = (discordId: string) => User.findOne({ discordId }).lean<ApiRecord>();

const IN_GUILD = { 'discord.inGuild': { $ne: false } };

const searching = (text: string) => {
    if (!text) return [];
    const pattern = containsText(text);
    const pieces = gramsToFind(text);
    const first = { $in: pieces.slice(0, 1) };
    return [
        { $or: [{ searchGrams: first }, { displayNameGrams: first }] },
        {
            $or: [
                { searchGrams: { $all: pieces }, $or: [{ username: pattern }, { discordId: pattern }] },
                { displayNameGrams: { $all: pieces }, 'discord.displayName': pattern },
            ],
        },
    ];
};

export const listUsers = ({ limit = DEFAULT_LIST_LIMIT, search = '' }: ListOptions = {}) => {
    const text = (search ?? '').trim();
    return User.find({ $and: [...searching(text), IN_GUILD] })
        .sort('-joinedAt')
        .limit(Math.max(1, Math.min(Number(limit) || DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT)))
        .select('discordId username strikes isOnHiatus roles joinedAt discord')
        .maxTimeMS(SEARCH_TIME_MS)
        .lean<ApiRecord[]>();
};

export const pageUsers = ({ search, page }: { readonly search: string; readonly page: PageRequest }) => {
    const text = search.trim();
    return User.find({ $and: [...searching(text), IN_GUILD, cursorFilter(page)] })
        .sort(sortWithId(page.sort))
        .limit(page.limit + 1)
        .select('discordId username strikes isOnHiatus roles joinedAt profileVisibility discord')
        .maxTimeMS(SEARCH_TIME_MS)
        .lean<ApiRecord[]>();
};

export const summaryRecord = (discordId: string) =>
    User.findOne({ discordId })
        .select('discordId username strikes isOnHiatus isDeboarded roles joinedAt')
        .lean<ApiRecord>();

export const storedMember = (discordId: string) => User.findOne({ discordId }).lean<ApiRecord>();
