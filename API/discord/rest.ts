import { createLru } from '../../Cards/cache.ts';
import { readVariable } from '../../Config/variables.ts';
import { MINUTE } from '../../Utils/domain/durations.ts';
import { isSnowflake } from '../../Utils/domain/ids.ts';

export { avatarUrl } from '../../Utils/domain/profile.ts';

const DISCORD_API = 'https://discord.com/api/v10';
const ROLE_TTL = 10 * MINUTE;
const MEMBER_TTL = 2 * MINUTE;
const MEMBERS_KEPT = 10_000;
export const DISCORD_TIMEOUT_MS = 3000;
const GATEWAY_TIMEOUT = 504;

export interface DiscordUser {
    readonly id?: string;
    readonly username?: string;
    readonly global_name?: string | null;
    readonly avatar?: string | null;
}

export interface GuildMember {
    readonly user?: DiscordUser;
    readonly roles?: readonly string[];
}

interface DiscordRole {
    readonly id: string;
    readonly name: string;
}

export type MemberStatus =
    | { readonly state: 'found'; readonly member: GuildMember }
    | { readonly state: 'absent' }
    | { readonly state: 'unknown' };

const NOT_FOUND = 404;

export interface DiscordAuth {
    readonly botToken: string | undefined;
    readonly guildId: string | undefined;
}

type Fetch = (
    url: string,
    init: { readonly headers: Record<string, string>; readonly signal: AbortSignal },
) => Promise<Response>;

const timedOut = (error: unknown): boolean => error instanceof Error && error.name === 'TimeoutError';

interface Cached<T> {
    guildId: string | null;
    expiresAt: number;
    value: Map<string, T>;
}

const emptyCache = <T>(): Cached<T> => ({ guildId: null, expiresAt: 0, value: new Map() });

const fresh = <T>(cache: Cached<T>, guildId: string, now: number) =>
    cache.guildId === guildId && cache.expiresAt > now && cache.value.size > 0;

export const readDiscordAuth = (env?: NodeJS.ProcessEnv): DiscordAuth => ({
    botToken: readVariable('BOT_TOKEN', env),
    guildId: readVariable('GUILD_ID', env),
});

interface Transport {
    readonly call: (path: string, botToken: string) => Promise<Response>;
    readonly json: <T>(path: string, botToken: string) => Promise<T | null>;
    readonly now: () => number;
}

const createTransport = (fetch: Fetch, now: () => number, timeoutMs: number): Transport => {
    const call = (path: string, botToken: string) => {
        const controller = new AbortController();
        const timer = setTimeout(() => {
            controller.abort(new DOMException('Discord did not answer in time', 'TimeoutError'));
        }, timeoutMs);
        return fetch(`${DISCORD_API}${path}`, {
            headers: { Authorization: `Bot ${botToken}` },
            signal: controller.signal,
        })
            .catch((error: unknown) => {
                if (timedOut(error)) return new Response(null, { status: GATEWAY_TIMEOUT });
                throw error;
            })
            .finally(() => {
                clearTimeout(timer);
            });
    };
    const json = async <T>(path: string, botToken: string): Promise<T | null> => {
        const response = await call(path, botToken);
        if (!response.ok) return null;
        return (await response.json()) as T;
    };
    return { call, json, now };
};

const createRoleDirectory = ({ json, now }: Transport) => {
    const cache = emptyCache<string>();
    return async (guildId: string, botToken: string): Promise<Map<string, string>> => {
        const at = now();
        if (fresh(cache, guildId, at)) return cache.value;
        const roles = await json<DiscordRole[]>(`/guilds/${guildId}/roles`, botToken);
        if (!Array.isArray(roles)) return cache.value;
        Object.assign(cache, {
            guildId,
            expiresAt: at + ROLE_TTL,
            value: new Map(roles.map((role) => [role.id, role.name])),
        });
        return cache.value;
    };
};

const memberStatusOf = async (
    call: Transport['call'],
    guildId: string,
    discordId: string,
    botToken: string,
): Promise<MemberStatus> => {
    if (!isSnowflake(discordId) || !isSnowflake(guildId)) return { state: 'absent' };
    const response = await call(`/guilds/${guildId}/members/${discordId}`, botToken);
    if (response.status === NOT_FOUND) return { state: 'absent' };
    if (!response.ok) return { state: 'unknown' };
    return { state: 'found', member: (await response.json()) as GuildMember };
};

const createMemberLookup = ({ call, now }: Transport, kept: number) => {
    const cache = createLru<{ readonly status: MemberStatus; readonly expiresAt: number }>(kept);
    const inFlight = new Map<string, Promise<MemberStatus>>();

    const remember = async (key: string, lookup: Promise<MemberStatus>, at: number) => {
        try {
            const status = await lookup;
            if (status.state !== 'unknown') cache.set(key, { status, expiresAt: at + MEMBER_TTL });
            return status;
        } finally {
            inFlight.delete(key);
        }
    };

    return async (guildId: string, discordId: string, botToken: string): Promise<MemberStatus> => {
        const key = `${guildId}:${discordId}`;
        const at = now();
        const cached = cache.get(key);
        if (cached && cached.expiresAt > at) return cached.status;
        const pending = inFlight.get(key);
        if (pending) return pending;
        const lookup = remember(key, memberStatusOf(call, guildId, discordId, botToken), at);
        inFlight.set(key, lookup);
        return lookup;
    };
};

interface RestOptions {
    readonly fetch: Fetch;
    readonly now: () => number;
    readonly membersKept?: number;
    readonly timeoutMs?: number;
}

export const createDiscordRest = ({
    fetch,
    now,
    membersKept = MEMBERS_KEPT,
    timeoutMs = DISCORD_TIMEOUT_MS,
}: RestOptions) => {
    const transport = createTransport(fetch, now, timeoutMs);
    return {
        roleNames: createRoleDirectory(transport),
        cachedMember: createMemberLookup(transport, membersKept),
        user: async (discordId: string, botToken: string) =>
            isSnowflake(discordId) ? transport.json<DiscordUser>(`/users/${discordId}`, botToken) : null,
        memberStatus: async (guildId: string, discordId: string, botToken: string): Promise<MemberStatus> =>
            memberStatusOf(transport.call, guildId, discordId, botToken),
    };
};

export type DiscordRest = ReturnType<typeof createDiscordRest>;

export const discordRest = createDiscordRest({
    fetch: (url, init) => globalThis.fetch(url, init),
    now: () => Date.now(),
});
