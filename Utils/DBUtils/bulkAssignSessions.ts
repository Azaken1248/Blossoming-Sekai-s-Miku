import type { Model } from 'mongoose';
import type { StoredBulkAssignSession } from '../../DB/Schemas/bulkAssignSession.ts';

export interface BulkAssignRequest {
    readonly taskType: string;
    readonly roleName: string;
    readonly taskName: string;
    readonly description: string;
    readonly durationDays: number | null;
    readonly extensionDays: number | null;
}

export interface BulkAssignSession {
    readonly authorId: string;
    readonly request: BulkAssignRequest;
}

export interface BulkAssignSessionRepository {
    open(id: string, session: BulkAssignSession, expiresAt: Date): Promise<void>;
    find(id: string, now: Date): Promise<BulkAssignSession | null>;
    take(id: string, authorId: string, now: Date): Promise<BulkAssignSession | null>;
}

const sessionOf = (stored: StoredBulkAssignSession | null): BulkAssignSession | null =>
    stored ? { authorId: stored.authorId, request: stored.request } : null;

export const createBulkAssignSessionRepository = ({
    sessions,
}: {
    readonly sessions: Model<StoredBulkAssignSession>;
}): BulkAssignSessionRepository => ({
    open: async (id, { authorId, request }, expiresAt) => {
        await sessions.create({ _id: id, authorId, request, expiresAt });
    },
    find: async (id, now) =>
        sessionOf(await sessions.findOne({ _id: id, expiresAt: { $gt: now } }).lean<StoredBulkAssignSession>()),
    take: async (id, authorId, now) =>
        sessionOf(
            await sessions
                .findOneAndDelete({ _id: id, authorId, expiresAt: { $gt: now } })
                .lean<StoredBulkAssignSession>(),
        ),
});
