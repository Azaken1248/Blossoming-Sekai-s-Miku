import type { AuditEntry, AuditTrail } from '../Utils/domain/audit.ts';

export const createAuditService = ({ audit }: { readonly audit: AuditTrail }) => ({
    record: (entry: AuditEntry): Promise<void> =>
        audit.within((note) => {
            note(entry);
            return Promise.resolve();
        }),
});

export type AuditService = ReturnType<typeof createAuditService>;
