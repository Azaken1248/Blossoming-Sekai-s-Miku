import type * as services from '../Services/index.ts';
import type { SubmissionOutcome } from '../Services/submissionService.ts';
import type { Task } from '../Utils/domain/model.ts';
import { type Check, expect } from './checks.ts';

export type ServicesUsed = Pick<
    typeof services,
    | 'apiKeyService'
    | 'approvalService'
    | 'assignmentService'
    | 'extensionService'
    | 'hiatusService'
    | 'memberService'
    | 'strikeService'
    | 'submissionService'
>;

export interface Flow {
    readonly discordId: string;
    readonly roleName: string;
    readonly roleId: string;
    readonly taskType: string;
}

const DECIDER = 'staging-check';

const refusal = async (work: Promise<unknown>): Promise<unknown> =>
    work.then(
        () => 'accepted',
        (error: unknown) => (error as { readonly code?: unknown }).code,
    );

const deadlineOf = (task: { readonly deadline: Date | null } | null): number => Number(task?.deadline);

const extendAndSubmit = async (services: ServicesUsed, { discordId }: Flow, task: Task) => {
    const { extensionService, approvalService, submissionService } = services;
    const asked = await extensionService.request({ discordId, requestedBy: discordId, reason: 'staging check' });
    const extended = await approvalService.approveExtension(asked, DECIDER);
    expect(deadlineOf(extended) - deadlineOf(task), asked.extensionMs, 'how far the deadline moved');
    const submission = { discordId, requestedBy: discordId, taskId: task.id };
    const submitted = (await submissionService.request(submission)) as Extract<SubmissionOutcome, { kind: 'request' }>;
    await approvalService.approveSubmission(submitted, DECIDER);
    expect(await refusal(approvalService.approveSubmission(submitted, DECIDER)), 'REQUEST_DECIDED', 'a second yes');
    expect(
        (await approvalService.find('submission', submitted.request.id)).task?.status,
        'COMPLETED',
        'the approved task',
    );
};

const pauseAndResume = async (services: ServicesUsed, { discordId }: Flow, task: Task) => {
    const { hiatusService, extensionService, approvalService } = services;
    const deadlineNow = async () => (await approvalService.find('extension', task.id)).task?.deadline;
    const request = await hiatusService.request({ discordId, reason: 'staging check', channelId: null });
    expect((await hiatusService.decide(request.id, 'approve', DECIDER)).pausedCount, 1, 'the number of paused tasks');
    expect(await deadlineNow(), null, 'the paused deadline');
    const extension = extensionService.request({ discordId, requestedBy: discordId, reason: 'staging check' });
    expect(await refusal(extension), 'TASK_PAUSED', 'the answer to extending a paused task');
    await hiatusService.end(discordId);
    expect(Number(await deadlineNow()) > Date.now(), true, 'whether the deadline came back');
};

export const flowChecks = (services: ServicesUsed, flow: Flow): Check[] => {
    const { assignmentService, memberService, strikeService } = services;
    const { discordId, roleName, roleId, taskType } = flow;
    const assign = (taskName: string) =>
        assignmentService.assign({ discordId, roleName, roleIds: [roleId], taskType, taskName });
    return [
        {
            name: 'Rules: only an onboarded member gets tasks',
            run: async () => {
                expect(await refusal(assign('refused')), 'MEMBER_NOT_FOUND', 'the answer before onboarding');
                expect((await memberService.onboard(discordId, 'staging_check')).status, 'created', 'onboarding');
            },
        },
        {
            name: 'Rules: assign, extend, submit, approve',
            run: async () => {
                await extendAndSubmit(services, flow, await assign('extended'));
            },
        },
        {
            name: 'Rules: a hiatus pauses tasks and gives them back',
            run: async () => {
                await pauseAndResume(services, flow, await assign('paused'));
            },
        },
        {
            name: 'Rules: a strike is added and removed',
            run: async () => {
                expect((await strikeService.add(discordId)).strikes, 1, 'the strikes after adding one');
                expect((await strikeService.remove(discordId)).strikes, 0, 'the strikes after removing it');
            },
        },
        {
            name: 'Rules: a deboarded member keeps no open tasks and gets no new ones',
            run: async () => {
                await assign('left open');
                expect((await memberService.deboard(discordId, null)).excused.length, 2, 'the tasks closed');
                expect(await refusal(assign('refused')), 'MEMBER_DEBOARDED', 'the answer after deboarding');
            },
        },
    ];
};
