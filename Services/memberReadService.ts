import type { Availability, FreeMember, MemberProfile, MemberRepository } from '../Utils/DBUtils/types.ts';
import { isPending } from '../Utils/domain/assignments.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import type { Member, Task } from '../Utils/domain/model.ts';
import type { StatusCounts } from '../Utils/domain/taskGroups.ts';

type Members = Pick<MemberRepository, 'findProfile' | 'findAvailability' | 'listFree'>;

export interface ProfileSummary {
    readonly member: Member;
    readonly counts: StatusCounts;
    readonly pending: readonly Task[];
    readonly recentCompleted: readonly Task[];
}

export interface FreeMembers {
    readonly active: readonly FreeMember[];
    readonly onHiatus: readonly FreeMember[];
}

export const createMemberReadService = ({ members }: { readonly members: Members }) => {
    const requireProfile = async (discordId: string): Promise<MemberProfile> => {
        const profile = await members.findProfile(discordId);
        if (!profile) throw new DomainError('MEMBER_NOT_FOUND');
        return profile;
    };

    return {
        profile: async (discordId: string): Promise<ProfileSummary> => {
            const { counts, open, recentCompleted, ...member } = await requireProfile(discordId);
            return { member, counts, pending: open.filter(isPending), recentCompleted };
        },

        activeTasks: async (discordId: string): Promise<{ member: Member; tasks: readonly Task[] }> => {
            const { counts, open, recentCompleted, ...member } = await requireProfile(discordId);
            if (member.isDeboarded) throw new DomainError('MEMBER_DEBOARDED');
            if (counts.total === 0) throw new DomainError('NO_TASKS');
            if (open.length === 0) throw new DomainError('NO_ACTIVE_TASKS');
            return { member, tasks: open };
        },

        availability: async (discordId: string): Promise<Availability> => {
            const availability = await members.findAvailability(discordId);
            if (!availability) throw new DomainError('MEMBER_NOT_FOUND');
            if (availability.isDeboarded) throw new DomainError('MEMBER_DEBOARDED');
            return availability;
        },

        freeMembers: async (): Promise<FreeMembers> => {
            const free = await members.listFree();
            return {
                active: free.filter(({ isOnHiatus }) => !isOnHiatus),
                onHiatus: free.filter(({ isOnHiatus }) => isOnHiatus),
            };
        },
    };
};
