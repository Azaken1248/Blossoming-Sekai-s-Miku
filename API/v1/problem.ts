import { SearchTooLongError } from '../../Services/index.ts';
import { QueryError } from '../../Utils/domain/analyticsQuery.ts';
import { CursorError } from '../../Utils/domain/cursor.ts';
import { DomainError, type DomainErrorCode, type DomainErrorDetails } from '../../Utils/domain/errors.ts';

export const PROBLEM_BASE = 'https://sekaiapi.azaken.com/problems/';

export interface FieldProblem {
    readonly path: string;
    readonly message: string;
}

export interface Problem {
    readonly type: string;
    readonly title: string;
    readonly status: number;
    readonly code: string;
    readonly detail?: string;
    readonly errors?: readonly FieldProblem[];
}

export const problem = (
    status: number,
    code: string,
    title: string,
    detail?: string,
    errors?: readonly FieldProblem[],
): Problem => ({
    type: `${PROBLEM_BASE}${code.toLowerCase().replaceAll('_', '-')}`,
    title,
    status,
    code,
    ...(detail === undefined ? {} : { detail }),
    ...(errors === undefined ? {} : { errors }),
});

export class ProblemError extends Error {
    override readonly name = 'ProblemError';
    readonly problem: Problem;

    constructor(answer: Problem) {
        super(answer.title);
        this.problem = answer;
    }
}

export const notFound = (what: string): ProblemError =>
    new ProblemError(problem(404, 'NOT_FOUND', `${what} not found`));

type DomainAnswer<Code extends DomainErrorCode> = (details: DomainErrorDetails[Code]) => Problem;

const DOMAIN_PROBLEMS: { readonly [Code in DomainErrorCode]?: DomainAnswer<Code> } = {
    IDEMPOTENCY_KEY_REUSED: () =>
        problem(
            422,
            'IDEMPOTENCY_KEY_REUSED',
            'Idempotency-Key already used',
            'This key was already used with a different request body.',
        ),
    MEMBER_NOT_FOUND: () => problem(404, 'MEMBER_NOT_FOUND', 'Member not found', 'Create the member first.'),
    MEMBER_DEBOARDED: () =>
        problem(409, 'MEMBER_DEBOARDED', 'Member has been deboarded', 'A deboarded member cannot get new tasks.'),
    ROLE_UNKNOWN: ({ roleCategoryId }) =>
        problem(400, 'ROLE_UNKNOWN', 'Unknown role', `No role has the id ${roleCategoryId}.`),
    ROLE_NAME_MISMATCH: ({ roleName, expected }) =>
        problem(
            400,
            'ROLE_NAME_MISMATCH',
            'Role name does not match the role',
            `"${roleName}" is not the name of this role, which is ${expected}. Send ${expected} or leave roleName out.`,
        ),
    TASK_TYPE_INVALID: ({ taskType, roleName, validTasks }) =>
        problem(
            400,
            'TASK_TYPE_INVALID',
            'Task type not valid for this role',
            `"${taskType}" is not a ${roleName} task. Use one of: ${validTasks.join(', ')}, or custom with deadlineHours.`,
        ),
    CUSTOM_DURATION_REQUIRED: () => problem(400, 'CUSTOM_DURATION_REQUIRED', 'Custom tasks need deadlineHours'),
    ALREADY_EXTENDED: () =>
        problem(409, 'ALREADY_EXTENDED', 'No extensions left', 'This task has used all of its extensions.'),
    TASK_CHANGED: () =>
        problem(409, 'TASK_CHANGED', 'Task changed', 'Another request changed this task; read it again and retry.'),
    TASK_NOT_FOUND: () => problem(404, 'TASK_NOT_FOUND', 'Task not found'),
    TASK_PAUSED: () =>
        problem(
            409,
            'TASK_PAUSED',
            'Task is paused',
            'The member is on hiatus; the task has no deadline until they return.',
        ),
};

const domainProblem = (error: DomainError): Problem | null => {
    const answer = DOMAIN_PROBLEMS[error.code] as ((details: unknown) => Problem) | undefined;
    return answer ? answer(error.details) : null;
};

const TIME_LIMIT_CODE = 50;

export const isTooSlow = (error: unknown) => (error as { readonly code?: unknown } | null)?.code === TIME_LIMIT_CODE;

export const TOO_SLOW = problem(
    503,
    'QUERY_TOO_SLOW',
    'Query took too long',
    'Narrow the filters, for example with a date range, and try again.',
);

const isCastError = (error: unknown) => (error as { readonly name?: unknown } | null)?.name === 'CastError';

const parserProblem = (error: unknown): Problem | null => {
    const type = (error as { readonly type?: unknown } | null)?.type;
    if (type === 'entity.parse.failed') return problem(400, 'MALFORMED_BODY', 'Request body is not valid JSON');
    if (type === 'entity.too.large') return problem(413, 'BODY_TOO_LARGE', 'Request body is too large');
    return null;
};

export const INTERNAL = problem(500, 'INTERNAL', 'Something went wrong on our side');

export const problemFor = (error: unknown): Problem => {
    if (error instanceof ProblemError) return error.problem;
    if (error instanceof DomainError) return domainProblem(error as DomainError) ?? INTERNAL;
    if (error instanceof QueryError) return problem(400, 'BAD_QUERY', 'Query not valid', error.message);
    if (error instanceof SearchTooLongError) return problem(400, 'BAD_QUERY', 'Query not valid', error.message);
    if (error instanceof CursorError) return problem(400, 'BAD_CURSOR', 'Cursor not valid', error.message);
    if (isCastError(error)) return problem(400, 'BAD_ID', 'Id not valid');
    if (isTooSlow(error)) return TOO_SLOW;
    return parserProblem(error) ?? INTERNAL;
};
