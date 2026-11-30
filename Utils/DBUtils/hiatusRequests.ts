import type { Model } from 'mongoose';
import type { StoredHiatusRequest } from '../../DB/Schemas/hiatusRequest.ts';
import { isObjectIdText } from '../domain/ids.ts';
import type { HiatusDecision, HiatusRequest } from '../domain/model.ts';
import type { Clock } from './types.ts';

interface Dependencies {
    readonly requests: Model<StoredHiatusRequest>;
    readonly clock: Clock;
}

export interface NewHiatusRequest {
    readonly discordId: string;
    readonly reason: string;
    readonly channelId: string | null;
}

const toRequest = (stored: StoredHiatusRequest): HiatusRequest => ({
    id: stored._id.toString(),
    discordId: stored.discordId,
    reason: stored.reason,
    channelId: stored.channelId,
    requestedAt: stored.requestedAt,
    status: stored.status,
});

const DECIDED_AS = { approve: 'approved', deny: 'denied' } as const;

export const createHiatusRequestRepository = ({ requests, clock }: Dependencies) => ({
    open: async (request: NewHiatusRequest): Promise<HiatusRequest> => {
        const created = await requests.create({ ...request, requestedAt: clock.now(), status: 'pending' });
        return toRequest(created.toObject());
    },

    find: async (id: string): Promise<HiatusRequest | null> => {
        if (!isObjectIdText(id)) return null;
        const stored = await requests.findById(id).lean<StoredHiatusRequest>();
        return stored ? toRequest(stored) : null;
    },

    decide: async (id: string, decision: HiatusDecision, decidedBy: string): Promise<HiatusRequest | null> => {
        const stored = await requests
            .findOneAndUpdate(
                { _id: id, status: 'pending' },
                { $set: { status: DECIDED_AS[decision], decidedBy, decidedAt: clock.now() } },
                { returnDocument: 'after' },
            )
            .lean<StoredHiatusRequest>();
        return stored ? toRequest(stored) : null;
    },

    discard: async (id: string): Promise<void> => {
        await requests.deleteOne({ _id: id, status: 'pending' });
    },
});

export type HiatusRequestRepository = ReturnType<typeof createHiatusRequestRepository>;
