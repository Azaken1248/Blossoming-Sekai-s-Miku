import { COMMAND_LINES } from './lines/commands.ts';
import { GENERAL_LINES } from './lines/general.ts';
import { HIATUS_LINES } from './lines/hiatus.ts';
import { MEMBER_LINES } from './lines/members.ts';
import { PROFILE_LINES } from './lines/profile.ts';
import { REFUSAL_LINES } from './lines/refusals.ts';
import { REQUEST_LINES } from './lines/requests.ts';
import { TASK_LINES } from './lines/tasks.ts';

export const LINE_GROUPS = [
    { title: 'Tasks and reminders', lines: TASK_LINES },
    { title: 'Submissions, extensions and requests', lines: REQUEST_LINES },
    { title: 'Hiatus', lines: HIATUS_LINES },
    { title: 'Members, strikes and visibility', lines: MEMBER_LINES },
    { title: 'Profiles, cards and availability', lines: PROFILE_LINES },
    { title: 'Refusals', lines: REFUSAL_LINES },
    { title: 'Help and command hints', lines: COMMAND_LINES },
    { title: 'Everything else', lines: GENERAL_LINES },
] as const;

export const LINES = {
    ...TASK_LINES,
    ...REQUEST_LINES,
    ...HIATUS_LINES,
    ...MEMBER_LINES,
    ...PROFILE_LINES,
    ...REFUSAL_LINES,
    ...COMMAND_LINES,
    ...GENERAL_LINES,
};

type NamesIn<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}` ? Name | NamesIn<Rest> : never;

export type LineKey = keyof typeof LINES;
type LineValues<Key extends LineKey> = Readonly<Record<NamesIn<(typeof LINES)[Key]['text']>, string | number>>;
type Given<Key extends LineKey> = [keyof LineValues<Key>] extends [never] ? [] : [values: LineValues<Key>];

const VALUE = /\{(\w+)\}/g;

type Values = Readonly<Record<string, string | number>>;

const fill = (text: string, values: Values): string =>
    text.replace(VALUE, (_whole, name: string) => String(values[name]));

export const say = <Key extends LineKey>(key: Key, ...given: Given<Key>): string => {
    const [values = {}] = given as readonly [Values?];
    return fill(LINES[key].text, values);
};
