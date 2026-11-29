import { REST, Routes } from 'discord.js';
import { guildSettings, rulesOf } from '../Config/guildSettings.ts';
import { requiredVariable } from '../Config/variables.ts';
import { logger } from '../Runtime/logger.ts';
import { commandDefinitions } from './definitions.ts';

export const registerCommands = async (applicationId: string): Promise<void> => {
    const rest = new REST({ version: '10' }).setToken(requiredVariable('BOT_TOKEN'));
    try {
        const body = commandDefinitions(rulesOf(guildSettings.current()));
        await rest.put(Routes.applicationCommands(applicationId), { body });
        logger.info({ event: 'commands.registered', count: body.length });
    } catch (err) {
        logger.error({ event: 'commands.register_failed', err });
    }
};
