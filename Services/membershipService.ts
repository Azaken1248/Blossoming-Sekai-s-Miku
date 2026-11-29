import type { MemberRepository } from '../Utils/DBUtils/types.ts';
import type { AuditTrail } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';

interface Dependencies {
    readonly members: Pick<
        MemberRepository,
        'isActive' | 'findOrCreate' | 'reactivate' | 'findByDiscordId' | 'deboard'
    >;
    readonly defaultFarewell: string;
    readonly audit: AuditTrail;
}

export interface OnboardResult {
    readonly status: 'created' | 'existing' | 'restored';
    readonly strikes: number;
}

export const createMembershipService = ({ members, defaultFarewell, audit }: Dependencies) => ({
    isOnboarded: (discordId: string): Promise<boolean> => members.isActive(discordId),

    onboard: (discordId: string, username: string): Promise<OnboardResult> =>
        audit.within(async (note): Promise<OnboardResult> => {
            const { member, created } = await members.findOrCreate(discordId, username);
            if (created) {
                note({ action: 'member.onboarded', target: { discordId } });
                return { status: 'created', strikes: member.strikes };
            }
            if (!member.isDeboarded) return { status: 'existing', strikes: member.strikes };
            const restored = await members.reactivate(discordId, username);
            note({ action: 'member.reactivated', target: { discordId } });
            return { status: 'restored', strikes: restored?.strikes ?? member.strikes };
        }),

    deboard: (discordId: string, message: string | null): Promise<{ statusMessage: string }> =>
        audit.within(async (note) => {
            const member = await members.findByDiscordId(discordId);
            if (!member) throw new DomainError('MEMBER_NOT_FOUND');
            const deboarded = member.isDeboarded ? null : await members.deboard(discordId, message || defaultFarewell);
            if (!deboarded) throw new DomainError('MEMBER_ALREADY_DEBOARDED');
            note({ action: 'member.deboarded', target: { discordId }, reason: message });
            return { statusMessage: deboarded.deboardedMessage };
        }),
});
