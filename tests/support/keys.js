import { randomBytes } from 'node:crypto';

export const RECORDED_KEY_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';

export const issueKey = async (scopes = ['read', 'write'], name = 'tests', id = undefined) => {
    const { apiKeys } = await import('../../Utils/DBUtils/index.ts');
    const { hashSecret, keyToken } = await import('../../Utils/domain/apiKeys.ts');
    const secret = randomBytes(32).toString('base64url');
    const key = await apiKeys.insert({ id: id ?? apiKeys.newId(), name, scopes, hash: hashSecret(secret) });
    return { ...key, token: keyToken({ id: key.id, secret }) };
};
