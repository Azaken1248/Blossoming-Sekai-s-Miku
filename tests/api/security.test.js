import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { API_POLICY, CARD_SVG_POLICY, HSTS_MAX_AGE, pagePolicy } from '../../API/security.ts';
import { fontLink, PAGE_FONTS } from '../../API/views/fonts.ts';
import { landingPage } from '../../API/views/landing.ts';

let app;

before(async () => {
    ({ default: app } = await import('../../API/app.ts'));
});

const NONCE = /^[A-Za-z0-9+/]{22}==$/;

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

    test('the landing page styles only with a fresh nonce and loads no fonts from elsewhere', async () => {
        const nonces = [];
        for (let call = 0; call < 2; call += 1) {
            const response = await request(app).get('/').expect(200);
            const [, nonce] = /<style nonce="([^"]+)">/.exec(response.text);
            assert.match(nonce, NONCE);
            assertHardened(response, { csp: pagePolicy(nonce) });
            assert.doesNotMatch(response.text, /<link|https:\/\/fonts/);
            assert.match(response.text, /--font-body: system-ui/);
            nonces.push(nonce);
        }
        assert.notEqual(nonces[0], nonces[1]);
    });

    test('the page policy allows styles by nonce only, and nothing but same-origin images', () => {
        assert.equal(
            pagePolicy('n'),
            "default-src 'none'; style-src 'nonce-n'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        );
        assert.equal(
            CARD_SVG_POLICY,
            "default-src 'none'; img-src data: https://cdn.discordapp.com https://api.dicebear.com; frame-ancestors 'none'",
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
        assert.match(
            landingPage('n', hosted),
            /<link rel="stylesheet" href="https:\/\/fonts\.example\/css\?family=Inter">/,
        );
        assert.match(landingPage('n', hosted), /--font-body: 'Inter', sans-serif;/);
        assert.equal(
            pagePolicy('n', hosted),
            "default-src 'none'; style-src 'nonce-n' https://fonts.example; font-src https://static.fonts.example; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        );
    });
});
