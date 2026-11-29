import type { Clock, MemberRepository } from '../Utils/DBUtils/types.ts';
import { freshDeadline, taskTitle } from '../Utils/domain/assignments.ts';
import type { AuditTrail } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import type { RoleRules } from '../Utils/domain/model.ts';

interface Dependencies {
    readonly members: Pick<MemberRepository, 'findByDiscordId' | 'startHiatus' | 'endHiatus'>;
    readonly rules: () => RoleRules;
    readonly clock: Clock;
    readonly audit: AuditTrail;
}

export interface HiatusEnded {
    readonly restored: readonly string[];
    readonly skipped: readonly string[];
}

export const createHiatusService = ({ members, rules, clock, audit }: Dependencies) => ({
    start: (discordId: string, reason?: string | null): Promise<{ pausedCount: number }> =>
        audit.within(async (note) => {
            const pausedCount = await members.startHiatus(discordId);
            note({ action: 'hiatus.started', target: { discordId }, reason, change: { pausedTasks: pausedCount } });
            return { pausedCount };
        }),

    deny: (discordId: string): Promise<void> =>
        audit.within((note) => {
            note({ action: 'hiatus.denied', target: { discordId } });
            return Promise.resolve();
        }),

    end: (discordId: string): Promise<HiatusEnded> =>
        audit.within(async (note) => {
            const member = await members.findByDiscordId(discordId);
            if (!member) throw new DomainError('MEMBER_NOT_FOUND');
            const ended = member.isOnHiatus
                ? await members.endHiatus(discordId, (task) => freshDeadline(task, rules(), clock.now()))
                : null;
            if (!ended) throw new DomainError('NOT_ON_HIATUS');
            note({
                action: 'hiatus.ended',
                target: { discordId },
                change: { restoredTasks: ended.restored.length, skippedTasks: ended.skipped.length },
            });
            return { restored: ended.restored.map(taskTitle), skipped: ended.skipped.map(taskTitle) };
        }),
});

export type HiatusService = ReturnType<typeof createHiatusService>;
