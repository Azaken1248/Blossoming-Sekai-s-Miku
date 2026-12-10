import { createHash } from 'node:crypto';

export interface SharedCache {
    readonly get: (key: string) => Promise<string | null>;
    readonly set: (key: string, value: string, seconds: number) => Promise<void>;
}

export const CACHE_PREFIX = 'miku:cache:';
export const noCache: SharedCache = {
    get: () => Promise.resolve(null),
    set: () => Promise.resolve(),
};

export const redisCache = (send: (...args: string[]) => Promise<unknown>): SharedCache => ({
    get: async (key) => {
        const reply = await send('GET', `${CACHE_PREFIX}${key}`).catch(() => null);
        return typeof reply === 'string' ? reply : null;
    },
    set: async (key, value, seconds) => {
        await send('SET', `${CACHE_PREFIX}${key}`, value, 'EX', String(seconds)).catch(() => undefined);
    },
});

const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value === null || typeof value !== 'object') return value;
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => (left < right ? -1 : 1));
    return Object.fromEntries(entries.map(([key, inner]) => [key, canonical(inner)]));
};

export const keyOf = (name: string, input: unknown): string =>
    `${name}:${createHash('sha256')
        .update(JSON.stringify(canonical(input)))
        .digest('hex')}`;

interface KeptFailure {
    readonly matches: (error: unknown) => boolean;
    readonly seconds: number;
    readonly remembered: () => Error;
}

interface Cached<I, T> {
    readonly name: string;
    readonly cache: SharedCache;
    readonly compute: (input: I) => Promise<T>;
    readonly seconds: number;
    readonly failure?: KeptFailure;
}

export const FAILED_SUFFIX = ':failed';

export const cachedOnce = <I, T>({ name, cache, compute, seconds, failure }: Cached<I, T>) => {
    const running = new Map<string, Promise<T>>();
    return async (input: I): Promise<T> => {
        const key = keyOf(name, input);
        const stored = await cache.get(key);
        if (stored !== null) return JSON.parse(stored) as T;
        if (failure && (await cache.get(`${key}${FAILED_SUFFIX}`)) !== null) throw failure.remembered();
        const joined = running.get(key);
        if (joined) return joined;
        const started = compute(input).then(
            async (value) => {
                running.delete(key);
                await cache.set(key, JSON.stringify(value), seconds);
                return value;
            },
            async (error: unknown) => {
                running.delete(key);
                if (failure?.matches(error)) await cache.set(`${key}${FAILED_SUFFIX}`, '1', failure.seconds);
                throw error;
            },
        );
        running.set(key, started);
        return started;
    };
};
