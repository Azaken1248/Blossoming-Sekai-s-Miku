import { hostname } from 'node:os';
import { readVariable } from '../../Config/variables.ts';

const DISCORD_API = 'https://discord.com/api/v10';
export const ALERT_TIMEOUT_MS = 5000;
export const MAX_ALERT_LENGTH = 1900;

export const readAlertConfig = (env) => ({
    botToken: readVariable('BOT_TOKEN', env) ?? null,
    userIds: readVariable('DEV_USER_IDS', env),
});

export const alertText = (job, error, host = hostname()) => {
    const text = `Miku ${job} on ${host} failed.\n${error.name}: ${error.message}`;
    return text.length > MAX_ALERT_LENGTH ? `${text.slice(0, MAX_ALERT_LENGTH - 1)}…` : text;
};

const postJson = async (fetch, botToken, route, body) => {
    const response = await fetch(`${DISCORD_API}${route}`, {
        method: 'POST',
        headers: { Authorization: `Bot ${botToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`Discord answered ${response.status}`);
    }
    return response.json();
};

export const sendAlerts = async ({ botToken, userIds }, content, fetch = globalThis.fetch) => {
    const results = [];
    for (const userId of userIds) {
        try {
            const channel = await postJson(fetch, botToken, '/users/@me/channels', { recipient_id: userId });
            await postJson(fetch, botToken, `/channels/${channel.id}/messages`, {
                content,
                allowed_mentions: { parse: [] },
            });
            results.push({ userId, sent: true });
        } catch (error) {
            results.push({ userId, sent: false, reason: error.message });
        }
    }
    return results;
};

export const alertDevelopers =
    (job, env, log = console, fetch = globalThis.fetch) =>
    async (error) => {
        const config = readAlertConfig(env);
        if (config.userIds.length === 0 || !config.botToken) {
            log.error('No alert sent: DEV_USER_IDS or BOT_TOKEN is not set');
            return [];
        }
        const results = await sendAlerts(config, alertText(job, error), fetch);
        for (const { userId, sent, reason } of results) {
            if (sent) {
                log.info(`Alert sent to ${userId}`);
            } else {
                log.error(`Alert to ${userId} failed: ${reason}`);
            }
        }
        return results;
    };
