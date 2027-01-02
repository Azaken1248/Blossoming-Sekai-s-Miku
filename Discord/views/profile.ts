import { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import type { WaitingSince } from '../../Services/memberService.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Member, Task } from '../../Utils/domain/model.ts';
import type { StatusCounts } from '../../Utils/domain/taskGroups.ts';
import { formatStrikes, isNearLimit, shouldDemote } from '../../Utils/domain/strikes.ts';
import type { AvatarUser } from '../ports.ts';
import { clip, dueAt, EMBED_LIMITS, localDate, unix } from './format.ts';

export interface ProfileView {
    readonly member: Member;
    readonly counts: StatusCounts;
    readonly pending: readonly Task[];
    readonly recentCompleted: readonly Task[];
    readonly waiting: WaitingSince;
}

const avatar = (user: AvatarUser) => user.displayAvatarURL({ dynamic: true, size: 256 });

const titledList = (tasks: readonly Task[]) =>
    tasks.map((task) => say('profile.completedTask', { task: taskTitle(task), role: task.roleName })).join('\n');

export const mikuProfile = (miku: AvatarUser) => ({
    embeds: [
        new EmbedBuilder()
            .setTitle(say('miku.title'))
            .setColor(0x39c5bb)
            .setDescription(say('miku.text'))
            .setThumbnail(avatar(miku))
            .addFields(
                { name: say('miku.about'), value: say('miku.aboutValue'), inline: false },
                { name: say('miku.goal'), value: say('miku.goalValue'), inline: false },
                { name: say('miku.secret'), value: say('miku.secretValue'), inline: false },
            )
            .setFooter({ text: say('miku.footer') })
            .setTimestamp(),
    ],
});

export const PROFILE_REFUSALS = { MEMBER_NOT_FOUND: () => say('profile.notFound') };

export const deboardedProfile = (user: AvatarUser, { member, counts, recentCompleted }: ProfileView) => {
    const embed = new EmbedBuilder()
        .setTitle(clip(say('deboardedProfile.title', { farewell: member.deboardedMessage }), EMBED_LIMITS.title))
        .setThumbnail(avatar(user))
        .setColor(0xb9e2f0)
        .setDescription(say('deboardedProfile.text'))
        .addFields({
            name: say('deboardedProfile.date'),
            value: `<t:${String(unix(member.deboardedAt))}:F>`,
            inline: true,
        })
        .addFields({
            name: say('deboardedProfile.completed'),
            value: say('deboardedProfile.completedValue', { count: counts.completed }),
            inline: true,
        })
        .setFooter({
            text: say('deboardedProfile.footer', {
                joined: localDate(member.joinedAt),
                left: localDate(member.deboardedAt),
            }),
        })
        .setTimestamp();
    if (recentCompleted.length > 0) {
        embed.addFields({
            name: say('deboardedProfile.works'),
            value: titledList(recentCompleted.slice(0, 5)),
            inline: false,
        });
    }
    return { embeds: [embed] };
};

const profileColor = ({ member, pending, counts }: ProfileView, limit: number): number => {
    if (member.isOnHiatus) return 0xf9e2af;
    if (shouldDemote(member.strikes, limit)) return 0xf38ba8;
    if (isNearLimit(member.strikes, limit)) return 0xfab387;
    if (pending.length === 0 && counts.completed > 0) return 0xa6e3a1;
    return 0x89b4fa;
};

const activeTask = (task: Task, since: Date | undefined): string =>
    [
        say('profile.activeTask', { task: taskTitle(task), role: task.roleName, deadline: dueAt(task.deadline, 'R') }),
        ...(task.hasExtended ? [say('profile.extended')] : []),
        ...(since ? [say('profile.waiting', { since: dueAt(since, 'F') })] : []),
    ].join(' ');

const activeList = (pending: readonly Task[], waiting: WaitingSince): string => {
    const lines = pending
        .slice(0, 5)
        .map((task) => activeTask(task, waiting.get(task.id)))
        .join('\n');
    return lines + (pending.length > 5 ? `\n${say('profile.moreTasks', { count: pending.length - 5 })}` : '');
};

const profileHeader = (user: AvatarUser, view: ProfileView, limit: number) =>
    new EmbedBuilder()
        .setTitle(say('profile.title', { username: String(view.member.username) }))
        .setThumbnail(avatar(user))
        .setColor(profileColor(view, limit))
        .setFooter({ text: say('profile.footer', { date: localDate(view.member.joinedAt) }) })
        .setTimestamp()
        .addFields({
            name: say('field.status'),
            value: say(view.member.isOnHiatus ? 'profile.onHiatus' : 'profile.active'),
            inline: true,
        })
        .addFields({
            name: say('profile.strikes'),
            value: say('profile.strikesValue', { strikes: formatStrikes(view.member.strikes, limit) }),
            inline: true,
        })
        .addFields({
            name: say('profile.total'),
            value: say('profile.totalValue', { count: view.counts.total }),
            inline: true,
        });

export const memberProfile = (user: AvatarUser, view: ProfileView, crewRoles: readonly string[], limit: number) => {
    const { pending, counts, recentCompleted } = view;
    const embed = profileHeader(user, view, limit);
    if (crewRoles.length > 0) {
        embed.addFields({
            name: say('profile.crewRoles'),
            value: crewRoles.map((name) => say('profile.crewRole', { role: name })).join('\n'),
            inline: false,
        });
    }
    embed.addFields({
        name: say('profile.statistics'),
        value: say('profile.statisticsValue', {
            completed: counts.completed,
            pending: pending.length,
            late: counts.late,
        }),
        inline: false,
    });
    if (pending.length > 0)
        embed.addFields({ name: say('profile.activeTasks'), value: activeList(pending, view.waiting) });
    if (recentCompleted.length > 0) {
        embed.addFields({
            name: say('profile.completed'),
            value: titledList(recentCompleted.slice(0, 3)),
            inline: false,
        });
    }
    if (counts.late > 0) {
        embed.addFields({
            name: say('profile.warning'),
            value: say('profile.warningValue', { count: counts.late }),
            inline: false,
        });
    }
    return { embeds: [embed] };
};
