import { isIP } from 'node:net';

export const DEFAULT_PORT = 3000;
export const DEFAULT_BOT_HEALTH_PORT = 2020;
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_READS = 300;
export const DEFAULT_WRITES = 30;
export const DEFAULT_CARD_SERVICE_URL = 'https://sekaicard.azaken.com';
export const DEFAULT_SESSION_DAYS = 30;
export const MAX_SESSION_DAYS = 365;

const isBlank = (raw: string | undefined): raw is undefined | '' => raw === undefined || raw.trim() === '';

export const readPort = (raw: string | undefined, name = 'PORT', fallback = DEFAULT_PORT, lowest = 1): number => {
    if (isBlank(raw)) return fallback;
    const port = Number(raw);
    if (!Number.isInteger(port) || port < lowest || port > 65535) {
        throw new RangeError(`${name} must be a whole number from ${String(lowest)} to 65535, got "${raw}"`);
    }
    return port;
};

export const readHost = (raw: string | undefined): string => {
    if (isBlank(raw)) return DEFAULT_HOST;
    const host = raw.trim();
    if (host !== 'localhost' && isIP(host) === 0) {
        throw new RangeError(`HOST must be an IP address or localhost, got "${raw}"`);
    }
    return host;
};

export const readLimit = (raw: string | undefined, fallback: number, name: string): number => {
    if (isBlank(raw)) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1)
        throw new RangeError(`${name} must be a whole number above 0, got "${raw}"`);
    return value;
};

export const readCardServiceUrl = (raw: string | undefined): string => {
    const value = raw?.trim();
    if (!value) return DEFAULT_CARD_SERVICE_URL;
    const url = URL.parse(value);
    if (url === null || !['http:', 'https:'].includes(url.protocol)) {
        throw new RangeError(`CARD_SERVICE_URL must be an http or https address, got "${value}"`);
    }
    return value.endsWith('/') ? value.slice(0, -1) : value;
};

export const readSessionDays = (raw: string | undefined): number => {
    if (isBlank(raw)) return DEFAULT_SESSION_DAYS;
    const days = Number(raw);
    if (!Number.isInteger(days) || days < 1 || days > MAX_SESSION_DAYS) {
        throw new RangeError(`SESSION_DAYS must be a whole number from 1 to ${String(MAX_SESSION_DAYS)}, got "${raw}"`);
    }
    return days;
};
