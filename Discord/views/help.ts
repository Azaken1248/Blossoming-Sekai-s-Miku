import { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';

export const help = (extensionsPerTask: number) => ({
    embeds: [
        new EmbedBuilder()
            .setTitle(say('help.title'))
            .setColor(0x39c5bb)
            .setDescription(say('help.text'))
            .setTimestamp()
            .addFields(
                { name: say('help.tasks'), value: say('help.tasksValue'), inline: false },
                { name: say('help.members'), value: say('help.membersValue'), inline: false },
                { name: say('help.history'), value: say('help.historyValue'), inline: false },
                { name: say('help.features'), value: say('help.featuresValue'), inline: false },
                {
                    name: say('help.tips'),
                    value: say('help.tipsValue', { extensions: extensionsPerTask }),
                    inline: false,
                },
            ),
    ],
});
