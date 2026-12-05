import type {
    BulkAssignRequest,
    BulkAssignSession,
    BulkAssignSessionRepository,
} from '../Utils/DBUtils/bulkAssignSessions.ts';
import type { Clock } from '../Utils/DBUtils/types.ts';

interface Dependencies {
    readonly sessions: BulkAssignSessionRepository;
    readonly clock: Clock;
    readonly ttlMs: number;
    readonly newId: () => string;
}

export const createBulkAssignSessionService = ({ sessions, clock, ttlMs, newId }: Dependencies) => ({
    open: async (authorId: string, request: BulkAssignRequest): Promise<string> => {
        const id = newId();
        await sessions.open(id, { authorId, request }, new Date(clock.now().getTime() + ttlMs));
        return id;
    },
    find: async (id: string): Promise<BulkAssignSession | null> => sessions.find(id, clock.now()),
    take: async (id: string, authorId: string): Promise<BulkAssignSession | null> =>
        sessions.take(id, authorId, clock.now()),
});

export type BulkAssignSessionService = ReturnType<typeof createBulkAssignSessionService>;
