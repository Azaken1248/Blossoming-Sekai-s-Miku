import type { TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { MemberRepository } from '../Utils/DBUtils/types.ts';
import type { AuditTrail } from '../Utils/domain/audit.ts';
import type { ExcusalStores } from './excuseTasks.ts';
import { createMemberReadService } from './memberReadService.ts';
import { createMembershipService } from './membershipService.ts';

export type { OnboardResult } from './membershipService.ts';
export type { ActiveTasks, FreeMembers, ProfileSummary, WaitingSince } from './memberReadService.ts';

type Members = Pick<
    MemberRepository,
    | 'isActive'
    | 'findOrCreate'
    | 'reactivate'
    | 'findByDiscordId'
    | 'deboard'
    | 'findProfile'
    | 'findAvailability'
    | 'listFree'
>;

interface Dependencies extends ExcusalStores {
    readonly members: Members;
    readonly requests: ExcusalStores['requests'] & Pick<TaskRequestRepository, 'waitingFor'>;
    readonly defaultFarewell: string;
    readonly audit: AuditTrail;
}

export const createMemberService = (dependencies: Dependencies) => ({
    ...createMembershipService(dependencies),
    ...createMemberReadService(dependencies),
});

export type MemberService = ReturnType<typeof createMemberService>;
