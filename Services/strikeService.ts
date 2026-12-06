import type { MemberRepository } from '../Utils/DBUtils/types.ts';
import { type AuditTrail, strikeChange } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import type { Member } from '../Utils/domain/model.ts';

type Members = Pick<
    MemberRepository,
    'findOrCreate' | 'findByDiscordId' | 'addStrike' | 'removeStrike' | 'countWithStrikes' | 'pageWithStrikes'
>;

interface Dependencies {
    readonly members: Members;
    readonly audit: AuditTrail;
}

export interface StrikeTarget {
    readonly discordId: string;
    readonly username: string;
}

type Apply = (discordId: string) => Promise<number | null>;

export const STRIKES_PAGE_SIZE = 20;

export interface StrikePage {
    readonly members: readonly Member[];
    readonly page: number;
    readonly totalPages: number;
    readonly total: number;
}

export const createStrikeService = ({ members, audit }: Dependencies) => {
    const changeExisting = (
        discordId: string,
        apply: Apply,
        action: 'strike.added' | 'strike.removed',
        reason?: string | null,
    ): Promise<number | null> =>
        audit.within(async (note) => {
            const before = await members.findByDiscordId(discordId);
            if (!before) return null;
            const strikes = await apply(discordId);
            const change = strikeChange(before.strikes, strikes);
            if (change) note({ action, target: { discordId }, reason, change });
            return strikes;
        });

    const change = async (
        { discordId, username }: StrikeTarget,
        apply: Apply,
        action: 'strike.added' | 'strike.removed',
        reason?: string | null,
    ): Promise<{ strikes: number }> => {
        await members.findOrCreate(discordId, username);
        const strikes = await changeExisting(discordId, apply, action, reason);
        if (strikes === null) throw new DomainError('MEMBER_NOT_FOUND');
        return { strikes };
    };

    return {
        add: (target: StrikeTarget, reason?: string | null) =>
            change(target, members.addStrike, 'strike.added', reason),
        remove: (target: StrikeTarget) => change(target, members.removeStrike, 'strike.removed'),
        listPage: async (requested: number): Promise<StrikePage> => {
            const total = await members.countWithStrikes();
            const totalPages = Math.ceil(total / STRIKES_PAGE_SIZE);
            const page = Math.max(0, Math.min(requested, totalPages - 1));
            const listed =
                total === 0 ? [] : await members.pageWithStrikes(page * STRIKES_PAGE_SIZE, STRIKES_PAGE_SIZE);
            return { members: listed, page, totalPages, total };
        },
        addExisting: (discordId: string) => changeExisting(discordId, members.addStrike, 'strike.added'),
        removeExisting: (discordId: string) => changeExisting(discordId, members.removeStrike, 'strike.removed'),
    };
};

export type StrikeService = ReturnType<typeof createStrikeService>;
