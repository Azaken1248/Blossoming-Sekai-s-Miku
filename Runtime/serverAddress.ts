import { isIP } from 'node:net';

export const describeAddress = (host: string, port: number): string =>
    `http://${isIP(host) === 6 ? `[${host}]` : host}:${String(port)}`;
