import { guildSettings } from '../Config/guildSettings.ts';
import { logger } from '../Runtime/logger.ts';
import { requestCardService } from '../Services/index.ts';
import type { OpenedRequest, TaskRequest } from '../Services/requestCardService.ts';
import { postForApproval, resolveChannel } from './notifier.ts';
import type { GuildPort, Payload } from './ports.ts';

const UNKNOWN_MESSAGE = 10008;

export type Asked = 'sent' | 'waiting' | 'unreachable';

const approvalChannel = (guild: GuildPort) => resolveChannel(guild, guildSettings.current().channels.approval);

const hasCard = async (guild: GuildPort, request: TaskRequest): Promise<boolean> => {
    if (!request.messageId) return requestCardService.isBeingPosted(request);
    const channel = await approvalChannel(guild);
    if (!channel) return false;
    try {
        await channel.messages.fetch({ message: request.messageId, force: true });
        return true;
    } catch (error) {
        return (error as { readonly code?: unknown }).code !== UNKNOWN_MESSAGE;
    }
};

export const sendCard = async (guild: GuildPort, opened: OpenedRequest, card: Payload): Promise<Asked> => {
    if (!opened.created && (await hasCard(guild, opened.request))) return 'waiting';
    const posted = await postForApproval(guild, card);
    if (!posted) {
        await requestCardService.notPosted(opened);
        return 'unreachable';
    }
    await requestCardService.posted(opened.request, posted.id);
    return 'sent';
};

export const closeCards = async (
    guild: GuildPort,
    requests: readonly TaskRequest[],
    content: string,
): Promise<void> => {
    const cards = requests.flatMap(({ messageId }) => messageId ?? []);
    if (cards.length === 0) return;
    const channel = await approvalChannel(guild);
    for (const messageId of cards) {
        await channel?.messages.edit(messageId, { content, components: [] }).catch((err: unknown) => {
            logger.warn({ event: 'card.close_failed', messageId, err });
        });
    }
};
