import { accessOf, guildSettings } from '../../Config/guildSettings.ts';
import { logger } from '../../Runtime/logger.ts';
import { memberService } from '../../Services/index.ts';
import { sessionRoleOf, type SessionRole } from '../../Utils/domain/access.ts';
import { createPermissions } from '../../Utils/permissions.ts';
import { discordRest, readDiscordAuth, type DiscordAuth, type DiscordRest } from '../discord/rest.ts';

export type Membership = SessionRole | 'refused' | 'unknown';

interface Dependencies {
    readonly rest: Pick<DiscordRest, 'memberStatus'>;
    readonly auth: () => DiscordAuth;
    readonly isStaff: (actor: { readonly id: string; readonly roleIds: readonly string[] }) => boolean;
    readonly isOnboarded: (discordId: string) => Promise<boolean>;
}

const statusOf = async (rest: Dependencies['rest'], guildId: string, discordId: string, botToken: string) => {
    try {
        return await rest.memberStatus(guildId, discordId, botToken);
    } catch (error) {
        logger.warn({ event: 'auth.membership_unavailable', err: error });
        return { state: 'unknown' } as const;
    }
};

export const createMembershipCheck =
    ({ rest, auth, isStaff, isOnboarded }: Dependencies) =>
    async (discordId: string): Promise<Membership> => {
        const { botToken, guildId } = auth();
        if (!botToken || !guildId) return 'unknown';
        const status = await statusOf(rest, guildId, discordId, botToken);
        if (status.state !== 'found') return status.state === 'absent' ? 'refused' : 'unknown';
        const role = sessionRoleOf({
            isStaff: isStaff({ id: discordId, roleIds: status.member.roles ?? [] }),
            isOnboarded: await isOnboarded(discordId),
        });
        return role ?? 'refused';
    };

export const membershipOf = createMembershipCheck({
    rest: discordRest,
    auth: readDiscordAuth,
    isStaff: (actor) => createPermissions(accessOf(guildSettings.current())).isManagerOrOwner(actor),
    isOnboarded: (discordId) => memberService.isOnboarded(discordId),
});
