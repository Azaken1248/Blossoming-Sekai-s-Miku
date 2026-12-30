import { isNearLimit } from './strikes.ts';

export interface DescriptionFacts {
    readonly username: string;
    readonly strikes: number;
    readonly isOnHiatus: boolean;
    readonly tasksCompleted: number;
    readonly topTaskRoles: readonly string[];
}

const SUPERSTAR_TASKS = 15;

const article = (roles: string) => (/^[aeiou]/i.test(roles) ? 'an' : 'a');

export const describeMember = (
    { username, strikes, isOnHiatus, tasksCompleted, topTaskRoles }: DescriptionFacts,
    strikeLimit: number,
) => {
    if (isOnHiatus) {
        return `✨ ${username} is taking a lil' rest! Miku's saving up the spotlight for their next grand entrance~ 💙`;
    }
    if (isNearLimit(strikes, strikeLimit)) {
        return `💫 ${username} has so much potential! Miku believes in you and your amazing comeback story~ ⭐`;
    }
    if (tasksCompleted >= SUPERSTAR_TASKS) {
        return `🎵 ${username} is a Sekai superstar! Your consistent magic keeps the whole vibe alive~ ✨💖`;
    }
    if (topTaskRoles.length) {
        const roles = topTaskRoles.slice(0, 2).join(' & ');
        return `🌸 ${username} shines brightest as ${article(roles)} ${roles} creator! Miku adores your dedication~ 💚`;
    }
    return `🌟 ${username} is growing brighter every day! Miku can't wait to see what magic you'll create~ 💫`;
};
