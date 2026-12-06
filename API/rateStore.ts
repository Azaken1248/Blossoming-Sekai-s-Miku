import type { Store } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { createClient } from 'redis';
import { noCache, redisCache, type SharedCache } from './sharedCache.ts';

export const KEY_PREFIX = 'miku:rl:';
export const COMMAND_MS = 500;
export const RECONNECT_MAX_MS = 5000;

export type StoreState = 'memory' | 'connecting' | 'up' | 'down';

export interface StoreLog {
    readonly info: (fields: object) => void;
    readonly warn: (fields: object) => void;
    readonly error: (fields: object) => void;
}

export interface LimiterLogger {
    readonly error: (error: unknown) => void;
    readonly warn: (warning: unknown) => void;
}

export interface RateStore {
    readonly store: (name: string) => Store | undefined;
    readonly logger: LimiterLogger | undefined;
    readonly state: () => StoreState;
    readonly start: () => void;
    readonly close: () => Promise<void>;
    readonly cache: SharedCache;
}

export interface RedisPort {
    readonly sendCommand: (args: string[]) => Promise<unknown>;
    readonly connect: () => Promise<unknown>;
    readonly close: () => Promise<unknown>;
    readonly on: (event: string, listener: (error?: unknown) => void) => unknown;
}

export const memoryRateStore: RateStore = {
    store: () => undefined,
    logger: undefined,
    state: () => 'memory',
    start: () => undefined,
    close: () => Promise.resolve(),
    cache: noCache,
};

const isLimiterMisuse = (error: unknown): boolean =>
    typeof (error as { code?: unknown } | null)?.code === 'string' &&
    (error as { code: string }).code.startsWith('ERR_ERL_');

export const reconnectDelay = (retries: number): number => Math.min(2 ** retries * 50, RECONNECT_MAX_MS);

export const connectRedis = (url: string): RedisPort => {
    const client = createClient({
        url,
        disableOfflineQueue: true,
        socket: { connectTimeout: COMMAND_MS * 4, reconnectStrategy: reconnectDelay },
    });
    return {
        sendCommand: (args) => client.sendCommand(args, { timeout: COMMAND_MS, rejectInFlight: true }),
        connect: () => client.connect(),
        close: () => client.close(),
        on: (event, listener) => client.on(event, listener),
    };
};

export const createRedisRateStore = (redis: RedisPort, log: StoreLog): RateStore => {
    let current: StoreState = 'connecting';
    const up = () => {
        if (current === 'up') return;
        log.info({ event: current === 'down' ? 'rate_limits.store_recovered' : 'rate_limits.store_ready' });
        current = 'up';
    };
    const down = (err: unknown) => {
        if (current === 'down') return;
        log.error({ event: 'rate_limits.store_down', err });
        current = 'down';
    };
    redis.on('ready', up);
    redis.on('error', down);
    const sendCommand = async (...args: string[]): Promise<RedisReply> => {
        try {
            const reply = await redis.sendCommand(args);
            up();
            return reply as RedisReply;
        } catch (error) {
            if (current !== 'connecting') down(error);
            throw error;
        }
    };
    return {
        store: (name) => new RedisStore({ sendCommand, prefix: `${KEY_PREFIX}${name}:` }),
        logger: {
            error: (error) => {
                if (isLimiterMisuse(error)) log.error({ event: 'rate_limits.misconfigured', err: error });
            },
            warn: (warning) => {
                log.warn({ event: 'rate_limits.warning', warning: String(warning) });
            },
        },
        state: () => current,
        start: () => {
            redis.connect().catch(down);
        },
        close: async () => {
            await redis.close().catch(() => undefined);
        },
        cache: redisCache(sendCommand),
    };
};

export const rateStoreFor = (url: string | undefined, log: StoreLog): RateStore =>
    url ? createRedisRateStore(connectRedis(url), log) : memoryRateStore;
