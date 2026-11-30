import type { ApiKeyRecord, ApiKeyRepository } from '../Utils/DBUtils/apiKeys.ts';
import {
    hashSecret,
    keyToken,
    parseKeyName,
    parseScopes,
    readKeyToken,
    secretMatches,
    type ApiScope,
} from '../Utils/domain/apiKeys.ts';
import type { AuditTrail } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';

interface Dependencies {
    readonly keys: ApiKeyRepository;
    readonly audit: AuditTrail;
    readonly secret: () => string;
}

export interface VerifiedKey {
    readonly id: string;
    readonly name: string;
    readonly scopes: readonly ApiScope[];
}

export type KeySummary = Omit<ApiKeyRecord, 'hash'>;

const summaryOf = ({ hash: _hash, ...rest }: ApiKeyRecord): KeySummary => rest;

export const createApiKeyService = ({ keys, audit, secret }: Dependencies) => ({
    create: async (
        rawName: string,
        rawScopes: string,
    ): Promise<{ readonly key: KeySummary; readonly token: string }> => {
        const name = parseKeyName(rawName);
        const scopes = parseScopes(rawScopes);
        return audit.within(async (note) => {
            const parts = { id: keys.newId(), secret: secret() };
            const created = await keys.insert({ id: parts.id, name, scopes, hash: hashSecret(parts.secret) });
            note({ action: 'apikey.created', target: { keyId: created.id, keyName: name }, change: { scopes } });
            return { key: summaryOf(created), token: keyToken(parts) };
        });
    },

    list: async (): Promise<KeySummary[]> => (await keys.list()).map(summaryOf),

    revoke: (id: string): Promise<KeySummary> =>
        audit.within(async (note) => {
            const revoked = await keys.revoke(id);
            if (!revoked) throw new DomainError('API_KEY_NOT_FOUND');
            note({ action: 'apikey.revoked', target: { keyId: revoked.id, keyName: revoked.name } });
            return summaryOf(revoked);
        }),

    verify: async (token: string): Promise<VerifiedKey | null> => {
        const parts = readKeyToken(token);
        const stored = parts ? await keys.find(parts.id) : null;
        if (!parts || !stored || stored.revokedAt || !secretMatches(parts.secret, stored.hash)) return null;
        await keys.markUsed(stored.id);
        return { id: stored.id, name: stored.name, scopes: stored.scopes };
    },
});

export type ApiKeyService = ReturnType<typeof createApiKeyService>;
