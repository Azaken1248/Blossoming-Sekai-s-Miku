import { EmbedBuilder } from 'discord.js';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Task } from '../../Utils/domain/model.ts';
import type { AvatarUser } from '../ports.ts';
import { listFields, PAUSED_DEADLINE } from './format.ts';
import { privately } from './private.ts';

export interface FreeMemberView {
    readonly discordId: string;
    readonly isOnHiatus: boolean;
    readonly lastTask: Task | null;
}

export interface AvailabilityView extends FreeMemberView {
    readonly isFree: boolean;
    readonly activeTask: Task | null;
}

const floorUnix = (date: Date | null): string => String(Math.floor(Number(date) / 1000));

const statusLine = ({ isFree, isOnHiatus }: AvailabilityView): string =>
    `${isFree ? '✨' : '🔥'} Current Status: ${isFree ? '**FREE**' : '**BUSY**'}${isOnHiatus ? ` (On Hiatus 🏝️)` : ''}`;

const workField = ({ isOnHiatus, activeTask }: AvailabilityView) =>
    activeTask
        ? {
              name: 'Current Task',
              value: `**${taskTitle(activeTask)}**
Role: ${activeTask.roleName}
Deadline: ${activeTask.deadline ? `<t:${floorUnix(activeTask.deadline)}:R>` : PAUSED_DEADLINE}`,
              inline: false,
          }
        : {
              name: 'Ready for work?',
              value: isOnHiatus ? 'Checking in on hiatus! Take your time~' : 'Ready to take on a new challenge! ♪',
              inline: false,
          };

const lastTaskField = ({ lastTask }: AvailabilityView) => {
    if (!lastTask) return { name: 'History', value: 'No completed tasks yet. A fresh start!', inline: false };
    const whenLine = lastTask.completedAt
        ? `Completed: <t:${floorUnix(lastTask.completedAt)}:d>`
        : `Was due: <t:${floorUnix(lastTask.deadline)}:d>`;
    return { name: 'Last Completed Task', value: `**${taskTitle(lastTask)}**\n${whenLine}`, inline: false };
};

export const memberAvailability = (user: AvatarUser, status: AvailabilityView) => {
    const embed = new EmbedBuilder()
        .setTitle(`🎵 Availability Check: ${user.username}`)
        .setColor(status.isFree ? 0x39c5bb : 0xff5555)
        .setThumbnail(user.displayAvatarURL({ dynamic: true }))
        .setTimestamp()
        .setDescription(statusLine(status));
    embed.addFields(workField(status), lastTaskField(status));
    embed.setFooter({ text: status.isFree ? "Let's assign something fun! 💫" : 'Gambare! You can do it! ♪' });
    return { embeds: [embed] };
};

export const EVERYONE_BUSY = {
    content: 'Everyone seems to be busy with their tasks right now! Just like hard-working idols! ♪',
};

const freeLine = ({ discordId, lastTask }: FreeMemberView): string =>
    `• <@${discordId}> - ${lastTask ? `Last: *${taskTitle(lastTask)}*` : 'No prior tasks'}`;

const freeFrame = () =>
    new EmbedBuilder()
        .setTitle('🎵 Available Users')
        .setColor(0x39c5bb)
        .setDescription('Here are the users with no active tasks~ Time to make some music! 🎤')
        .setTimestamp();

export const FREE_PAGE_SIZE = 20;
export const FREE_PAGER = 'checkfree';

export interface FreePage {
    readonly rows: readonly FreeMemberView[];
    readonly page: number;
    readonly totalPages: number;
    readonly total: number;
}

export const freePage = ({ rows, page, totalPages, total }: FreePage) => {
    const active = rows.filter(({ isOnHiatus }) => !isOnHiatus).map(freeLine);
    const onHiatus = rows.filter(({ isOnHiatus }) => isOnHiatus).map(freeLine);
    return freeFrame()
        .setFooter({
            text: `Page ${String(page + 1)}/${String(totalPages)} | ${String(total)} free member(s) | Let's create something amazing together! 💫`,
        })
        .addFields(
            ...(active.length === 0 ? [] : listFields('✨ Ready for Assignment', active)),
            ...(onHiatus.length === 0 ? [] : listFields('🏝️ On Hiatus (Free)', onHiatus)),
        );
};

export const notFound = (targetId: string) =>
    privately({
        content: `I couldn't find any profile for <@${targetId}>. Maybe they haven't joined the team yet?`,
    });

export const deboarded = (targetId: string) =>
    privately({
        content: `<@${targetId}> has been deboarded, so they can't get new tasks. \`/onboard\` brings them back~`,
    });

export const AVAILABILITY_FAILED = privately({
    content: 'O-Oh no! Something went wrong while checking for available users... 😢',
});
