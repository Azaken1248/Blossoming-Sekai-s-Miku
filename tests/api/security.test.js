import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createHash } from 'node:crypto';
import { LANDING_CACHE } from '../../API/cachePolicy.ts';
import { API_POLICY, HSTS_MAX_AGE, pagePolicy, styleHash } from '../../API/security.ts';
import { fontLink, PAGE_FONTS } from '../../API/views/fonts.ts';
import { landingPage } from '../../API/views/landing.ts';

let app;

before(async () => {
    ({ default: app } = await import('../../API/app.ts'));
});

export const assertHardened = (response, { csp = API_POLICY, corp = 'same-origin' } = {}) => {
    const headers = response.headers;
    assert.equal(headers['content-security-policy'], csp);
    assert.equal(headers['strict-transport-security'], `max-age=${String(HSTS_MAX_AGE)}`);
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['referrer-policy'], 'no-referrer');
    assert.equal(headers['cross-origin-opener-policy'], 'same-origin');
    assert.equal(headers['cross-origin-resource-policy'], corp);
    assert.equal(headers['x-frame-options'], 'DENY');
    assert.equal(headers['x-powered-by'], undefined);
};

describe('security headers', () => {
    test('every JSON answer, the health checks included, may load nothing and be framed by nothing', async () => {
        assert.equal(HSTS_MAX_AGE, 2 * 365 * 24 * 60 * 60);
        assertHardened(await request(app).get('/health/live').expect(200));
        assertHardened(await request(app).get('/api/v1/nowhere').expect(404));
        assertHardened(await request(app).get('/nowhere').expect(404), { csp: "default-src 'none'" });
    });

    test('the landing page is the same for everyone, styled only by the hash of its own styles, and cacheable', async () => {
        const answers = [await request(app).get('/').expect(200), await request(app).get('/').expect(200)];
        const [, css] = /<style>([\s\S]*?)<\/style>/.exec(answers[0].text);
        assert.equal(answers[0].text, answers[1].text);
        assert.deepEqual(landingPage().styles, [css]);
        assertHardened(answers[0], { csp: pagePolicy([css]) });
        assert.equal(answers[0].headers['cache-control'], LANDING_CACHE);
        assert.doesNotMatch(answers[0].text, /<link|https:\/\/fonts|nonce/);
        assert.match(answers[0].text, /--font-body: system-ui/);
    });

    test('the page policy allows styles by hash only, and nothing but same-origin images', () => {
        assert.equal(styleHash('a { }'), `'sha256-${createHash('sha256').update('a { }').digest('base64')}'`);
        assert.equal(
            pagePolicy(['a { }', 'b { }']),
            `default-src 'none'; style-src ${styleHash('a { }')} ${styleHash('b { }')}; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        );
    });

    test('a hosted font is one change to the font settings, which the page and its policy both follow', () => {
        const hosted = {
            ...PAGE_FONTS,
            body: "'Inter', sans-serif",
            stylesheet: 'https://fonts.example/css?family=Inter',
            styleHosts: ['https://fonts.example'],
            fontHosts: ['https://static.fonts.example'],
        };
        assert.equal(fontLink(PAGE_FONTS), '');
        assert.equal(fontLink(hosted), '<link rel="stylesheet" href="https://fonts.example/css?family=Inter">');
        const page = landingPage(hosted);
        assert.match(page.html, /<link rel="stylesheet" href="https:\/\/fonts\.example\/css\?family=Inter">/);
        assert.match(page.html, /--font-body: 'Inter', sans-serif;/);
        assert.equal(
            pagePolicy(page.styles, hosted),
            `default-src 'none'; style-src ${styleHash(page.styles[0])} https://fonts.example; font-src https://static.fonts.example; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        );
    });
});

describe('cache headers', () => {
    test('anything that does not choose its own lifetime is never stored, problems and old routes included', async () => {
        const answers = await Promise.all(
            [
                '/api/v1/nowhere',
                '/nowhere',
                '/api/v1/users/abc/card.png',
                '/api/v1/users/abc',
                '/auth/me',
                '/health/ready',
            ].map((path) => request(app).get(path)),
        );
        for (const answer of answers) assert.equal(answer.headers['cache-control'], 'no-store', answer.req.path);
    });
});
