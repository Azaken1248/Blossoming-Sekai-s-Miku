import { createHash, timingSafeEqual } from 'node:crypto';

export const API_SCOPES = ['read', 'write'] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const KEY_NAME_MAX = 64;

const TOKEN = /^miku_([0-9a-f]{24})_([\w-]{43})$/;
const PRINTABLE_NAME = /^[\w .@:/-]+$/;

export interface KeyParts {
    readonly id: string;
    readonly secret: string;
}

export const keyToken = ({ id, secret }: KeyParts): string => `miku_${id}_${secret}`;

export const readKeyToken = (token: string): KeyParts | null => {
    const match = TOKEN.exec(token);
    return match ? { id: String(match[1]), secret: String(match[2]) } : null;
};

export const hashSecret = (secret: string): string => createHash('sha256').update(secret).digest('hex');

export const secretMatches = (secret: string, storedHash: string): boolean => {
    const given = Buffer.from(hashSecret(secret), 'hex');
    const stored = Buffer.from(storedHash, 'hex');
    return given.length === stored.length && timingSafeEqual(given, stored);
};

const isScope = (value: string): value is ApiScope => (API_SCOPES as readonly string[]).includes(value);

export const parseScopes = (raw: string): ApiScope[] => {
    const asked = raw
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
    const unknown = asked.filter((entry) => !isScope(entry));
    if (unknown.length > 0) throw new RangeError(`Unknown scope: ${unknown.join(', ')}. Use ${API_SCOPES.join(', ')}`);
    if (asked.length === 0) throw new RangeError(`Give at least one scope: ${API_SCOPES.join(', ')}`);
    return API_SCOPES.filter((scope) => asked.includes(scope));
};

export const parseKeyName = (raw: string): string => {
    const name = raw.trim();
    if (!name || name.length > KEY_NAME_MAX || !PRINTABLE_NAME.test(name)) {
        throw new RangeError(
            `A key name is 1 to ${String(KEY_NAME_MAX)} letters, digits, spaces or . _ - @ : / characters`,
        );
    }
    return name;
};
