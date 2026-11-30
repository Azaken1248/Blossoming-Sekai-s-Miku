import { REST, Routes } from 'discord.js';
import { requiredVariable } from '../Config/variables.ts';
import { logger } from '../Runtime/logger.ts';
import { type CommandShape, sameCommands } from './commandSync.ts';
import { commandDefinitions } from './definitions.ts';

const clearGlobalCommands = async (rest: REST, applicationId: string): Promise<void> => {
    const route = Routes.applicationCommands(applicationId);
    const global = (await rest.get(route)) as readonly CommandShape[];
    if (global.length === 0) return;
    await rest.put(route, { body: [] });
    logger.info({ event: 'commands.global_cleared', count: global.length });
};

export const registerCommands = async (applicationId: string, guildId: string): Promise<void> => {
    const rest = new REST({ version: '10' }).setToken(requiredVariable('BOT_TOKEN'));
    try {
        await clearGlobalCommands(rest, applicationId);
        const route = Routes.applicationGuildCommands(applicationId, guildId);
        const body = commandDefinitions();
        if (sameCommands((await rest.get(route)) as readonly CommandShape[], body as readonly CommandShape[])) {
            logger.info({ event: 'commands.unchanged', count: body.length });
            return;
        }
        await rest.put(route, { body });
        logger.info({ event: 'commands.registered', count: body.length });
    } catch (err) {
        logger.error({ event: 'commands.register_failed', err });
    }
};
