import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { logger } from '../../Runtime/logger.ts';
import { reportError } from '../../Runtime/report.ts';
import { type FieldProblem, type Problem, problem, problemFor, ProblemError } from './problem.ts';

type Schema = z.ZodType;

export interface Schemas {
    readonly params?: Schema;
    readonly query?: Schema;
    readonly body?: Schema;
}

type Parsed<S extends Schema | undefined> = S extends Schema ? z.output<S> : undefined;

export interface Input<S extends Schemas> {
    readonly params: Parsed<S['params']>;
    readonly query: Parsed<S['query']>;
    readonly body: Parsed<S['body']>;
}

const PARTS = ['params', 'query', 'body'] as const;

const parse = (schemas: Schemas, req: Request) => {
    const errors: FieldProblem[] = [];
    const values: Record<string, unknown> = {};
    for (const part of PARTS) {
        const schema = schemas[part];
        if (!schema) continue;
        const result = schema.safeParse(req[part] ?? {});
        if (result.success) values[part] = result.data;
        else {
            for (const issue of result.error.issues) {
                errors.push({ path: [part, ...issue.path.map(String)].join('.'), message: issue.message });
            }
        }
    }
    return { errors, values };
};

export const endpoint =
    <S extends Schemas>(
        schemas: S,
        run: (input: Input<S>, res: Response, req: Request) => Promise<void>,
    ): RequestHandler =>
    async (req, res) => {
        const { errors, values } = parse(schemas, req);
        if (errors.length > 0) {
            throw new ProblemError(problem(400, 'VALIDATION_FAILED', 'Request not valid', undefined, errors));
        }
        await run(values as unknown as Input<S>, res, req);
    };

export const sendData = (res: Response, data: unknown, status = 200): void => {
    res.status(status).json({ data });
};

interface PageOut {
    readonly data: readonly unknown[];
    readonly next: string | null;
}

export const sendPage = (res: Response, { data, next }: PageOut, limit: number, extra = {}): void => {
    res.json({ ...extra, data, page: { next, limit } });
};

export const unknownRoute = (_req: Request, _res: Response, next: NextFunction): void => {
    next(new ProblemError(problem(404, 'NOT_FOUND', 'No such route')));
};

export const sendProblem = (res: Response, answer: Problem): void => {
    res.status(answer.status)
        .type('application/problem+json')
        .json({ ...answer, requestId: String(res.getHeader('X-Request-Id')) });
};

export const problemHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
    const answer = problemFor(error);
    if (answer.status >= 500) {
        logger.error({ event: 'api.failed', route: req.originalUrl.split('?', 1).join(''), err: error });
        reportError(error, { event: 'api.failed' });
    }
    sendProblem(res, answer);
};
