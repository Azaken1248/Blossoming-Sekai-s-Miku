import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { SearchTooLongError } from '../../Services/index.ts';
import { QueryError } from '../../Utils/domain/analyticsQuery.ts';
import { CursorError } from '../../Utils/domain/cursor.ts';
import { DomainError } from '../../Utils/domain/errors.ts';
import { INTERNAL, notFound, problem, PROBLEM_BASE, problemFor, ProblemError } from '../../API/v1/problem.ts';

const summary = (answer) => [answer.status, answer.code, answer.title, answer.detail];

describe('problem', () => {
    test('builds the type from the code, and leaves out what is not given', () => {
        assert.equal(PROBLEM_BASE, 'https://sekaiapi.azaken.com/problems/');
        assert.deepEqual(problem(409, 'TASK_NOT_OPEN', 'Closed'), {
            type: 'https://sekaiapi.azaken.com/problems/task-not-open',
            title: 'Closed',
            status: 409,
            code: 'TASK_NOT_OPEN',
        });
        assert.deepEqual(problem(400, 'X', 'T', 'D', [{ path: 'body.a', message: 'm' }]), {
            type: 'https://sekaiapi.azaken.com/problems/x',
            title: 'T',
            status: 400,
            code: 'X',
            detail: 'D',
            errors: [{ path: 'body.a', message: 'm' }],
        });
        const error = notFound('Member');
        assert.ok(error instanceof ProblemError);
        assert.deepEqual([error.name, error.message], ['ProblemError', 'Member not found']);
        assert.deepEqual(summary(error.problem), [404, 'NOT_FOUND', 'Member not found', undefined]);
    });
});

describe('problemFor', () => {
    test('maps every domain refusal the API can meet', () => {
        const cases = [
            [
                new DomainError('MEMBER_NOT_FOUND'),
                [404, 'MEMBER_NOT_FOUND', 'Member not found', 'Create the member first.'],
            ],
            [
                new DomainError('MEMBER_DEBOARDED'),
                [409, 'MEMBER_DEBOARDED', 'Member has been deboarded', 'A deboarded member cannot get new tasks.'],
            ],
            [
                new DomainError('ROLE_UNKNOWN', { roleCategoryId: '42' }),
                [400, 'ROLE_UNKNOWN', 'Unknown role', 'No role has the id 42.'],
            ],
            [
                new DomainError('TASK_TYPE_INVALID', { taskType: 'mv', roleName: 'VA', validTasks: ['skit', 'story'] }),
                [
                    400,
                    'TASK_TYPE_INVALID',
                    'Task type not valid for this role',
                    '"mv" is not a VA task. Use one of: skit, story, or custom with deadlineHours.',
                ],
            ],
            [
                new DomainError('CUSTOM_DURATION_REQUIRED'),
                [400, 'CUSTOM_DURATION_REQUIRED', 'Custom tasks need deadlineHours', undefined],
            ],
            [
                new DomainError('ALREADY_EXTENDED'),
                [409, 'ALREADY_EXTENDED', 'No extensions left', 'This task has used all of its extensions.'],
            ],
            [
                new DomainError('TASK_CHANGED'),
                [409, 'TASK_CHANGED', 'Task changed', 'Another request changed this task; read it again and retry.'],
            ],
            [
                new DomainError('ROLE_NAME_MISMATCH', { roleName: 'Lead VA', expected: 'VA' }),
                [
                    400,
                    'ROLE_NAME_MISMATCH',
                    'Role name does not match the role',
                    '"Lead VA" is not the name of this role, which is VA. Send VA or leave roleName out.',
                ],
            ],
            [new DomainError('TASK_NOT_FOUND'), [404, 'TASK_NOT_FOUND', 'Task not found', undefined]],
            [
                new DomainError('TASK_PAUSED'),
                [
                    409,
                    'TASK_PAUSED',
                    'Task is paused',
                    'The member is on hiatus; the task has no deadline until they return.',
                ],
            ],
        ];
        for (const [error, expected] of cases) assert.deepEqual(summary(problemFor(error)), expected, error.code);
    });

    test('a domain refusal with no API meaning is an internal error', () => {
        assert.equal(problemFor(new DomainError('TASK_GONE')), INTERNAL);
        assert.deepEqual(summary(INTERNAL), [500, 'INTERNAL', 'Something went wrong on our side', undefined]);
    });

    test('maps query, search, cursor, id and body problems, and nothing else', () => {
        assert.deepEqual(summary(problemFor(new QueryError('bad sort'))), [
            400,
            'BAD_QUERY',
            'Query not valid',
            'bad sort',
        ]);
        assert.deepEqual(summary(problemFor(new SearchTooLongError(100))).slice(0, 2), [400, 'BAD_QUERY']);
        assert.deepEqual(summary(problemFor(new CursorError('old'))), [400, 'BAD_CURSOR', 'Cursor not valid', 'old']);
        assert.deepEqual(summary(problemFor(Object.assign(new Error('x'), { name: 'CastError' }))), [
            400,
            'BAD_ID',
            'Id not valid',
            undefined,
        ]);
        assert.deepEqual(summary(problemFor({ type: 'entity.parse.failed' })).slice(0, 2), [400, 'MALFORMED_BODY']);
        assert.deepEqual(summary(problemFor({ type: 'entity.too.large' })).slice(0, 2), [413, 'BODY_TOO_LARGE']);
        assert.equal(problemFor({ type: 'stream.encoding.unsupported' }), INTERNAL);
        assert.equal(problemFor(new Error('boom')), INTERNAL);
        assert.equal(problemFor(null), INTERNAL);
        const own = problem(418, 'TEAPOT', 'Teapot');
        assert.equal(problemFor(new ProblemError(own)), own);
    });
});
