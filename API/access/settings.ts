import { readVariable } from '../../Config/variables.ts';
import type { ReadMode } from '../../Utils/domain/access.ts';
import { DAY } from '../../Utils/domain/durations.ts';

export const DEFAULT_FRONTEND = 'https://sekai.azaken.com';

export interface LoginSettings {
    readonly clientId: string;
    readonly clientSecret: string;
    readonly sessionSecret: string;
    readonly callbackUrl: string;
    readonly frontendUrl: string;
    readonly sessionMs: number;
    readonly secureCookie: boolean;
}

const withoutSlash = (url: string) => url.replace(/\/+$/, '');

export const frontendUrl = (): string => withoutSlash(readVariable('FRONTEND_URL') ?? DEFAULT_FRONTEND);

export const readMode = (): ReadMode => readVariable('READ_ACCESS');

export const loginSettings = (): LoginSettings | null => {
    const clientId = readVariable('DISCORD_CLIENT_ID');
    const clientSecret = readVariable('DISCORD_CLIENT_SECRET');
    const sessionSecret = readVariable('SESSION_SECRET');
    const apiUrl = readVariable('API_PUBLIC_URL');
    if (!clientId || !clientSecret || !sessionSecret || !apiUrl) return null;
    return {
        clientId,
        clientSecret,
        sessionSecret,
        callbackUrl: `${withoutSlash(apiUrl)}/auth/discord/callback`,
        frontendUrl: frontendUrl(),
        sessionMs: readVariable('SESSION_DAYS') * DAY,
        secureCookie: readVariable('NODE_ENV') === 'production',
    };
};
