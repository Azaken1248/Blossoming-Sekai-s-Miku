import type { Clock, NewTask } from '../Utils/DBUtils/types.ts';
import { plannedDuration, storedRoleName } from '../Utils/domain/assignments.ts';
import type { AuditTarget, AuditTrail } from '../Utils/domain/audit.ts';
import { pageFrom, type PageRequest } from '../Utils/domain/cursor.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import type { RoleRule, RoleRules } from '../Utils/domain/model.ts';
import { createOnce, type SourcedRecord, type TaskSource } from './taskSource.ts';

export interface TaskOwner {
    readonly memberId: string;
    readonly discordId: string;
    readonly isDeboarded: boolean;
}

export interface StoredRecords {
    readonly findOrCreateUser: (discordId: string, username: string) => Promise<unknown>;
    readonly taskOwner: (discordId: string) => Promise<TaskOwner | null>;
    readonly createAssignment: (task: NewTask) => Promise<unknown>;
    readonly findAssignmentBySource: (sourceId: string) => Promise<SourcedRecord<unknown> | null>;
    readonly completeAssignment: (id: string) => Promise<unknown>;
    readonly extendAssignment: (id: string, extensionMs: number) => Promise<unknown>;
    readonly fetchPendingTask: (discordUserId: string) => Promise<unknown>;
    readonly fetchOverdueTasks: () => Promise<readonly unknown[]>;
    readonly pageOverdueTasks: (page: PageRequest, now: Date) => Promise<readonly Readonly<Record<string, unknown>>[]>;
}

export interface StoredAssignment {
    readonly discordId: string;
    readonly roleCategoryId: string;
    readonly roleName: string | undefined;
    readonly taskType: string;
    readonly taskName: string;
    readonly description: string;
    readonly duration: number | null;
}

interface Dependencies {
    readonly records: StoredRecords;
    readonly rules: () => RoleRules;
    readonly clock: Clock;
    readonly audit: AuditTrail;
}

type TaskRecord = Readonly<Record<string, unknown>>;

const recordTarget = (record: TaskRecord): AuditTarget => {
    const title = [record['taskName'], record['taskType']].find((value) => typeof value === 'string' && value !== '');
    return {
        discordId: String(record['discordUserId']),
        taskId: String(record['_id']),
        ...(typeof title === 'string' ? { taskTitle: title } : {}),
    };
};

const assignWith =
    ({ records, rules, audit }: Dependencies) =>
    ({ discordId, roleName, taskName, description, ...request }: StoredAssignment, source?: TaskSource) =>
        audit.within(async (note) => {
            const table = rules();
            const durationMs = plannedDuration(request, table);
            const storedName = storedRoleName(roleName, table[request.roleCategoryId] as RoleRule);
            const owner = await records.taskOwner(discordId);
            if (!owner) throw new DomainError('MEMBER_NOT_FOUND');
            if (owner.isDeboarded) throw new DomainError('MEMBER_DEBOARDED');
            const once = await createOnce(source, records.findAssignmentBySource, () =>
                records.createAssignment({
                    memberId: owner.memberId,
                    discordUserId: owner.discordId,
                    roleCategoryId: request.roleCategoryId,
                    roleName: storedName,
                    taskType: request.taskType,
                    taskName,
                    description,
                    durationMs,
                    ...(source === undefined ? {} : { sourceId: source.id, sourceHash: source.hash }),
                }),
            );
            if (!once.replayed) {
                note({
                    action: 'task.assigned',
                    target: recordTarget(once.value as TaskRecord),
                    change: { deadline: { to: (once.value as TaskRecord)['deadline'] } },
                });
            }
            return once;
        });

export const createRecordService = (dependencies: Dependencies) => {
    const { records, audit } = dependencies;
    return {
        register: (discordId: string, username: string) =>
            audit.within(async (note) => {
                const existing = await records.taskOwner(discordId);
                const member = await records.findOrCreateUser(discordId, username);
                if (!existing) note({ action: 'member.onboarded', target: { discordId } });
                return member;
            }),
        assign: async (request: StoredAssignment) => (await assignWith(dependencies)(request)).value,
        assignOnce: assignWith(dependencies),
        complete: (id: string) =>
            audit.within(async (note) => {
                const completed = await records.completeAssignment(id);
                if (completed) note({ action: 'task.completed', target: recordTarget(completed as TaskRecord) });
                return completed;
            }),
        extend: (id: string, extensionMs: number) =>
            audit.within(async (note) => {
                const extended = await records.extendAssignment(id, extensionMs);
                const record = extended as TaskRecord;
                note({
                    action: 'task.extended',
                    target: recordTarget(record),
                    change: { extensionMs, deadline: { to: record['deadline'] } },
                });
                return extended;
            }),
        pending: async (discordUserId: string) => records.fetchPendingTask(discordUserId),
        overdue: async () => records.fetchOverdueTasks(),
        overduePage: async ({ limit, cursor }: { readonly limit: number; readonly cursor?: string | undefined }) => {
            const page: PageRequest = { sort: 'deadline', limit, cursor };
            return pageFrom(await records.pageOverdueTasks(page, dependencies.clock.now()), page);
        },
    };
};
