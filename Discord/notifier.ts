import { crewRoleIdsOf, guildSettings } from '../Config/guildSettings.ts';
import { logger } from '../Runtime/logger.ts';
import { auditService } from '../Services/index.ts';
import { heldCrewRoles } from '../Utils/domain/roles.ts';
import { shouldDemote } from '../Utils/domain/strikes.ts';
import type { GuildPort, Payload, Sendable, UserPort } from './ports.ts';
import { demotionDm, demotionLog, logLine } from './views/notifier.ts';

export const channelOf = (guild: GuildPort, channelId: string): Sendable | undefined =>
    guild.channels.cache.get(channelId);

export const logAction = async (guild: GuildPort, content: string, executorUser: UserPort): Promise<void> => {
    const logChannelId = guildSettings.current().channels.log;
    const channel = channelOf(guild, logChannelId);
    if (channel) {
        const timestamp = new Date().toLocaleTimeString();
        await channel.send(logLine(timestamp, executorUser.username, content)).catch((err: unknown) => {
            logger.error({ event: 'log_channel.send_failed', channelId: logChannelId, err });
        });
    } else {
        logger.warn({ event: 'log_channel.missing', channelId: logChannelId });
    }
};

export const postForApproval = async (guild: GuildPort, payload: Payload): Promise<void> => {
    const channel = channelOf(guild, guildSettings.current().channels.approval);
    if (channel) await channel.send(payload);
};

export const notify = (guild: GuildPort, channelId: string | null | undefined, content: string): void => {
    if (!channelId) return;
    const channel = channelOf(guild, channelId);
    if (channel) void channel.send(content);
};

export const notifyLog = (guild: GuildPort, content: string): void => {
    notify(guild, guildSettings.current().channels.log, content);
};

export const checkDemotion = async (guild: GuildPort, discordId: string, currentStrikes: number): Promise<void> => {
    if (!shouldDemote(currentStrikes)) return;

    const member = await guild.members.fetch(discordId).catch(() => null);
    if (!member) return;

    const crewRoles = heldCrewRoles([...member.roles.cache.keys()], crewRoleIdsOf(guildSettings.current()));
    if (crewRoles.length === 0) return;

    const removed = await member.roles.remove(crewRoles).then(
        () => true,
        () => false,
    );
    if (removed) {
        await auditService.record({
            action: 'member.demoted',
            target: { discordId },
            change: { removedRoles: crewRoles, strikes: currentStrikes },
        });
    }
    await member.send(demotionDm).catch(() => {});
    notifyLog(guild, demotionLog(discordId));
};
