import { parseArgs } from 'node:util';
import { REST } from 'discord.js';
import type { Db } from 'mongodb';
import mongoose from 'mongoose';
import { envGuildSettings } from '../Config/guildSettings.ts';
import { requiredVariable } from '../Config/variables.ts';
import connectDB, { disconnectDB } from '../DB/db.js';
import { withContext } from '../Runtime/context.ts';
import { stagingDatabase } from './database.ts';
import { describeTask, MOMENTS, moveDeadline, pendingTasks, type Tasks } from './due.ts';
import { addSamples, emptyDatabase } from './reset.ts';
import { smoke } from './smoke.ts';
import type { DiscordGet } from './discordChecks.ts';

export interface StagingOutput {
    print(line: string): void;
    error(line: string): void;
}

export const USAGE = [
    'Usage:',
    '  staging reset                             empty the staging database and add sample members and tasks',
    '  staging smoke                             check the running staging bot and API',
    '  staging due --member <Discord id>         list the pending tasks of a member',
    `  staging due --task <task id> --at ${MOMENTS.join('|')}   move a deadline so the scheduler acts`,
].join('\n');

interface Run {
    readonly db: Db;
    readonly env: NodeJS.ProcessEnv;
    readonly out: StagingOutput;
    readonly discord: DiscordGet;
}

type Command = (run: Run, args: readonly string[]) => Promise<boolean>;

class UsageError extends Error {}

const reset: Command = async ({ db, env, out }) => {
    await emptyDatabase(db);
    const { members, tasks } = await addSamples(envGuildSettings(env).current());
    out.print(`Emptied ${db.databaseName}, then added ${String(members)} sample members and ${String(tasks)} tasks`);
    return true;
};

const runSmoke: Command = async ({ db, env, out, discord }) => {
    const services = await import('../Services/index.ts');
    const settings = envGuildSettings(env).current();
    const passed = await withContext({ cli: 'staging' }, () =>
        smoke({
            db,
            services,
            settings,
            discord,
            env,
            print: (line) => {
                out.print(line);
            },
        }),
    );
    out.print(passed ? 'Every staging check passed' : 'Staging checks failed');
    return passed;
};

const due: Command = async ({ db, out, env }, args) => {
    const { values } = parseArgs({
        args: [...args],
        options: { member: { type: 'string' }, task: { type: 'string' }, at: { type: 'string' } },
    });
    const tasks = db.collection('assignments') as unknown as Tasks;
    if (values.task !== undefined && values.at !== undefined) {
        out.print(
            `Moved: ${describeTask(await moveDeadline(tasks, values.task, values.at, envGuildSettings(env).current().reminders))}`,
        );
        out.print('Restart the staging bot: its scheduler runs once at start.');
        return true;
    }
    if (values.member === undefined) throw new UsageError('Give --member, or --task and --at');
    const found = await pendingTasks(tasks, values.member);
    out.print(found.length === 0 ? 'No pending tasks.' : found.map(describeTask).join('\n'));
    return true;
};

const COMMANDS = new Map<string | undefined, Command>([
    ['reset', reset],
    ['smoke', runSmoke],
    ['due', due],
]);

const botApi = (env: NodeJS.ProcessEnv): DiscordGet => {
    const rest = new REST({ version: '10' }).setToken(requiredVariable('BOT_TOKEN', env));
    return (route) => rest.get(route);
};

export const runStagingCli = async (
    [name, ...args]: readonly string[],
    env: NodeJS.ProcessEnv,
    out: StagingOutput,
    discord: DiscordGet = botApi(env),
): Promise<number> => {
    try {
        const command = COMMANDS.get(name);
        if (!command) throw new UsageError(name === undefined ? 'No command given' : `Unknown command: ${name}`);
        const uri = requiredVariable('MONGO_URI', env);
        stagingDatabase(uri);
        await connectDB({ uri });
        try {
            return (await command({ db: mongoose.connection.db as Db, env, out, discord }, args)) ? 0 : 1;
        } finally {
            await disconnectDB();
        }
    } catch (error) {
        out.error((error as Error).message);
        if (error instanceof UsageError) out.error(USAGE);
        return 1;
    }
};
