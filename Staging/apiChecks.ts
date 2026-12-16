import { type Check, expect } from './checks.ts';

export interface ApiAccess {
    readonly base: string;
    readonly key: string;
    readonly request?: typeof fetch;
}

export interface ApiTask {
    readonly discordId: string;
    readonly roleCategoryId: string;
    readonly taskType: string;
}

export const API_TIMEOUT_MS = 10_000;

const PNG = [0x89, 0x50, 0x4e, 0x47];

interface Asked {
    readonly key?: string;
    readonly body?: unknown;
}

const caller = ({ base, request = fetch }: ApiAccess) => ({
    ask: (path: string, { key, body }: Asked = {}) =>
        request(`${base}/api/v1${path}`, {
            signal: AbortSignal.timeout(API_TIMEOUT_MS),
            ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
            headers: {
                ...(key === undefined ? {} : { 'x-api-key': key }),
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            },
        }),
});

const dataOf = async (response: Response, status: number, what: string): Promise<Record<string, unknown>> => {
    expect(response.status, status, `the status of ${what}`);
    return ((await response.json()) as { readonly data: Record<string, unknown> }).data;
};

export const apiChecks = (access: ApiAccess, task: ApiTask): Check[] => {
    const { ask } = caller(access);
    const { key } = access;
    return [
        {
            name: 'API: the docs and the spec are served',
            run: async () => {
                expect((await ask('/docs/')).status, 200, 'the status of the docs');
                const spec = await ask('/openapi.json');
                expect(spec.status, 200, 'the status of the spec');
                expect('paths' in ((await spec.json()) as object), true, 'whether the spec lists paths');
            },
        },
        {
            name: 'API: a write without a key is refused',
            run: async () => {
                expect((await ask('/assignments', { body: task })).status, 401, 'the status');
            },
        },
        {
            name: 'API: a task goes from created to completed',
            run: async () => {
                const member = { discordId: task.discordId, username: 'staging_check_api' };
                await dataOf(await ask('/users', { key, body: member }), 201, 'a new member');
                const created = await dataOf(await ask('/assignments', { key, body: task }), 201, 'a new task');
                expect(created['status'], 'PENDING', 'the new task');
                const path = `/assignments/${String(created['_id'])}/complete`;
                const completed = await dataOf(await ask(path, { key, body: {} }), 200, 'completing it');
                expect(completed['status'], 'COMPLETED', 'the completed task');
            },
        },
        {
            name: 'API: a card is drawn',
            run: async () => {
                const card = await ask(`/users/${task.discordId}/card.png`, { key });
                expect(card.status, 200, 'the status');
                const start = [...new Uint8Array(await card.arrayBuffer())].slice(0, PNG.length);
                expect(start, PNG, 'the start of the image');
            },
        },
    ];
};
