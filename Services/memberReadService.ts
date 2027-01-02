import type { TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { Availability, FreeMember, MemberProfile, MemberRepository } from '../Utils/DBUtils/types.ts';
import { isPending } from '../Utils/domain/assignments.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import type { Member, Task } from '../Utils/domain/model.ts';
import { waitingSince } from '../Utils/domain/reviews.ts';
import type { StatusCounts } from '../Utils/domain/taskGroups.ts';

type Members = Pick<MemberRepository, 'findProfile' | 'findAvailability' | 'listFree'>;

export type WaitingSince = ReadonlyMap<string, Date>;

interface Dependencies {
    readonly members: Members;
    readonly requests: Pick<TaskRequestRepository, 'waitingFor'>;
}

export interface ProfileSummary {
    readonly member: Member;
    readonly counts: StatusCounts;
    readonly pending: readonly Task[];
    readonly recentCompleted: readonly Task[];
    readonly waiting: WaitingSince;
}

export interface ActiveTasks {
    readonly member: Member;
    readonly tasks: readonly Task[];
    readonly waiting: WaitingSince;
}

export interface FreeMembers {
    readonly active: readonly FreeMember[];
    readonly onHiatus: readonly FreeMember[];
}

export const createMemberReadService = ({ members, requests }: Dependencies) => {
    const requireProfile = async (discordId: string): Promise<MemberProfile> => {
        const profile = await members.findProfile(discordId);
        if (!profile) throw new DomainError('MEMBER_NOT_FOUND');
        return profile;
    };

    const waitingOf = async (tasks: readonly Task[]): Promise<WaitingSince> =>
        waitingSince(await requests.waitingFor(tasks.map(({ id }) => id)));

    return {
        profile: async (discordId: string): Promise<ProfileSummary> => {
            const { counts, open, recentCompleted, ...member } = await requireProfile(discordId);
            const pending = open.filter(isPending);
            return { member, counts, pending, recentCompleted, waiting: await waitingOf(pending) };
        },

        activeTasks: async (discordId: string): Promise<ActiveTasks> => {
            const { counts, open, recentCompleted, ...member } = await requireProfile(discordId);
            if (member.isDeboarded) throw new DomainError('MEMBER_DEBOARDED');
            if (counts.total === 0) throw new DomainError('NO_TASKS');
            if (open.length === 0) throw new DomainError('NO_ACTIVE_TASKS');
            return { member, tasks: open, waiting: await waitingOf(open) };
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
