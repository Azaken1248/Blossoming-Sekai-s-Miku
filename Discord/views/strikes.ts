import { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import type { StrikePage, StrikeResult } from '../../Services/strikeService.ts';
import { formatStrikes } from '../../Utils/domain/strikes.ts';
import { listFields, mention } from './format.ts';
import { rolesKeptNote } from './notifier.ts';
import type { Reply } from './permissions.ts';
import { privately } from './private.ts';
import type { Wording } from './refusals.ts';

export const strikeRefusals = (targetId: string): Wording => ({
    MEMBER_NOT_FOUND: () => say('strike.notOnboarded', { member: mention(targetId) }),
});

export const strikeAddedLog = (targetId: string, reason: string | null): string =>
    say('strike.addedLog', { member: mention(targetId), reason: String(reason) });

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
    const member = mention(targetId);
    const outcome = changed
        ? say('strike.added', { member, reason: String(reason), strikes: formatStrikes(strikes, limit) })
        : say('strike.atLimit', { member, limit });
    const kept = failed ? `\n${say('strike.addedRolesKept', { advice: rolesKeptNote() })}` : '';
    const undelivered = dmFailed ? `\n${say('strike.dmFailed', { member })}` : '';
    const reply = { content: `${outcome}${kept}${undelivered}` };
    return changed ? reply : privately(reply);
};

export const strikeRemovedLog = (targetId: string): string => say('strike.removedLog', { member: mention(targetId) });

export const strikeRemoved = (targetId: string, { strikes, changed }: StrikeResult, limit: number): Reply => {
    const member = mention(targetId);
    return changed
        ? { content: say('strike.removed', { member, strikes: formatStrikes(strikes, limit) }) }
        : privately({ content: say('strike.none', { member }) });
};

export const unknownStrikeAction = () => privately({ content: say('strike.unknownAction') });

export const noStrikes = () => ({ content: say('strike.listEmpty') });

export const STRIKES_PAGER = 'strikes';

export const strikePage = ({ members, page, totalPages, total }: StrikePage) =>
    new EmbedBuilder()
        .setTitle(say('strike.listTitle'))
        .setColor(0xff6b6b)
        .setDescription(say('strike.listText'))
        .setFooter({ text: say('strike.listFooter', { page: page + 1, pages: totalPages, total }) })
        .setTimestamp()
        .addFields(
            listFields(
                say('strike.listMembers'),
                members.map(({ discordId, strikes }) =>
                    say('strike.listMember', { member: mention(discordId), count: strikes }),
                ),
            ),
        );
