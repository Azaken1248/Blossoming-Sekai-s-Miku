import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { v1 } from '../../API/v1/routes.ts';
import { problemHandler } from '../../API/v1/http.ts';
import { problemFor, TOO_SLOW, INTERNAL } from '../../API/v1/problem.ts';
import { REFUSALS } from '../../API/access/refusals.ts';
import { ROUTES } from '../../API/v1/docs/catalogue.ts';
import { buildSpec, PROBLEM_STATUS, problemsOf } from '../../API/v1/docs/spec.ts';
import { ASSET_CACHE, docsSite, NOT_BUILT, PAGE_CACHE, sitePolicy } from '../../API/v1/docs/site.ts';
import { DomainError } from '../../Utils/domain/errors.ts';

const served = (router, prefix = '') =>
    router.stack.flatMap((layer) => {
        if (layer.route) {
            const route = layer.route.path === '/' && prefix ? prefix : `${prefix}${layer.route.path}`;
            return Object.keys(layer.route.methods).map((method) => `${method} ${route}`);
        }
        if (layer.handle?.stack && typeof layer.rawPath === 'string')
            return served(layer.handle, prefix + layer.rawPath);
        if (typeof layer.rawPath === 'string' && layer.rawPath !== '/') return [`get ${prefix}${layer.rawPath}/`];
        return [];
    });

test('the catalogue lists exactly the routes the API serves', () => {
    const documented = ROUTES.map((route) => `${route.method} ${route.path.replace(/\{(\w+)\}/g, ':$1')}`);
    assert.deepEqual(documented.toSorted(), served(v1).toSorted());
});

test('every problem the spec names has the status the API answers with', () => {
    const details = {
        ROLE_UNKNOWN: { roleCategoryId: '1' },
        ROLE_NAME_MISMATCH: { roleName: 'a', expected: 'b' },
        TASK_TYPE_INVALID: { taskType: 'a', roleName: 'b', validTasks: ['c'] },
    };
    const answered = new Map();
    for (const code of Object.keys(PROBLEM_STATUS)) {
        const answer = problemFor(new DomainError(code, details[code] ?? {}));
        if (answer !== INTERNAL) answered.set(code, answer.status);
    }
    const v1Refusals = Object.entries(REFUSALS)
        .filter(([name]) => name !== 'loginDisabled')
        .map(([, answer]) => answer);
    for (const answer of [...v1Refusals, TOO_SLOW, INTERNAL, NOT_BUILT]) answered.set(answer.code, answer.status);
    for (const [code, status] of answered) assert.equal(PROBLEM_STATUS[code], status, code);
    for (const route of ROUTES) for (const code of problemsOf(route)) assert.ok(code in PROBLEM_STATUS, code);
});

test('the spec types parameters and bodies from the schemas the API checks', () => {
    const spec = buildSpec();
    const assign = spec.paths['/assignments'].post;
    assert.deepEqual(assign.requestBody.content['application/json'].schema.required, [
        'discordId',
        'roleCategoryId',
        'taskType',
    ]);
    assert.equal(assign.parameters[0].$ref, '#/components/parameters/IdempotencyKey');
    assert.deepEqual(Object.keys(assign.responses), [
        '200',
        '201',
        '400',
        '401',
        '403',
        '404',
        '409',
        '422',
        '429',
        '500',
    ]);
    const member = spec.paths['/users/{discordId}'].get;
    assert.deepEqual(member.parameters[0], {
        name: 'discordId',
        in: 'path',
        required: true,
        schema: { type: 'string', pattern: '^\\d{17,20}$', description: 'A Discord id' },
    });
    assert.deepEqual(member.security, [{}, { apiKey: [] }, { session: [] }]);
    assert.equal(spec.paths['/analytics/stats'].get.parameters[0].name, 'filters');
    assert.deepEqual(spec.paths['/openapi.json'].get.security, []);
    assert.throws(() => buildSpec([{ ...ROUTES[0], problems: ['NOPE'] }]), /No status for problem NOPE/);
});

const bare = (router) => express().use('/api/v1', router, problemHandler);

test('the API serves the spec to anyone', async () => {
    const answer = await request(bare(v1)).get('/api/v1/openapi.json');
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body, JSON.parse(JSON.stringify(buildSpec())));
});

test('the reference site answers 503 until it is built', async () => {
    const answer = await request(bare(express.Router().use('/docs', docsSite(path.join(tmpdir(), 'not-built'))))).get(
        '/api/v1/docs/',
    );
    assert.equal(answer.status, 503);
    assert.equal(answer.body.code, 'DOCS_NOT_BUILT');
});

test('the built site is served with a policy allowing only its own inline code, and cached', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'api-docs-'));
    await mkdir(path.join(directory, 'assets'));
    await writeFile(
        path.join(directory, 'index.html'),
        '<p style="a:b">x</p><script>go()</script><script src="/x.js"></script>',
    );
    await writeFile(path.join(directory, 'members.html'), '<p>members</p>');
    await writeFile(path.join(directory, 'assets', 'app.js'), 'const t = `*,*::before,*::after{transition:none}`;');
    const app = bare(express.Router().use('/docs', docsSite(directory)));
    const page = await request(app).get('/api/v1/docs/');
    assert.equal(page.status, 200);
    assert.equal(page.headers['cache-control'], PAGE_CACHE);
    assert.equal(
        page.headers['content-security-policy'],
        sitePolicy(
            ['<p style="a:b">x</p><script>go()</script>'],
            ['const t = `*,*::before,*::after{transition:none}`;'],
        ),
    );
    assert.match(page.headers['content-security-policy'], /'unsafe-hashes' 'sha256-[^']+' 'sha256-[^']+'/);
    assert.match(page.headers['content-security-policy'], /script-src 'self' 'sha256-[^']+';/);
    assert.equal((await request(app).get('/api/v1/docs/members')).text, '<p>members</p>');
    assert.equal((await request(app).get('/api/v1/docs/assets/app.js')).headers['cache-control'], ASSET_CACHE);
    assert.equal((await request(app).get('/api/v1/docs/missing')).status, 404);
});

test('a page with no inline code gets a policy with only its own files', () => {
    assert.equal(
        sitePolicy(['<p>plain</p>']),
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-hashes'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
});
