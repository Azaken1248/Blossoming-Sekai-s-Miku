import mongoose from 'mongoose';
import { currentLimits } from '../../Config/guildSettings.ts';
import ApiKey from '../../DB/Schemas/apiKey.ts';
import Assignment from '../../DB/Schemas/assignment.ts';
import AuditEvent from '../../DB/Schemas/auditEvent.ts';
import BulkAssignSession from '../../DB/Schemas/bulkAssignSession.ts';
import HiatusRequest from '../../DB/Schemas/hiatusRequest.ts';
import Lease from '../../DB/Schemas/lease.ts';
import TaskRequest from '../../DB/Schemas/taskRequest.ts';
import User, { DEFAULT_DEBOARDED_MESSAGE } from '../../DB/Schemas/user.ts';
import { currentContext } from '../../Runtime/context.ts';
import { createApiKeyRepository } from './apiKeys.ts';
import { createAuditTrail } from './auditTrail.ts';
import { createBulkAssignSessionRepository } from './bulkAssignSessions.ts';
import { createHiatusRequestRepository } from './hiatusRequests.ts';
import { createLeaseRepository } from './leases.ts';
import { createMemberDirectory } from './memberDirectory.ts';
import { createMemberRepository } from './memberRepository.ts';
import { createVisibilityRecords } from './memberVisibility.ts';
import { createTaskRepository } from './taskRepository.ts';
import { createTaskRequestRepository } from './taskRequests.ts';
import { createTransactionRunner } from './transaction.ts';

const dependencies = {
    tasks: Assignment,
    members: User,
    transaction: createTransactionRunner(mongoose.connection),
    clock: { now: () => new Date() },
    limits: currentLimits,
};

export const tasks = createTaskRepository(dependencies);
export const members = createMemberRepository(dependencies);
export const audit = createAuditTrail({
    events: AuditEvent,
    transaction: dependencies.transaction,
    clock: dependencies.clock,
    context: currentContext,
});
export const hiatusRequests = createHiatusRequestRepository({ requests: HiatusRequest, clock: dependencies.clock });
export const apiKeys = createApiKeyRepository({ keys: ApiKey, clock: dependencies.clock });
export const visibility = createVisibilityRecords({ members: User });
export const taskRequests = createTaskRequestRepository({
    requests: TaskRequest,
    clock: dependencies.clock,
    limits: currentLimits,
});
export const leases = createLeaseRepository({ leases: Lease });
export const memberDirectory = createMemberDirectory({ members: User });
export const bulkAssignSessions = createBulkAssignSessionRepository({ sessions: BulkAssignSession });
export { DEFAULT_DEBOARDED_MESSAGE };
