import { REST } from 'discord.js';
import { Agent, buildConnector } from 'undici';
import { requiredVariable } from '../Config/variables.ts';
import { logger } from '../Runtime/logger.ts';

export const CONNECT_TRIES = 5;
export const NEXT_TRY_MS = 600;

type Connector = buildConnector.connector;

export const persistent =
    (open: Connector): Connector =>
    (options, callback) => {
        let tries = 0;
        let failures = 0;
        let settled = false;
        let next: NodeJS.Timeout | undefined;

        const settle = (...result: Parameters<buildConnector.Callback>) => {
            settled = true;
            clearTimeout(next);
            callback(...result);
        };

        const attempt = () => {
            tries += 1;
            if (tries > 1) logger.warn({ event: 'discord.connect_slow', attempt: tries });
            if (tries < CONNECT_TRIES) next = setTimeout(attempt, NEXT_TRY_MS);
            open(options, (...result) => {
                const [error, socket] = result;
                if (error) failures += 1;
                if (settled) socket?.destroy();
                else if (!error || failures === CONNECT_TRIES) settle(...result);
            });
        };

        attempt();
    };

export const discordAgent = new Agent({ connect: persistent(buildConnector({})) });

export const discordRest = (): REST =>
    new REST({ version: '10', agent: discordAgent }).setToken(requiredVariable('BOT_TOKEN'));
