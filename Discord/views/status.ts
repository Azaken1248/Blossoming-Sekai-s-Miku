import { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';

export const checking = (): string => say('ping.checking');

const speed = (latency: number): string => {
    if (latency < 200) return say('ping.fast');
    return say(latency < 400 ? 'ping.good' : 'ping.slow');
};

export const ping = (latency: number) => ({
    embeds: [
        new EmbedBuilder()
            .setTitle(say('ping.title'))
            .setColor(0x39c5bb)
            .setDescription(say('ping.text'))
            .addFields(
                { name: say('ping.time'), value: say('ping.timeValue', { ms: latency }), inline: true },
                { name: say('field.status'), value: speed(latency), inline: true },
            )
            .setFooter({ text: say('ping.footer') })
            .setTimestamp(),
    ],
});

export const uptime = (uptimeMs: number) => {
    const totalSeconds = Math.floor(uptimeMs / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor(totalSeconds / 3600) % 24;
    const minutes = Math.floor(totalSeconds / 60) % 60;
    return {
        embeds: [
            new EmbedBuilder()
                .setTitle(say('uptime.title'))
                .setColor(0x39c5bb)
                .setDescription(say('uptime.text'))
                .addFields(
                    {
                        name: say('uptime.time'),
                        value: say('uptime.timeValue', { days, hours, minutes }),
                        inline: false,
                    },
                    { name: say('field.status'), value: say('uptime.status'), inline: false },
                )
                .setFooter({ text: say('uptime.footer') })
                .setTimestamp(),
        ],
    };
};
