import { randomBytes, randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { currentLimits, guildSettings, rulesOf } from '../Config/guildSettings.ts';
import { BULK_ASSIGN_SESSION_MINUTES, SCHEDULER_LEASE_MINUTES } from '../Config/roleTable.ts';
import * as activityRecords from '../Utils/DBUtils/activityRecords.ts';
import * as analyticsRecords from '../Utils/DBUtils/analyticsRecords.ts';
import * as apiRecords from '../Utils/DBUtils/apiRecords.ts';
import {
    apiKeys,
    audit,
    bulkAssignSessions,
    DEFAULT_DEBOARDED_MESSAGE,
    hiatusRequests,
    leases,
    memberDirectory,
    members,
    taskRequests,
    tasks,
    visibility,
} from '../Utils/DBUtils/index.ts';
import { createActivityService } from './activityService.ts';
import { createAnalyticsService } from './analyticsService.ts';
import { createApiKeyService } from './apiKeyService.ts';
import { createApprovalService } from './approvalService.ts';
import { createAuditService } from './auditService.ts';
import { createBulkAssignSessionService } from './bulkAssignSessionService.ts';
import { createProfileService, type ProfileService } from './profileService.ts';
import { createRecordService } from './recordService.ts';
import { createAssignmentService } from './assignmentService.ts';
import { renderCard } from '../Cards/render.ts';
import { createCardService } from './cardService.ts';
import { createExtensionService } from './extensionService.ts';
import { createHiatusService } from './hiatusService.ts';
import { createLeaseService } from './leaseService.ts';
import { createMemberDirectoryService } from './memberDirectoryService.ts';
import { createMemberService } from './memberService.ts';
import { createReminderService } from './reminderService.ts';
import { createRequestCardService } from './requestCardService.ts';
import { createReviewService } from './reviewService.ts';
import { createStrikeService } from './strikeService.ts';
import { createSubmissionService } from './submissionService.ts';
import { createVisibilityService } from './visibilityService.ts';
import { MINUTE } from '../Utils/domain/durations.ts';

const rules = () => rulesOf(guildSettings.current());
const clock = { now: () => new Date() };
const KEY_SECRET_BYTES = 32;

export const activityService = createActivityService({ records: activityRecords, clock, limits: currentLimits });
export const analyticsService = createAnalyticsService({ records: analyticsRecords });
export const apiKeyService = createApiKeyService({
    keys: apiKeys,
    audit,
    secret: () => randomBytes(KEY_SECRET_BYTES).toString('base64url'),
});
export const approvalService = createApprovalService({ tasks, members, rules, audit, requests: taskRequests });
export const auditService = createAuditService({ audit });
export const assignmentService = createAssignmentService({ tasks, members, requests: taskRequests, rules, audit });
export const bulkAssignSessionService = createBulkAssignSessionService({
    sessions: bulkAssignSessions,
    clock,
    ttlMs: BULK_ASSIGN_SESSION_MINUTES * MINUTE,
    newId: () => globalThis.crypto.randomUUID(),
});
export const cardService = createCardService({ members, render: renderCard });
export const extensionService = createExtensionService({
    tasks,
    rules,
    limits: currentLimits,
    requests: taskRequests,
    audit,
    clock,
});
export const hiatusService = createHiatusService({ members, requests: hiatusRequests, audit });
export const leaseService = createLeaseService({
    leases,
    owner: `${hostname()}:${String(process.pid)}:${randomUUID()}`,
    ttlMs: SCHEDULER_LEASE_MINUTES * MINUTE,
});
export const memberDirectoryService = createMemberDirectoryService({ directory: memberDirectory, clock });
export const memberService = createMemberService({
    members,
    tasks,
    requests: taskRequests,
    defaultFarewell: DEFAULT_DEBOARDED_MESSAGE,
    audit,
});
export const recordService = createRecordService({ records: apiRecords, rules, clock, audit });
export const reminderService = createReminderService({
    tasks,
    requests: taskRequests,
    members,
    thresholds: () => guildSettings.current().reminders,
    limits: currentLimits,
    audit,
    clock,
});
export const requestCardService = createRequestCardService({ requests: taskRequests, clock });
export const reviewService = createReviewService({ tasks, requests: taskRequests, audit });
export const strikeService = createStrikeService({ members, audit });
export const submissionService = createSubmissionService({ tasks, requests: taskRequests, audit });
export const visibilityService = createVisibilityService({ records: visibility });

type ProfilePorts = Omit<Parameters<typeof createProfileService>[0], 'records'>;

export const bindProfileService = (ports: ProfilePorts): ProfileService =>
    createProfileService({
        records: {
            listUsers: apiRecords.listUsers,
            pageUsers: apiRecords.pageUsers,
            summaryRecord: apiRecords.summaryRecord,
            storedMember: apiRecords.storedMember,
            taskGroups: activityRecords.taskGroups,
            profile: apiRecords.memberRecord,
        },
        ...ports,
    });

export { SearchTooLongError } from '../Utils/DBUtils/searchPattern.ts';
export type { CardFacts, GuildLookup, GuildPerson } from './profileService.ts';
export { MEMBER_PAGE, type RawGuildMember } from './memberDirectoryService.ts';
