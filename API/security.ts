import { createHash } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import helmet from 'helmet';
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

export interface Page {
    readonly html: string;
    readonly styles: readonly string[];
}

export const styleHash = (css: string): string =>
    `'sha256-${createHash('sha256').update(css, 'utf8').digest('base64')}'`;

export const pagePolicy = (styles: readonly string[], fonts: PageFonts = PAGE_FONTS): string =>
    [
        "default-src 'none'",
        `style-src ${sources(styles.map(styleHash), fonts.styleHosts)}`,
        ...(fonts.fontHosts.length ? [`font-src ${sources(fonts.fontHosts)}`] : []),
        "img-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ].join('; ');

export const sendPage = (res: Response, page: Page, fonts: PageFonts = PAGE_FONTS): void => {
    res.setHeader('Content-Security-Policy', pagePolicy(page.styles, fonts));
    res.type('html').send(page.html);
};

export const embeddable = (res: Response): void => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
};
