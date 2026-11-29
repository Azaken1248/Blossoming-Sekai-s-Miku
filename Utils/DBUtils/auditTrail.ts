import type { Model } from 'mongoose';
import type { StoredAuditEvent } from '../../DB/Schemas/auditEvent.ts';
import { actorFrom, auditReason, type AuditEntry, type AuditTrail } from '../domain/audit.ts';
import type { RunTransaction } from './transaction.ts';
import type { Clock } from './types.ts';

type Context = Readonly<Record<string, string | undefined>>;

interface Dependencies {
    readonly events: Model<StoredAuditEvent>;
    readonly transaction: RunTransaction;
    readonly clock: Clock;
    readonly context: () => Context;
}

const LINKED_IDS = ['requestId', 'interactionId', 'runId', 'customId', 'command'] as const;

const linkedIds = (context: Context): Record<string, string> =>
    Object.fromEntries(LINKED_IDS.flatMap((key) => (context[key] ? [[key, context[key]]] : [])));

export const createAuditTrail = ({ events, transaction, clock, context }: Dependencies): AuditTrail => {
    const rowsFor = (entries: readonly AuditEntry[]) => {
        const current = context();
        const { actor, via } = actorFrom(current);
        const at = clock.now();
        return entries.map(({ reason, change, ...entry }) => ({
            ...entry,
            at,
            actor,
            via,
            ...(auditReason(reason) ? { reason: auditReason(reason) } : {}),
            ...(change ? { change } : {}),
            context: linkedIds(current),
        }));
    };

    return {
        within: async (work) => {
            await events.init();
            return transaction(async () => {
                const entries: AuditEntry[] = [];
                const result = await work((entry) => {
                    entries.push(entry);
                });
                if (entries.length > 0) await events.insertMany(rowsFor(entries));
                return result;
            });
        },
    };
};
