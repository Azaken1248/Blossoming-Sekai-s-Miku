import type { MemberRepository } from '../Utils/DBUtils/types.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import type { Member } from '../Utils/domain/model.ts';
import type { CardFacts } from './profileService.ts';

interface Dependencies {
    readonly members: Pick<MemberRepository, 'findByDiscordId'>;
    readonly render: (card: CardFacts) => Promise<{ readonly png: Buffer }>;
}

export type Card =
    { readonly kind: 'deboarded'; readonly member: Member } | { readonly kind: 'card'; readonly image: Buffer };

export type CardFactsOf = (discordId: string) => Promise<CardFacts | null>;

export const createCardService = ({ members, render }: Dependencies) => ({
    get: async (discordId: string, factsOf: CardFactsOf): Promise<Card> => {
        const member = await members.findByDiscordId(discordId);
        if (!member) throw new DomainError('CARD_NOT_FOUND');
        if (member.isDeboarded) return { kind: 'deboarded', member };
        const facts = await factsOf(discordId);
        if (!facts) throw new DomainError('CARD_NOT_FOUND');
        return { kind: 'card', image: (await render(facts)).png };
    },
});

export type CardService = ReturnType<typeof createCardService>;
