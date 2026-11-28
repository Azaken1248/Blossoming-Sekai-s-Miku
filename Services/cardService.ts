import type { MemberRepository } from '../Utils/DBUtils/types.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import type { Member } from '../Utils/domain/model.ts';

interface Dependencies {
    readonly members: Pick<MemberRepository, 'findByDiscordId'>;
    readonly fetch: (url: string) => Promise<Response>;
    readonly baseUrl: string;
}

export type Card =
    { readonly kind: 'deboarded'; readonly member: Member } | { readonly kind: 'card'; readonly image: Buffer };

export const createCardService = ({ members, fetch, baseUrl }: Dependencies) => ({
    get: async (discordId: string): Promise<Card> => {
        const member = await members.findByDiscordId(discordId);
        if (member?.isDeboarded) return { kind: 'deboarded', member };
        const response = await fetch(`${baseUrl}/api/card/${discordId}`);
        if (!response.ok) throw new DomainError('CARD_NOT_FOUND');
        return { kind: 'card', image: Buffer.from(await response.arrayBuffer()) };
    },
});

export type CardService = ReturnType<typeof createCardService>;
