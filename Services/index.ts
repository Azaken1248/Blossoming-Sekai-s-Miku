import { randomBytes } from 'node:crypto';
import { guildSettings, rulesOf } from '../Config/guildSettings.ts';
import { REMINDER_THRESHOLDS } from '../Config/roleTable.ts';
import { readVariable } from '../Config/variables.ts';
import * as analyticsRecords from '../Utils/DBUtils/analyticsRecords.ts';
import * as apiRecords from '../Utils/DBUtils/apiRecords.ts';
import {
    apiKeys,
    audit,
    DEFAULT_DEBOARDED_MESSAGE,
    hiatusRequests,
    members,
    tasks,
    visibility,
} from '../Utils/DBUtils/index.ts';
import { createAnalyticsService } from './analyticsService.ts';
import { createApiKeyService } from './apiKeyService.ts';
import { createApprovalService } from './approvalService.ts';
import { createAuditService } from './auditService.ts';
import { createProfileService, type ProfileService } from './profileService.ts';
import { createRecordService } from './recordService.ts';
import { createAssignmentService } from './assignmentService.ts';
import { createCardService } from './cardService.ts';
import { createExtensionService } from './extensionService.ts';
import { createHiatusService } from './hiatusService.ts';
import { createMemberService } from './memberService.ts';
import { createReminderService } from './reminderService.ts';
import { createStrikeService } from './strikeService.ts';
import { createSubmissionService } from './submissionService.ts';
import { createVisibilityService } from './visibilityService.ts';

const rules = () => rulesOf(guildSettings.current());
const clock = { now: () => new Date() };
const KEY_SECRET_BYTES = 32;

export const analyticsService = createAnalyticsService({ records: analyticsRecords });
export const apiKeyService = createApiKeyService({
    keys: apiKeys,
    audit,
    secret: () => randomBytes(KEY_SECRET_BYTES).toString('base64url'),
});
export const approvalService = createApprovalService({ tasks, members, rules, audit });
export const auditService = createAuditService({ audit });
export const assignmentService = createAssignmentService({ tasks, members, rules, clock, audit });
export const cardService = createCardService({
    members,
    fetch: (url) => globalThis.fetch(url),
    baseUrl: readVariable('CARD_SERVICE_URL'),
});
export const extensionService = createExtensionService({ tasks, members, rules });
export const hiatusService = createHiatusService({ members, requests: hiatusRequests, rules, clock, audit });
export const memberService = createMemberService({ members, defaultFarewell: DEFAULT_DEBOARDED_MESSAGE, audit });
export const recordService = createRecordService({ records: apiRecords, rules, clock, audit });
export const reminderService = createReminderService({ tasks, members, thresholds: REMINDER_THRESHOLDS, audit });
export const strikeService = createStrikeService({ members, audit });
export const submissionService = createSubmissionService({ tasks, members });
export const visibilityService = createVisibilityService({ records: visibility });

type ProfilePorts = Omit<Parameters<typeof createProfileService>[0], 'records'>;

export const bindProfileService = (ports: ProfilePorts): ProfileService =>
    createProfileService({
        records: {
            listUsers: apiRecords.listUsers,
            pageUsers: apiRecords.pageUsers,
            summaryRecord: apiRecords.summaryRecord,
            storedMember: apiRecords.storedMember,
            taskRoles: apiRecords.taskRoles,
            profile: apiRecords.getUserProfile,
        },
        ...ports,
    });

export { SearchTooLongError } from '../Utils/DBUtils/searchPattern.ts';
