import { say } from '../../Config/lines.ts';

export const commandFailed = () => ({ content: say('error.command') });
export const componentFailed = () => ({ content: say('error.button') });
