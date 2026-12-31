import { EmbedBuilder } from 'discord.js';
import type { StrikePage, StrikeResult } from '../../Services/strikeService.ts';
import { formatStrikes } from '../../Utils/domain/strikes.ts';
import { listFields } from './format.ts';
import { rolesKeptNote } from './notifier.ts';
import type { Reply } from './permissions.ts';
import { privately } from './private.ts';
import type { Wording } from './refusals.ts';

export const strikeRefusals = (targetId: string): Wording => ({
    MEMBER_NOT_FOUND: () =>
        `❌ <@${targetId}> isn't onboarded yet, so their strikes can't change. An owner can add them with \`/onboard\`~`,
});

export const strikeAddedLog = (targetId: string, reason: string | null): string =>
    `⚡ Added strike to <@${targetId}>. Reason: ${String(reason)}`;

interface RolesOutcome {
    readonly dmFailed: boolean;
    readonly failed: boolean;
}

export const strikeAdded = (
    targetId: string,
    reason: string | null,
    { strikes, changed }: StrikeResult,
    { dmFailed, failed }: RolesOutcome,
    limit: number,
): Reply => {
    const outcome = changed
        ? `⛔ Strike added to <@${targetId}>.\nReason: **${String(reason)}**\nTotal: **${formatStrikes(strikes, limit)}**`
        : `ℹ️ <@${targetId}> is already at the maximum of ${String(limit)} strikes, so nothing was added.`;
    const kept = failed ? `\n⚠️ ${rolesKeptNote}` : '';
    const undelivered = dmFailed ? `\n📭 I couldn't DM <@${targetId}> about losing their crew roles.` : '';
    const reply = { content: `${outcome}${kept}${undelivered}` };
    return changed ? reply : privately(reply);
};

export const strikeRemovedLog = (targetId: string): string =>
    `✨ Removed strike from <@${targetId}> - Great improvement!`;

export const strikeRemoved = (targetId: string, { strikes, changed }: StrikeResult, limit: number): Reply =>
    changed
        ? { content: `✅ Strike removed for <@${targetId}>.\nTotal: **${formatStrikes(strikes, limit)}**` }
        : privately({ content: `ℹ️ <@${targetId}> has no strikes, so there was nothing to remove.` });

export const UNKNOWN_STRIKE_ACTION = privately({
    content: '⚠️ Unknown strike action. Use `add`, `remove` or `list`.',
});

export const NO_STRIKES = {
    content: '✨ Wonderful news! No one currently has any strikes. Everyone is doing amazing work! ♪',
};

const strikeFrame = () =>
    new EmbedBuilder()
        .setTitle('⚠️ active Strikes List')
        .setColor(0xff6b6b)
        .setDescription(`Here is the list of users with active strikes.\nLet's do our best to clear them!`)
        .setFooter({ text: 'Keep doing your best everyone! ♪' })
        .setTimestamp();

export const STRIKES_PAGER = 'strikes';

export const strikePage = ({ members, page, totalPages, total }: StrikePage) =>
    strikeFrame()
        .setFooter({
            text: `Page ${String(page + 1)}/${String(totalPages)} | ${String(total)} member(s) with strikes | Keep doing your best everyone! ♪`,
        })
        .addFields(
            listFields(
                'Members',
                members.map((member) => `• <@${member.discordId}>: **${String(member.strikes)}** strike(s)`),
            ),
        );
