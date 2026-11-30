import Assignment from '../../DB/Schemas/assignment.ts';
import User from '../../DB/Schemas/user.ts';
import { members, tasks } from './index.ts';
import { containsText } from './searchPattern.ts';
import { TASK_STATUS } from '../domain/model.ts';
import { cursorFilter, sortWithId, type PageRequest } from '../domain/cursor.ts';
import type { NewTask } from './types.ts';
import type { RosterScope } from '../domain/access.ts';
import type { TaskRole } from '../domain/profile.ts';

export type ApiRecord = { readonly discordId: string; readonly [field: string]: unknown };

const DEFAULT_LIST_LIMIT = 100;
const MAX_LIST_LIMIT = 500;

interface ListOptions {
    readonly limit?: unknown;
    readonly search?: string | null | undefined;
}

const taskRecord = (id: string) => Assignment.findById(id);

export const createAssignment = async (task: NewTask) => taskRecord((await tasks.create(task)).id);

export const completeAssignment = async (id: string) => {
    const completed = await tasks.complete(id);
    return completed ? taskRecord(completed.id) : null;
};

export const extendAssignment = async (id: string, extensionMs: number) =>
    taskRecord((await tasks.extend(id, extensionMs)).id);

export const fetchPendingTask = async (discordUserId: string) => {
    const member = await User.findOne({ discordId: discordUserId });
    if (!member) return null;
    return Assignment.findOne({ userId: member._id, status: TASK_STATUS.Pending }).sort({ deadline: 1 });
};

export const pageOverdueTasks = (page: PageRequest, now: Date) =>
    Assignment.find({ $and: [{ status: TASK_STATUS.Pending, deadline: { $lt: now } }, cursorFilter(page)] })
        .populate('userId')
        .sort(sortWithId(page.sort))
        .limit(page.limit + 1)
        .lean<ApiRecord[]>();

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

export const getUserProfile = (discordId: string) =>
    User.findOne({ discordId }).populate('assignments').lean<ApiRecord>();

export const listUsers = ({ limit = DEFAULT_LIST_LIMIT, search = '' }: ListOptions = {}) => {
    const text = (search ?? '').trim();
    const pattern = text ? containsText(text) : null;
    const query = pattern ? { $or: [{ username: pattern }, { discordId: pattern }] } : {};
    return User.find(query)
        .sort('-joinedAt')
        .limit(Math.max(1, Math.min(Number(limit) || DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT)))
        .select('discordId username strikes isOnHiatus roles joinedAt')
        .lean<ApiRecord[]>();
};

const PUBLIC_PROFILE = { profileVisibility: 'public' as const };

const scopeFilter = (scope: RosterScope) =>
    scope.kind === 'all' ? {} : { $or: [PUBLIC_PROFILE, ...(scope.alsoId ? [{ discordId: scope.alsoId }] : [])] };

export const pageUsers = ({
    search,
    page,
    scope,
}: {
    readonly search: string;
    readonly page: PageRequest;
    readonly scope: RosterScope;
}) => {
    const text = search.trim();
    const pattern = text ? containsText(text) : null;
    const query = pattern ? { $or: [{ username: pattern }, { discordId: pattern }] } : {};
    return User.find({ $and: [query, scopeFilter(scope), cursorFilter(page)] })
        .sort(sortWithId(page.sort))
        .limit(page.limit + 1)
        .select('discordId username strikes isOnHiatus roles joinedAt')
        .lean<ApiRecord[]>();
};

export const summaryRecord = (discordId: string) =>
    User.findOne({ discordId })
        .select('discordId username strikes isOnHiatus isDeboarded roles joinedAt')
        .lean<ApiRecord>();

export const storedMember = (discordId: string) => User.findOne({ discordId }).lean<ApiRecord>();

export const taskRoles = (discordId: string) =>
    Assignment.find({ discordUserId: discordId }).select('status roleName').lean<TaskRole[]>();
