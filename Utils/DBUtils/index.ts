import mongoose from 'mongoose';
import Assignment from '../../DB/Schemas/assignment.ts';
import AuditEvent from '../../DB/Schemas/auditEvent.ts';
import HiatusRequest from '../../DB/Schemas/hiatusRequest.ts';
import User, { DEFAULT_DEBOARDED_MESSAGE } from '../../DB/Schemas/user.ts';
import { currentContext } from '../../Runtime/context.ts';
import { createAuditTrail } from './auditTrail.ts';
import { createHiatusRequestRepository } from './hiatusRequests.ts';
import { createMemberRepository } from './memberRepository.ts';
import { createTaskRepository } from './taskRepository.ts';
import { createTransactionRunner } from './transaction.ts';

const dependencies = {
    tasks: Assignment,
    members: User,
    transaction: createTransactionRunner(mongoose.connection),
    clock: { now: () => new Date() },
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
export { DEFAULT_DEBOARDED_MESSAGE };
