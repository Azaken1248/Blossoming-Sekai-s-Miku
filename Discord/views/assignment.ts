import { ActionRowBuilder, UserSelectMenuBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import type { Task } from '../../Utils/domain/model.ts';
import type { Reply } from './permissions.ts';
import { dueFull, mention } from './format.ts';
import type { Wording } from './refusals.ts';

export const ASSIGN_REFUSALS: Wording = {
    CUSTOM_DURATION_REQUIRED: () => say('assign.durationMissing'),
    CUSTOM_FIELDS_NOT_ALLOWED: () => say('assign.customOnly'),
    MEMBER_NOT_IN_GUILD: () => say('assign.notInServer'),
    MEMBER_NOT_FOUND: () => say('assign.notOnboarded'),
    MEMBER_DEBOARDED: () => say('assign.deboarded'),
    ROLE_MISSING: ({ roleName }) => say('assign.roleMissing', { role: roleName }),
    ROLE_NAME_UNKNOWN: ({ roleName }) => say('assign.roleUnknown', { role: roleName }),
    TASK_TYPE_INVALID: ({ taskType, roleName, validTasks }) =>
        say('assign.typeInvalid', { type: taskType, role: roleName, tasks: validTasks.join(', ') }),
};

export const assignedLog = (task: Task, targetId: string): string =>
    say('assign.log', { type: task.taskType, member: mention(targetId) });

export const assigned = (task: Task, targetId: string): Reply => ({
    content: say('assign.done', {
        type: task.taskType,
        member: mention(targetId),
        deadline: dueFull(task.deadline),
    }),
});

export const removeRefusals = (targetId: string): Wording => ({
    TASK_NOT_FOUND: () => say('remove.notFound', { member: mention(targetId) }),
    TASK_IS_PERMANENT: ({ title }) => say('remove.permanent', { task: title }),
});

export const removedLog = (title: string, targetId: string): string =>
    say('remove.log', { task: title, member: mention(targetId) });

export const removed = (title: string, targetId: string): Reply => ({
    content: say('remove.done', { task: title, member: mention(targetId) }),
});

export interface BulkRequest {
    readonly roleName: string;
    readonly taskType: string;
    readonly taskName: string;
    readonly description: string;
}

export const bulkPicker = (operationId: string, { taskType, roleName }: BulkRequest) => ({
    content: say('bulk.pick', { type: taskType, role: roleName }),
    components: [
        new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
            new UserSelectMenuBuilder()
                .setCustomId(`bulkassign_select_${operationId}`)
                .setPlaceholder(say('bulk.menu'))
                .setMinValues(1)
                .setMaxValues(25),
        ),
    ],
    flags: 64,
});

export const bulkExpired = () => ({ content: say('bulk.expired'), components: [] });
export const bulkNotYours = () => ({ content: say('bulk.notYours'), components: [] });
export const bulkNonePicked = () => ({ content: say('bulk.nonePicked'), components: [] });

export const bulkAssignedDm = ({ taskType, roleName, taskName, description }: BulkRequest): string =>
    [
        say('bulk.dm', { type: taskType, role: roleName }),
        ...(taskName ? [say('bulk.dmName', { name: taskName })] : []),
        ...(description ? [say('task.description', { description })] : []),
        say('bulk.dmEnd'),
    ].join('\n');

export const bulkAssignedLog = ({ taskType, roleName }: BulkRequest, assignedIds: readonly string[]): string =>
    say('bulk.log', { type: taskType, role: roleName, members: assignedIds.map(mention).join(', ') });

export interface BulkFailure {
    readonly userId: string;
    readonly reason: string;
}

export const bulkResult = (
    assignedCount: number,
    failures: readonly BulkFailure[],
    undelivered: readonly string[] = [],
) => {
    let content = say('bulk.done', { count: assignedCount });
    if (undelivered.length > 0) {
        content += `\n${say('bulk.undelivered', { count: undelivered.length, members: undelivered.map(mention).join(', ') })}`;
    }
    if (failures.length > 0) {
        const skipped = failures.map(({ userId, reason }) =>
            say('bulk.failedItem', { member: mention(userId), reason }),
        );
        content += `\n\n${[say('bulk.failed', { count: failures.length }), ...skipped].join('\n')}`;
    }
    return { content, components: [] };
};
