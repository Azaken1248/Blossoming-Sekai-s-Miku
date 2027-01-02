import type { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';

export const unix = (date: Date | null): number => Math.round(Number(date) / 1000);

export const mention = (discordId: string): string => `<@${discordId}>`;

export const pausedDeadline = (): string => say('task.paused');

export const dueAt = (deadline: Date | null, style: 'F' | 'R'): string =>
    deadline ? `<t:${String(unix(deadline))}:${style}>` : pausedDeadline();

export const dueFull = (deadline: Date | null): string =>
    deadline ? `${dueAt(deadline, 'F')} (${dueAt(deadline, 'R')})` : pausedDeadline();

export const localDate = (date: Date | null): string => new Date(Number(date)).toLocaleDateString();

export const EMBED_LIMITS = {
    title: 256,
    fieldValue: 1024,
    fields: 25,
    characters: 6000,
    embedsPerMessage: 10,
} as const;

export const FIELD_LIMIT = EMBED_LIMITS.fieldValue;

export const clip = (text: string, limit: number): string =>
    text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;

export const chunkLines = (lines: readonly string[], limit: number = FIELD_LIMIT): string[] => {
    const chunks: string[] = [];
    let current = '';
    for (const line of lines) {
        const next = `${clip(line, limit - 1)}\n`;
        if (current !== '' && current.length + next.length > limit) {
            chunks.push(current);
            current = '';
        }
        current += next;
    }
    if (current) chunks.push(current);
    return chunks;
};

export const listWithin = (lines: readonly string[], limit: number): string => {
    const shown: string[] = [];
    let length = 0;
    for (const line of lines) {
        length += line.length + 1;
        if (length > limit) break;
        shown.push(line);
    }
    const hidden = lines.length - shown.length;
    return [...shown, ...(hidden > 0 ? [say('list.more', { count: hidden })] : [])].join('\n');
};

export interface Field {
    readonly name: string;
    readonly value: string;
    readonly inline?: boolean;
}

export const listFields = (name: string, lines: readonly string[]): Field[] =>
    chunkLines(lines).map((value, index) => ({ name: index === 0 ? name : say('list.continued', { name }), value }));

const embedLength = ({ data }: EmbedBuilder): number =>
    (data.title?.length ?? 0) +
    (data.description?.length ?? 0) +
    (data.footer?.text.length ?? 0) +
    (data.author?.name.length ?? 0) +
    (data.fields ?? []).reduce((sum, field) => sum + field.name.length + field.value.length, 0);

const fieldLength = (field: Field): number => field.name.length + field.value.length;

export const spreadFields = (frame: () => EmbedBuilder, fields: readonly Field[]): EmbedBuilder[] => {
    const embeds = [frame()];
    for (const field of fields) {
        let current = embeds[embeds.length - 1] as EmbedBuilder;
        const full =
            (current.data.fields?.length ?? 0) >= EMBED_LIMITS.fields ||
            embedLength(current) + fieldLength(field) > EMBED_LIMITS.characters;
        if (full) {
            current = frame();
            embeds.push(current);
        }
        current.addFields({ name: field.name, value: field.value, inline: field.inline ?? false });
    }
    return embeds;
};

export type EmbedMessage = {
    readonly embeds: EmbedBuilder[];
};

export const intoMessages = (embeds: readonly EmbedBuilder[]): EmbedMessage[] => {
    const messages: EmbedMessage[] = [];
    let size = 0;
    for (const embed of embeds) {
        const current = messages.at(-1);
        const length = embedLength(embed);
        if (
            current &&
            current.embeds.length < EMBED_LIMITS.embedsPerMessage &&
            size + length <= EMBED_LIMITS.characters
        ) {
            current.embeds.push(embed);
            size += length;
        } else {
            messages.push({ embeds: [embed] });
            size = length;
        }
    }
    return messages;
};

export const paged = (frame: () => EmbedBuilder, fields: readonly Field[]): EmbedMessage[] =>
    intoMessages(spreadFields(frame, fields));
