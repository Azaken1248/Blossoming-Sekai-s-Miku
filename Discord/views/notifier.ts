import { say } from '../../Config/lines.ts';
import { mention } from './format.ts';

export const logLine = (timestamp: string, username: string, content: string): string =>
    say('log.line', { time: timestamp, username, text: content });

export const demotionDm = (limit: number): string => say('strike.rolesRemoved', { limit });

const quietly = (content: string) => ({ content, allowedMentions: { parse: [] } });

export const rolesKeptRetrying = (discordId: string, limit: number) =>
    quietly(say('strike.rolesKeptRetrying', { member: mention(discordId), limit }));

export const rolesKeptNote = (): string => say('strike.rolesKept');

export const rolesKept = (discordId: string, limit: number) =>
    quietly(say('strike.limitReached', { member: mention(discordId), limit, advice: rolesKeptNote() }));

export const demotionLog = (discordId: string, limit: number): string =>
    say('strike.rolesRemovedLog', { member: mention(discordId), limit });
