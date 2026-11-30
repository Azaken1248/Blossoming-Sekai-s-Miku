import { randomBytes } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import helmet from 'helmet';
import { IMAGE_HOSTS } from '../Cards/images.ts';
import { PAGE_FONTS, type PageFonts } from './views/fonts.ts';

export const HSTS_MAX_AGE = 63_072_000;

export const API_POLICY = "default-src 'none';frame-ancestors 'none'";

export const securityHeaders: RequestHandler = helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    strictTransportSecurity: { maxAge: HSTS_MAX_AGE, includeSubDomains: false, preload: false },
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    xFrameOptions: { action: 'deny' },
});

const sources = (...lists: readonly (readonly string[])[]) => lists.flat().join(' ');

export const pagePolicy = (nonce: string, fonts: PageFonts = PAGE_FONTS): string =>
    [
        "default-src 'none'",
        `style-src ${sources([`'nonce-${nonce}'`], fonts.styleHosts)}`,
        ...(fonts.fontHosts.length ? [`font-src ${sources(fonts.fontHosts)}`] : []),
        "img-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ].join('; ');

export const CARD_SVG_POLICY = `default-src 'none'; img-src data: ${[...IMAGE_HOSTS].map((host) => `https://${host}`).join(' ')}; frame-ancestors 'none'`;

export const sendPage = (res: Response, render: (nonce: string) => string): void => {
    const nonce = randomBytes(16).toString('base64');
    res.setHeader('Content-Security-Policy', pagePolicy(nonce));
    res.type('html').send(render(nonce));
};

export const embeddable = (res: Response): void => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
};
