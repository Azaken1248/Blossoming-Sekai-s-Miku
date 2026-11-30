import type { VisibilityRecords } from '../Utils/DBUtils/memberVisibility.ts';
import type { Visibility } from '../Utils/domain/access.ts';
import { DomainError } from '../Utils/domain/errors.ts';

export const createVisibilityService = ({ records }: { readonly records: VisibilityRecords }) => ({
    of: (discordId: string): Promise<Visibility | null> => records.visibility(discordId),

    set: async (discordId: string, visibility: Visibility): Promise<Visibility> => {
        if (!(await records.setVisibility(discordId, visibility))) throw new DomainError('MEMBER_NOT_FOUND');
        return visibility;
    },
});

export type VisibilityService = ReturnType<typeof createVisibilityService>;
