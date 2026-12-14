import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type RequestHandler } from 'express';
import { problem, ProblemError } from '../problem.ts';
import { buildSpec } from './spec.ts';

export const SITE_DIST = fileURLToPath(new URL('../../../docs/api/.vitepress/dist', import.meta.url));
export const ASSET_CACHE = 'public, max-age=31536000, immutable';
export const PAGE_CACHE = 'public, max-age=300';
export const NOT_BUILT = problem(
    503,
    'DOCS_NOT_BUILT',
    'The API reference has not been built',
    'Run npm run docs:build on the server.',
);

const hash = (text: string) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
const STYLE_ATTRIBUTE = /\sstyle="([^"]*)"/g;
const INJECTED_STYLE = /`(\*,\*::before,\*::after\{[^`]*\})`/g;

export const sitePolicy = (pages: readonly string[], bundles: readonly string[] = []): string => {
    const scripts = new Set(
        pages.flatMap((html) => [...html.matchAll(INLINE_SCRIPT)].map((match) => hash(String(match[1])))),
    );
    const styles = new Set([
        ...pages.flatMap((html) => [...html.matchAll(STYLE_ATTRIBUTE)].map((match) => hash(String(match[1])))),
        ...bundles.flatMap((code) => [...code.matchAll(INJECTED_STYLE)].map((match) => hash(String(match[1])))),
    ]);
    return [
        "default-src 'none'",
        `script-src 'self' ${[...scripts].sort().join(' ')}`.trim(),
        `style-src 'self' 'unsafe-hashes' ${[...styles].sort().join(' ')}`.trim(),
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ].join('; ');
};

const filesIn = (directory: string, extension: string): string[] =>
    readdirSync(directory, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith(extension))
        .map((name) => readFileSync(path.join(directory, name), 'utf8'));

export const docsSite = (directory: string = SITE_DIST): RequestHandler => {
    let served: RequestHandler | null = null;
    return (req, res, next) => {
        if (!served) {
            if (!existsSync(path.join(directory, 'index.html'))) {
                next(new ProblemError(NOT_BUILT));
                return;
            }
            const policy = sitePolicy(filesIn(directory, '.html'), filesIn(directory, '.js'));
            served = express.static(directory, {
                extensions: ['html'],
                fallthrough: true,
                setHeaders: (response, file) => {
                    response.setHeader('Content-Security-Policy', policy);
                    const asset = file.includes(`${path.sep}assets${path.sep}`);
                    response.setHeader('Cache-Control', asset ? ASSET_CACHE : PAGE_CACHE);
                },
            });
        }
        served(req, res, next);
    };
};

const SPEC = JSON.stringify(buildSpec());

export const sendSpec: RequestHandler = (_req, res) => {
    res.type('application/json').send(SPEC);
};
