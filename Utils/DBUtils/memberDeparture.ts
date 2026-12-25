import type { StoredMember } from '../../DB/Schemas/user.ts';
import { OPEN_STATUSES, type RepositoryDependencies } from './dependencies.ts';
import { toMember } from './mappers.ts';
import type { MemberRepository } from './types.ts';

type MemberDeparture = Pick<MemberRepository, 'deboard' | 'listDeboardedWithOpenTasks'>;

export const createMemberDeparture = ({ tasks, members, clock }: RepositoryDependencies): MemberDeparture => ({
    deboard: async (discordId, message) => {
        const stored = await members
            .findOneAndUpdate(
                { discordId, isDeboarded: { $ne: true } },
                { isDeboarded: true, deboardedAt: clock.now(), deboardedMessage: message },
                { returnDocument: 'after' },
            )
            .lean<StoredMember>();
        return stored ? toMember(stored) : null;
    },

    listDeboardedWithOpenTasks: async () => {
        const busyIds = await tasks.distinct('userId', { status: { $in: OPEN_STATUSES } });
        return members.distinct('discordId', { _id: { $in: busyIds }, isDeboarded: true });
    },
});
