import { type ClientOptions, LimitedCollection, Options } from 'discord.js';
import { MINUTE } from '../Utils/domain/durations.ts';

export const MEMBERS_KEPT = 1000;
export const IDLE_MS = 30 * MINUTE;
export const SWEEP_SECONDS = 5 * 60;

type Clock = () => number;

interface Owned {
    readonly id: string;
    readonly client: { readonly user: { readonly id: string } | null };
}

const isBot = (entry: Owned): boolean => entry.id === entry.client.user?.id;

export class RecentCollection<K, V extends Owned> extends LimitedCollection<K, V> {
    readonly #seenAt = new Map<K, number>();
    readonly #now: Clock;

    constructor(now: Clock) {
        super({ maxSize: MEMBERS_KEPT, keepOverLimit: isBot });
        this.#now = now;
    }

    override get(key: K): V | undefined {
        const value = super.get(key);
        if (value !== undefined) this.#seenAt.set(key, this.#now());
        return value;
    }

    override set(key: K, value: V): this {
        super.set(key, value);
        if (super.has(key)) this.#seenAt.set(key, this.#now());
        return this;
    }

    override delete(key: K): boolean {
        this.#seenAt.delete(key);
        return super.delete(key);
    }

    override clear(): void {
        this.#seenAt.clear();
        super.clear();
    }

    idle(key: K): boolean {
        return this.#now() - (this.#seenAt.get(key) ?? 0) >= IDLE_MS;
    }
}

const NOT_CACHED = 0;

const LIMITS = {
    ...Options.DefaultMakeCacheSettings,
    MessageManager: NOT_CACHED,
    PresenceManager: NOT_CACHED,
    ReactionManager: NOT_CACHED,
    ReactionUserManager: NOT_CACHED,
    ThreadMemberManager: NOT_CACHED,
    VoiceStateManager: NOT_CACHED,
    GuildBanManager: NOT_CACHED,
    GuildInviteManager: NOT_CACHED,
    GuildScheduledEventManager: NOT_CACHED,
    StageInstanceManager: NOT_CACHED,
    AutoModerationRuleManager: NOT_CACHED,
};

const KEPT_RECENT = new Set(['GuildMemberManager', 'UserManager']);

const sweepIdle = () => (entry: Owned, key: string, cache: unknown) =>
    !isBot(entry) && cache instanceof RecentCollection && cache.idle(key);

export const cacheOptions = (now: Clock = Date.now): Pick<ClientOptions, 'makeCache' | 'sweepers'> => {
    const limited = Options.cacheWithLimits(LIMITS);
    return {
        makeCache: (managerType, holds, manager) =>
            KEPT_RECENT.has(manager.name) ? new RecentCollection(now) : limited(managerType, holds, manager),
        sweepers: {
            ...Options.DefaultSweeperSettings,
            guildMembers: { interval: SWEEP_SECONDS, filter: sweepIdle },
            users: { interval: SWEEP_SECONDS, filter: sweepIdle },
        },
    };
};
