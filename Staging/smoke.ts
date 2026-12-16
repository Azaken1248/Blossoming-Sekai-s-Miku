import type { Db } from 'mongodb';
import { crewRoleIdsOf, type GuildSettings, type RoleSetting } from '../Config/guildSettings.ts';
import { readVariable, requiredVariable } from '../Config/variables.ts';
import { isHealthy } from '../Runtime/healthcheck.ts';
import { describeAddress } from '../Runtime/serverAddress.ts';
import { apiChecks } from './apiChecks.ts';
import { type Check, runChecks } from './checks.ts';
import { discordChecks, type DiscordGet } from './discordChecks.ts';
import { flowChecks, type ServicesUsed } from './flowChecks.ts';
import { sampleId } from './world.ts';

const KEY_NAME = 'staging-check';
const RULES_MEMBER = sampleId(900);
const API_MEMBER = sampleId(901);
const CHECK_MEMBERS = { $in: [RULES_MEMBER, API_MEMBER] };

export const removeCheckData = async (db: Db): Promise<void> => {
    await db.collection('users').deleteMany({ discordId: CHECK_MEMBERS });
    await db.collection('assignments').deleteMany({ discordUserId: CHECK_MEMBERS });
    await db.collection('taskrequests').deleteMany({ discordId: CHECK_MEMBERS });
    await db.collection('hiatusrequests').deleteMany({ discordId: CHECK_MEMBERS });
    await db.collection('apikeys').deleteMany({ name: KEY_NAME });
    await db.collection('auditevents').deleteMany({
        $or: [{ 'target.discordId': CHECK_MEMBERS }, { 'target.keyName': KEY_NAME }],
    });
};

const processChecks = (env: NodeJS.ProcessEnv): Check[] =>
    (['bot', 'api'] as const).map((target) => ({
        name: `The ${target === 'bot' ? 'bot' : 'API'} is ready`,
        run: async () => {
            if (!(await isHealthy(target, env))) throw new Error('/health/ready did not answer 200');
        },
    }));

export interface SmokeTools {
    readonly db: Db;
    readonly services: ServicesUsed;
    readonly settings: GuildSettings;
    readonly discord: DiscordGet;
    readonly env: NodeJS.ProcessEnv;
    readonly print: (line: string) => void;
}

const firstCrewTask = (settings: GuildSettings) => {
    const role = settings.roles.find(({ id }) => id === crewRoleIdsOf(settings)[0]) as RoleSetting;
    return { role, taskType: Object.keys(role.tasks)[0] as string };
};

export const smoke = async ({ db, services, settings, discord, env, print }: SmokeTools): Promise<boolean> => {
    await removeCheckData(db);
    try {
        const { token } = await services.apiKeyService.create(KEY_NAME, 'read,write');
        const { role, taskType } = firstCrewTask(settings);
        const base = describeAddress(readVariable('HOST', env), readVariable('PORT', env));
        return await runChecks(
            [
                ...processChecks(env),
                ...discordChecks(discord, requiredVariable('GUILD_ID', env), settings),
                ...apiChecks({ base, key: token }, { discordId: API_MEMBER, roleCategoryId: role.id, taskType }),
                ...flowChecks(services, {
                    discordId: RULES_MEMBER,
                    roleName: role.name,
                    roleId: role.id,
                    taskType,
                }),
            ],
            print,
        );
    } finally {
        await removeCheckData(db);
    }
};
