import { crewRoleIdsOf, currentLimits, guildSettings } from '../Config/guildSettings.ts';
import { logger } from '../Runtime/logger.ts';
import { auditService } from '../Services/index.ts';
import { heldCrewRoles } from '../Utils/domain/roles.ts';
import { shouldDemote } from '../Utils/domain/strikes.ts';
import type { ChannelPort, GuildPort, Payload, Sendable, UserPort } from './ports.ts';
import { demotionDm, demotionLog, logLine } from './views/notifier.ts';

export const resolveChannel = async (guild: GuildPort, channelId: string): Promise<ChannelPort | null> => {
    const cached = guild.channels.cache.get(channelId);
    if (cached) return cached;
    try {
        return await guild.channels.fetch(channelId);
    } catch (err) {
        logger.warn({ event: 'channel.unreachable', channelId, err });
        return null;
    }
};

const deliver = async (
    guild: GuildPort,
    channelId: string,
    payload: Payload,
): Promise<{ readonly id: string } | null> => {
    const channel = await resolveChannel(guild, channelId);
    if (!channel) return null;
    try {
        return await channel.send(payload);
    } catch (err) {
        logger.error({ event: 'channel.send_failed', channelId, err });
        return null;
    }
};

export const directMessage = async (member: Sendable & { readonly id: string }, payload: Payload): Promise<boolean> => {
    try {
        await member.send(payload);
        return true;
    } catch (err) {
        logger.warn({ event: 'dm.failed', memberId: member.id, err });
        return false;
    }
};

export const logAction = async (guild: GuildPort, content: string, executorUser: UserPort): Promise<void> => {
    const timestamp = new Date().toLocaleTimeString();
    await deliver(guild, guildSettings.current().channels.log, logLine(timestamp, executorUser.username, content));
};

export const postForApproval = (guild: GuildPort, payload: Payload): Promise<{ readonly id: string } | null> =>
    deliver(guild, guildSettings.current().channels.approval, payload);

export const notify = async (
    guild: GuildPort,
    channelId: string | null | undefined,
    payload: Payload,
): Promise<void> => {
    if (channelId) await deliver(guild, channelId, payload);
};

export const notifyLog = (guild: GuildPort, payload: Payload): Promise<void> =>
    notify(guild, guildSettings.current().channels.log, payload);

export interface Demotion {
    readonly dmFailed: boolean;
    readonly failed: boolean;
}

const KEPT: Demotion = { dmFailed: false, failed: false };
const FAILED: Demotion = { dmFailed: false, failed: true };

const UNKNOWN_MEMBER = 10_007;

const hasLeft = (err: unknown): boolean => (err as { code?: unknown }).code === UNKNOWN_MEMBER;

export const checkDemotion = async (guild: GuildPort, discordId: string, currentStrikes: number): Promise<Demotion> => {
    const { strikes: limit } = currentLimits();
    if (!shouldDemote(currentStrikes, limit)) return KEPT;

    let member;
    try {
        member = await guild.members.fetch(discordId);
    } catch (err) {
        if (hasLeft(err)) return KEPT;
        logger.warn({ event: 'demotion.failed', memberId: discordId, err });
        return FAILED;
    }

    const crewRoles = heldCrewRoles([...member.roles.cache.keys()], crewRoleIdsOf(guildSettings.current()));
    if (crewRoles.length === 0) return KEPT;

    const removed = await member.roles.remove(crewRoles).then(
        () => true,
        (err: unknown) => {
            logger.warn({ event: 'demotion.failed', memberId: discordId, err });
            return false;
        },
    );
    if (!removed) return FAILED;
    await auditService.record({
        action: 'member.demoted',
        target: { discordId },
        change: { removedRoles: crewRoles, strikes: currentStrikes },
    });
    const delivered = await directMessage(member, demotionDm(limit));
    await notifyLog(guild, demotionLog(discordId, limit));
    return { dmFailed: !delivered, failed: false };
};
