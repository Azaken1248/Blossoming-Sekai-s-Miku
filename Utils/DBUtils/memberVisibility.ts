import type { Model } from 'mongoose';
import type { StoredMember } from '../../DB/Schemas/user.ts';
import { visibilityOf, type Visibility } from '../domain/access.ts';

export const createVisibilityRecords = ({ members }: { readonly members: Model<StoredMember> }) => ({
    visibility: async (discordId: string): Promise<Visibility | null> => {
        const stored = await members.findOne({ discordId }).select('profileVisibility').lean<StoredMember>();
        return stored ? visibilityOf(stored.profileVisibility) : null;
    },

    setVisibility: async (discordId: string, visibility: Visibility): Promise<boolean> => {
        const result = await members.updateOne(
            { discordId, isDeboarded: { $ne: true } },
            { $set: { profileVisibility: visibility } },
        );
        return result.matchedCount > 0;
    },
});

export type VisibilityRecords = ReturnType<typeof createVisibilityRecords>;
