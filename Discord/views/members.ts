import { say } from '../../Config/lines.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Task } from '../../Utils/domain/model.ts';
import { formatStrikes } from '../../Utils/domain/strikes.ts';
import { mention } from './format.ts';
import type { Reply } from './permissions.ts';
import { privately } from './private.ts';
import type { Wording } from './refusals.ts';

const standing = (targetId: string, strikes: number, limit: number) => ({
    member: mention(targetId),
    strikes: formatStrikes(strikes, limit),
});

export const restoredLog = (targetId: string): string => say('member.restoredLog', { member: mention(targetId) });

export const restored = (targetId: string, strikes: number, limit: number): Reply => ({
    content: say('member.restored', standing(targetId, strikes, limit)),
});

export const alreadyOnboarded = (targetId: string, strikes: number, limit: number): Reply =>
    privately({ content: say('member.alreadyOnboarded', standing(targetId, strikes, limit)) });

export const welcomedLog = (targetId: string): string => say('member.welcomedLog', { member: mention(targetId) });

export const welcomed = (targetId: string, strikes: number, limit: number): Reply => ({
    content: say('member.welcomed', standing(targetId, strikes, limit)),
});

export const deboardRefusals = (targetId: string): Wording => ({
    MEMBER_NOT_FOUND: () => say('member.notInDatabase'),
    MEMBER_ALREADY_DEBOARDED: () => say('member.alreadyDeboarded', { member: mention(targetId) }),
});

const TITLES_SHOWN = 5;

const closedTasks = (excused: readonly Task[]): string => {
    if (excused.length === 0) return '';
    const more = excused.length - TITLES_SHOWN;
    const tasks = excused
        .slice(0, TITLES_SHOWN)
        .map((task) => `**${taskTitle(task)}**`)
        .join(', ');
    return `\n${more > 0 ? say('member.tasksClosedMore', { tasks, count: more }) : say('member.tasksClosed', { tasks })}`;
};

export const deboardedLog = (targetId: string, excused: readonly Task[]): string =>
    say('member.deboardedLog', { member: mention(targetId) }) + closedTasks(excused);

export const deboarded = (targetId: string, statusMessage: string, excused: readonly Task[]): Reply => ({
    content: say('member.deboarded', { member: mention(targetId), farewell: statusMessage }) + closedTasks(excused),
});
