import { say } from '../../Config/lines.ts';
import type { ApprovalAction, CommandName } from '../../Utils/permissions.ts';
import { privately } from './private.ts';

export type Reply = { readonly content: string; readonly flags?: number };

const COMMAND_DENIALS = {
    assign: 'refused.assign',
    bulkassign: 'refused.bulkassign',
    strike: 'refused.strike',
    onboard: 'refused.onboard',
    deboard: 'refused.deboard',
    removetask: 'refused.removetask',
    submit: 'refused.submit',
    extension: 'refused.extension',
    hiatus: 'refused.hiatus',
    endhiatus: 'refused.endhiatus',
} as const satisfies Partial<Record<CommandName, string>>;

const hasDenial = (command: CommandName): command is keyof typeof COMMAND_DENIALS =>
    Object.hasOwn(COMMAND_DENIALS, command);

export const commandDenial = (command: CommandName): Reply => ({
    content: say(hasDenial(command) ? COMMAND_DENIALS[command] : 'refused.other'),
});

export const serverOnly = (): Reply => ({ content: say('refused.serverOnly') });

export const coolingDown = (command: CommandName, seconds: number): Reply => ({
    content: say('refused.coolingDown', { command, seconds }),
});

export const crewOnly = (command: CommandName): Reply => ({ content: say('refused.crewOnly', { command }) });

const notOnboardedLine = (command: CommandName, self: boolean) => {
    if (self && command === 'hiatus') return 'refused.notOnboardedHiatus';
    return self && command === 'visibility' ? 'refused.notOnboardedVisibility' : 'refused.notOnboarded';
};

export const notOnboarded = (command: CommandName, self: boolean): Reply =>
    privately({ content: say(notOnboardedLine(command, self)) });

type TaskAction = Exclude<ApprovalAction, 'hiatus'>;

const TASK_DECISION_DENIALS = {
    submit: { approve: 'refused.approveSubmission', deny: 'refused.denySubmission' },
    extension: { approve: 'refused.approveExtension', deny: 'refused.denyExtension' },
} as const;

export const taskDecisionDenial = (action: TaskAction, decision: 'approve' | 'deny'): Reply => ({
    content: say(TASK_DECISION_DENIALS[action][decision]),
});

export const hiatusDecisionDenial = (): Reply => ({ content: say('refused.decideHiatus') });
