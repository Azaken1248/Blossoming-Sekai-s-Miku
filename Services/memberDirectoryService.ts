import type { DiscordProfile, MemberDirectory } from '../Utils/DBUtils/memberDirectory.ts';
import type { Clock } from '../Utils/DBUtils/types.ts';

export const MEMBER_PAGE = 1000;

export interface RawGuildMember {
    readonly user?: {
        readonly id?: string;
        readonly username?: string;
        readonly global_name?: string | null;
        readonly avatar?: string | null;
    };
    readonly nick?: string | null;
    readonly roles?: readonly string[];
}

export type MemberPage = (after: string | null) => Promise<readonly RawGuildMember[]>;

export interface SyncSummary {
    readonly members: number;
    readonly stored: number;
    readonly left: number;
}

const profilesOf = (members: readonly RawGuildMember[]): DiscordProfile[] =>
    members.flatMap(({ user, nick, roles }) =>
        user?.id
            ? [
                  {
                      discordId: user.id,
                      displayName: user.global_name || user.username || null,
                      names: [
                          ...new Set([nick, user.global_name, user.username].filter((name): name is string => !!name)),
                      ],
                      avatar: user.avatar ?? null,
                      roleIds: roles ?? [],
                  },
              ]
            : [],
    );

interface Dependencies {
    readonly directory: MemberDirectory;
    readonly clock: Clock;
}

export const createMemberDirectoryService = ({ directory, clock }: Dependencies) => ({
    seen: async (member: RawGuildMember): Promise<void> => {
        await directory.present(profilesOf([member]), clock.now());
    },
    left: async (discordId: string): Promise<void> => {
        await directory.left(discordId, clock.now());
    },
    sync: async (page: MemberPage): Promise<SyncSummary> => {
        const since = clock.now();
        let after: string | null = null;
        let members = 0;
        let stored = 0;
        do {
            const chunk = await page(after);
            const profiles = profilesOf(chunk);
            members += profiles.length;
            stored += await directory.present(profiles, clock.now());
            after = chunk.at(MEMBER_PAGE - 1)?.user?.id ?? null;
        } while (after);
        if (members === 0) return { members, stored, left: 0 };
        return { members, stored, left: await directory.leftUnlessSeenSince(since, clock.now()) };
    },
});

export type MemberDirectoryService = ReturnType<typeof createMemberDirectoryService>;
