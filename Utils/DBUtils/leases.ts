import type { Collection, WithId } from 'mongodb';
import type { Model } from 'mongoose';
import type { StoredLease } from '../../DB/Schemas/lease.ts';

export interface LeaseRepository {
    claim(name: string, owner: string, ttlMs: number): Promise<boolean>;
    release(name: string, owner: string): Promise<void>;
}

export const createLeaseRepository = ({ leases }: { readonly leases: Model<StoredLease> }): LeaseRepository => ({
    claim: async (name, owner, ttlMs) => {
        const claimable = { $or: [{ $lte: ['$expiresAt', '$$NOW'] }, { $eq: ['$owner', owner] }] };
        const lease = await (leases.collection as unknown as Collection<StoredLease>).findOneAndUpdate(
            { _id: name },
            [
                {
                    $set: {
                        owner: { $cond: [claimable, owner, '$owner'] },
                        expiresAt: { $cond: [claimable, { $add: ['$$NOW', ttlMs] }, '$expiresAt'] },
                    },
                },
            ],
            { upsert: true, returnDocument: 'after' },
        );
        return (lease as WithId<StoredLease>).owner === owner;
    },

    release: async (name, owner) => {
        await leases.deleteOne({ _id: name, owner });
    },
});
