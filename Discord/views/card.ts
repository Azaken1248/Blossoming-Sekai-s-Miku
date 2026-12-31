import { AttachmentBuilder, EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import type { Member } from '../../Utils/domain/model.ts';
import type { AvatarUser } from '../ports.ts';
import { localDate } from './format.ts';
import { privately } from './private.ts';

export const deboardedCard = (user: AvatarUser, member: Member) => ({
    embeds: [
        new EmbedBuilder()
            .setTitle(say('deboardedProfile.title', { farewell: member.deboardedMessage }))
            .setColor(0xb9e2f0)
            .setDescription(say('card.deboardedText'))
            .setThumbnail(user.displayAvatarURL({ dynamic: true, size: 256 }))
            .setFooter({ text: say('card.deboardedFooter', { date: localDate(member.deboardedAt) }) })
            .setTimestamp(),
    ],
});

export const memberCard = (user: AvatarUser, image: Buffer) => ({
    embeds: [
        new EmbedBuilder()
            .setTitle(say('card.title', { username: user.username }))
            .setColor(0x39c5bb)
            .setImage('attachment://card.png')
            .setFooter({ text: say('card.footer', { id: user.id }) })
            .setTimestamp(),
    ],
    files: [new AttachmentBuilder(image, { name: 'card.png' })],
});

export const cardNotFound = () => privately({ content: say('card.notFound') });
export const cardFailed = () => privately({ content: say('card.failed') });
