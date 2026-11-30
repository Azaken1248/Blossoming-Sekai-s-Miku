import type { CommandName } from '../permissions.ts';

const SECOND = 1000;

export const COOLDOWN_MS: Readonly<Partial<Record<CommandName, number>>> = {
    history: 10 * SECOND,
    checkfree: 10 * SECOND,
    tasks: 10 * SECOND,
    profile: 10 * SECOND,
    card: 30 * SECOND,
};

export interface Cooldowns {
    wait(memberId: string, command: CommandName): number;
    clear(): void;
}

export const createCooldowns = (
    limits: Readonly<Partial<Record<CommandName, number>>>,
    now: () => number,
): Cooldowns => {
    const until = new Map<string, number>();
    const forget = (at: number) => {
        for (const [key, end] of until) if (end <= at) until.delete(key);
    };
    return {
        wait(memberId, command) {
            const limit = limits[command];
            if (limit === undefined) return 0;
            const at = now();
            forget(at);
            const key = `${memberId}:${command}`;
            const end = until.get(key);
            if (end !== undefined) return end - at;
            until.set(key, at + limit);
            return 0;
        },
        clear: () => {
            until.clear();
        },
    };
};

export const secondsLeft = (ms: number): number => Math.ceil(ms / SECOND);
