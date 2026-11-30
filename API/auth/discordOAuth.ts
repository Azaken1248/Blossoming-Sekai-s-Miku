import { z } from 'zod';
import { isSnowflake } from '../../Utils/domain/ids.ts';
import { avatarUrl } from '../discord/rest.ts';
import type { LoginSettings } from '../access/settings.ts';

const DISCORD = 'https://discord.com';
const TIMEOUT_MS = 10_000;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface DiscordIdentity {
    readonly id: string;
    readonly username: string;
    readonly avatarUrl: string | null;
}

const tokenShape = z.object({ access_token: z.string().min(1) });
const userShape = z.object({
    id: z.string().refine(isSnowflake),
    username: z.string().min(1),
    global_name: z.string().nullish(),
    avatar: z.string().nullish(),
});

type Credentials = Pick<LoginSettings, 'clientId' | 'clientSecret' | 'callbackUrl'>;

export const authorizeUrl = ({ clientId, callbackUrl }: Credentials, state: string): string =>
    `${DISCORD}/oauth2/authorize?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: callbackUrl,
        response_type: 'code',
        scope: 'identify',
        state,
        prompt: 'none',
    }).toString()}`;

const readJson = async <T>(response: Response, shape: z.ZodType<T>): Promise<T | null> => {
    if (!response.ok) return null;
    const parsed = shape.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
};

export const createDiscordOAuth = (fetch: Fetch) => {
    const accessToken = async ({ clientId, clientSecret, callbackUrl }: Credentials, code: string) => {
        const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
        const response = await fetch(`${DISCORD}/api/v10/oauth2/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}` },
            body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl }).toString(),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        return (await readJson(response, tokenShape))?.access_token ?? null;
    };

    return {
        identify: async (credentials: Credentials, code: string): Promise<DiscordIdentity | null> => {
            const token = await accessToken(credentials, code);
            if (!token) return null;
            const response = await fetch(`${DISCORD}/api/v10/users/@me`, {
                headers: { Authorization: `Bearer ${token}` },
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });
            const user = await readJson(response, userShape);
            return user
                ? {
                      id: user.id,
                      username: user.global_name || user.username,
                      avatarUrl: avatarUrl(user.id, user.avatar),
                  }
                : null;
        },
    };
};

export type DiscordOAuth = ReturnType<typeof createDiscordOAuth>;

export const discordOAuth = createDiscordOAuth((url, init) => globalThis.fetch(url, init));
