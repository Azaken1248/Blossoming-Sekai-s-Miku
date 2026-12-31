import { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Task } from '../../Utils/domain/model.ts';
import type { AvatarUser } from '../ports.ts';
import { listFields, mention, pausedDeadline } from './format.ts';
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

const statusLine = ({ isFree, isOnHiatus }: AvailabilityView): string => {
    const status = say(isFree ? 'free.statusFree' : 'free.statusBusy');
    return isOnHiatus ? `${status} ${say('free.statusHiatus')}` : status;
};

const workField = ({ isOnHiatus, activeTask }: AvailabilityView) =>
    activeTask
        ? {
              name: say('free.currentTask'),
              value: say('free.currentTaskValue', {
                  task: taskTitle(activeTask),
                  role: activeTask.roleName,
                  deadline: activeTask.deadline ? `<t:${floorUnix(activeTask.deadline)}:R>` : pausedDeadline(),
              }),
              inline: false,
          }
        : {
              name: say('free.ready'),
              value: say(isOnHiatus ? 'free.readyHiatus' : 'free.readyValue'),
              inline: false,
          };

const lastTaskField = ({ lastTask }: AvailabilityView) => {
    if (!lastTask) return { name: say('free.history'), value: say('free.historyNone'), inline: false };
    const { completedAt, deadline } = lastTask;
    const value = say(completedAt ? 'free.lastCompleted' : 'free.lastDue', {
        task: taskTitle(lastTask),
        date: `<t:${floorUnix(completedAt ?? deadline)}:d>`,
    });
    return { name: say('free.lastTask'), value, inline: false };
};

export const memberAvailability = (user: AvatarUser, status: AvailabilityView) => {
    const embed = new EmbedBuilder()
        .setTitle(say('free.title', { username: user.username }))
        .setColor(status.isFree ? 0x39c5bb : 0xff5555)
        .setThumbnail(user.displayAvatarURL({ dynamic: true }))
        .setTimestamp()
        .setDescription(statusLine(status));
    embed.addFields(workField(status), lastTaskField(status));
    embed.setFooter({ text: say(status.isFree ? 'free.footerFree' : 'free.footerBusy') });
    return { embeds: [embed] };
};

export const everyoneBusy = () => ({ content: say('free.nobody') });

const freeLine = ({ discordId, lastTask }: FreeMemberView): string =>
    lastTask
        ? say('free.listLast', { member: mention(discordId), task: taskTitle(lastTask) })
        : say('free.listNoLast', { member: mention(discordId) });

const freeFrame = () =>
    new EmbedBuilder()
        .setTitle(say('free.listTitle'))
        .setColor(0x39c5bb)
        .setDescription(say('free.listText'))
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
            text: say('free.listFooter', { page: page + 1, pages: totalPages, total }),
        })
        .addFields(
            ...(active.length === 0 ? [] : listFields(say('free.listReady'), active)),
            ...(onHiatus.length === 0 ? [] : listFields(say('free.listHiatus'), onHiatus)),
        );
};

export const notFound = (targetId: string) =>
    privately({ content: say('free.notFound', { member: mention(targetId) }) });

export const deboarded = (targetId: string) =>
    privately({ content: say('free.deboarded', { member: mention(targetId) }) });

export const availabilityFailed = () => privately({ content: say('free.failed') });
