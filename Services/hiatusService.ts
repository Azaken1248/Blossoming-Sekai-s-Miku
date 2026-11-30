import type { HiatusRequestRepository, NewHiatusRequest } from '../Utils/DBUtils/hiatusRequests.ts';
import type { Clock, MemberRepository } from '../Utils/DBUtils/types.ts';
import { freshDeadline, taskTitle } from '../Utils/domain/assignments.ts';
import type { AuditTrail } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import type { HiatusDecision, HiatusRequest, RoleRules } from '../Utils/domain/model.ts';

interface Dependencies {
    readonly members: Pick<MemberRepository, 'findByDiscordId' | 'startHiatus' | 'endHiatus'>;
    readonly requests: HiatusRequestRepository;
    readonly rules: () => RoleRules;
    readonly clock: Clock;
    readonly audit: AuditTrail;
}

export interface HiatusEnded {
    readonly restored: readonly string[];
    readonly skipped: readonly string[];
}

export interface HiatusDecided {
    readonly request: HiatusRequest;
    readonly pausedCount: number;
}

const decideRequest =
    ({ members, requests, audit }: Pick<Dependencies, 'members' | 'requests' | 'audit'>) =>
    (id: string, decision: HiatusDecision, deciderId: string): Promise<HiatusDecided> =>
        audit.within(async (note) => {
            const request = await requests.decide(id, decision, deciderId);
            if (!request) {
                throw new DomainError(
                    (await requests.find(id)) ? 'HIATUS_REQUEST_DECIDED' : 'HIATUS_REQUEST_NOT_FOUND',
                );
            }
            const target = { discordId: request.discordId };
            if (decision === 'deny') {
                note({ action: 'hiatus.denied', target, reason: request.reason });
                return { request, pausedCount: 0 };
            }
            const pausedCount = await members.startHiatus(request.discordId);
            note({ action: 'hiatus.started', target, reason: request.reason, change: { pausedTasks: pausedCount } });
            return { request, pausedCount };
        });

export const createHiatusService = ({ members, requests, rules, clock, audit }: Dependencies) => ({
    request: (request: NewHiatusRequest): Promise<HiatusRequest> => requests.open(request),

    withdraw: (id: string): Promise<void> => requests.discard(id),

    findRequest: (id: string): Promise<HiatusRequest | null> => requests.find(id),

    decide: decideRequest({ members, requests, audit }),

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
