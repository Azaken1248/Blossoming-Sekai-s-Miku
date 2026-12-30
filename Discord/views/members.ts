import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Task } from '../../Utils/domain/model.ts';
import { formatStrikes } from '../../Utils/domain/strikes.ts';
import type { Reply } from './permissions.ts';
import { privately } from './private.ts';
import type { Wording } from './refusals.ts';

export const restoredLog = (targetId: string): string => `🌸 Re-onboarded <@${targetId}> - welcome back!`;

export const restored = (targetId: string, strikes: number, limit: number): Reply => ({
    content: `🌸 Welcome back to our SEKAI, <@${targetId}>! Your record has been restored~ ♪\nStrikes: **${formatStrikes(strikes, limit)}**`,
});

export const alreadyOnboarded = (targetId: string, strikes: number, limit: number): Reply =>
    privately({
        content: `✨ <@${targetId}> is already part of our SEKAI!\nStrikes: **${formatStrikes(strikes, limit)}**`,
    });

export const welcomedLog = (targetId: string): string => `🎉 Welcomed <@${targetId}> to our SEKAI!`;

export const welcomed = (targetId: string, strikes: number, limit: number): Reply => ({
    content: `🎉 Welcome to our SEKAI, <@${targetId}>! I'm so excited to create amazing things with you~ ♪\nStrikes: **${formatStrikes(strikes, limit)}**`,
});

export const deboardRefusals = (targetId: string): Wording => ({
    MEMBER_NOT_FOUND: () => 'User not found in the database.',
    MEMBER_ALREADY_DEBOARDED: () => `<@${targetId}> has already been deboarded.`,
});

const TITLES_SHOWN = 5;

const closedTasks = (excused: readonly Task[]): string => {
    if (excused.length === 0) return '';
    const more = excused.length - TITLES_SHOWN;
    const titles = excused.slice(0, TITLES_SHOWN).map((task) => `**${taskTitle(task)}**`);
    return `\n📋 Open tasks closed: ${titles.join(', ')}${more > 0 ? ` and ${String(more)} more` : ''}`;
};

export const deboardedLog = (targetId: string, excused: readonly Task[]): string =>
    `👋 <@${targetId}> has been deboarded. All their work remains in the SEKAI's memory.${closedTasks(excused)}`;

export const deboarded = (targetId: string, statusMessage: string, excused: readonly Task[]): Reply => ({
    content: `👋 <@${targetId}> has been safely deboarded. Their completed tasks will remain in our records as a memory of their time with us~ ✨\n✨ Status: ${statusMessage}${closedTasks(excused)}`,
});
