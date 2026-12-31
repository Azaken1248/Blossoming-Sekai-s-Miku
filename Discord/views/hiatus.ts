import { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import type { UserPort } from '../ports.ts';
import { mention } from './format.ts';
import type { Reply } from './permissions.ts';
import { privately } from './private.ts';
import type { Wording } from './refusals.ts';
import { decisionRow } from './submission.ts';

export const reasonMissing = () => privately({ content: say('hiatus.reasonMissing') });

export const grantedLog = (targetId: string, authorId: string, pausedCount: number): string =>
    say('hiatus.grantedLog', { member: mention(targetId), author: mention(authorId), count: pausedCount });

export const grantedNotice = (targetId: string): string => say('hiatus.grantedNotice', { member: mention(targetId) });

export const granted = (targetId: string, pausedCount: number): Reply => ({
    content: say('hiatus.granted', { member: mention(targetId), count: pausedCount }),
});

const FOOTER_CHANNEL = /Channel: (\d+)/;

export const hiatusReview = (target: UserPort, reason: string, requestId: string) => {
    const embed = new EmbedBuilder()
        .setTitle(say('hiatus.cardTitle'))
        .setColor(0x39c5bb)
        .setDescription(say('hiatus.cardText', { member: mention(target.id) }))
        .addFields(
            { name: say('field.user'), value: mention(target.id), inline: true },
            { name: say('field.username'), value: target.tag, inline: true },
            { name: say('field.reason'), value: reason, inline: false },
        )
        .setTimestamp();
    return { embeds: [embed], components: [decisionRow('hiatus', requestId)] };
};

export const requestChannelOf = (footerText: string | undefined): string | undefined =>
    footerText?.match(FOOTER_CHANNEL)?.[1];

export const requested = () => ({ content: say('hiatus.sent') });

export const endRefusals = (targetId: string): Wording => ({
    MEMBER_NOT_FOUND: () => say('hiatus.notFound'),
    NOT_ON_HIATUS: () => say('hiatus.notOnHiatus', { member: mention(targetId) }),
});

export const endedLog = (targetId: string, restored: number, skipped: number): string => {
    const member = mention(targetId);
    if (skipped > 0) return say('hiatus.endedSkippedLog', { member, count: restored, skipped });
    return restored > 0
        ? say('hiatus.endedRestoredLog', { member, count: restored })
        : say('hiatus.endedLog', { member });
};

export const ended = (targetId: string, restored: number, skipped: readonly string[]): Reply => {
    let content = say('hiatus.ended', { member: mention(targetId) });
    if (restored === 0 && skipped.length === 0) return { content };
    content += `\n${say('hiatus.endedRestarted', { count: restored })}`;
    if (skipped.length > 0) {
        const items = skipped.map((task) => say('hiatus.endedSkippedItem', { task }));
        content += `\n\n${[say('hiatus.endedSkipped'), ...items].join('\n')}`;
    }
    return { content };
};
