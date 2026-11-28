import { REST, Routes } from 'discord.js';
import { guildSettings, rulesOf } from '../Config/guildSettings.ts';
import { requiredVariable } from '../Config/variables.ts';
import { commandDefinitions } from './definitions.ts';

export const registerCommands = async (applicationId: string): Promise<void> => {
    const rest = new REST({ version: '10' }).setToken(requiredVariable('BOT_TOKEN'));
    try {
        console.log('[STARTUP] Registering slash commands...');
        await rest.put(Routes.applicationCommands(applicationId), {
            body: commandDefinitions(rulesOf(guildSettings.current())),
        });
        console.log('[STARTUP] ✅ Slash Commands Registered\n');
    } catch (e) {
        console.error('[STARTUP] ❌ Error registering commands:', e);
    }
};
