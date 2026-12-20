import { createServer, type Server, type ServerResponse } from 'node:http';
import { VERSION } from './version.ts';

export interface HealthReport {
    readonly ready: boolean;
    readonly checks: Readonly<Record<string, boolean>>;
}

const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
};

const answer = (method: string | undefined, path: string, report: () => HealthReport, uptime: () => number) => {
    if (method !== 'GET' && method !== 'HEAD') return { status: 405, body: { status: 'method not allowed' } };
    if (path === '/health/live') {
        return { status: 200, body: { status: 'ok', version: VERSION, uptime: Math.round(uptime()) } };
    }
    if (path !== '/health/ready') return { status: 404, body: { status: 'not found' } };
    const { ready, checks } = report();
    return { status: ready ? 200 : 503, body: { status: ready ? 'ok' : 'unavailable', checks } };
};

export const createHealthServer = (report: () => HealthReport, uptime: () => number = () => process.uptime()): Server =>
    createServer((req, res) => {
        const { status, body } = answer(req.method, new URL(String(req.url), 'http://health').pathname, report, uptime);
        send(res, status, body);
    });

export const listen = (server: Server, port: number, host: string): Promise<void> =>
    new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
            server.off('error', reject);
            server.unref();
            resolve();
        });
    });

export const close = (server: Server): Promise<void> =>
    new Promise((resolve, reject) => {
        if (!server.listening) {
            resolve();
            return;
        }
        server.close((error) => {
            if (error) reject(error);
            else resolve();
        });
    });
