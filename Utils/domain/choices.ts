import { CUSTOM_TASK_TYPE, type RoleRules } from './model.ts';

export const MAX_CHOICES = 25;

export interface Choice {
    readonly name: string;
    readonly value: string;
}

export const choiceLabel = (value: string): string =>
    value === 'BOT DEV' ? 'Bot Dev' : value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

export const OWN_ROLE_MARK = ' (their role)';

const matching = (typed: string) => {
    const wanted = typed.trim().toLowerCase();
    return ({ name, value }: Choice): boolean =>
        name.toLowerCase().includes(wanted) || value.toLowerCase().includes(wanted);
};

const alphabetical = (names: Iterable<string>): string[] => [...new Set(names)].sort((a, b) => a.localeCompare(b));

export const roleChoices = (rules: RoleRules, typed: string, held: readonly string[] = []): Choice[] => {
    const names = alphabetical(Object.values(rules).map((rule) => rule.name));
    const own = names.filter((name) => held.includes(name));
    const others = names.filter((name) => !held.includes(name));
    return [
        ...own.map((name) => ({ name: `${choiceLabel(name)}${OWN_ROLE_MARK}`, value: name })),
        ...others.map((name) => ({ name: choiceLabel(name), value: name })),
    ]
        .filter(matching(typed))
        .slice(0, MAX_CHOICES);
};

export const taskChoices = (rules: RoleRules, roleName: string | null, typed: string): Choice[] => {
    const all = Object.values(rules);
    const forRole = all.filter((rule) => rule.name === roleName);
    const types = alphabetical((forRole.length > 0 ? forRole : all).flatMap((rule) => Object.keys(rule.tasks)));
    return [...types, CUSTOM_TASK_TYPE]
        .map((type) => ({ name: choiceLabel(type), value: type }))
        .filter(matching(typed))
        .slice(0, MAX_CHOICES);
};
