import { currentLimits } from '../../Config/guildSettings.ts';
import { guarded } from '../guard.ts';
import type { CommandInteraction } from '../ports.ts';
import { help } from '../views/help.ts';
import { checking, ping, uptime } from '../views/status.ts';

export const handleHelp = (interaction: CommandInteraction) =>
    guarded(interaction, 'help', () => Promise.resolve(help(currentLimits().extensionsPerTask)));

export const handlePing = async (interaction: CommandInteraction) => {
    await interaction.deferReply();
    const sent = await interaction.editReply(checking());
    return interaction.editReply(ping(sent.createdTimestamp - interaction.createdTimestamp));
};

export const handleUptime = (interaction: CommandInteraction) =>
    guarded(interaction, 'uptime', () => Promise.resolve(uptime(interaction.client.uptime)));
