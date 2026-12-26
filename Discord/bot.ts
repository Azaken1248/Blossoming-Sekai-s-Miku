import type { AddressInfo } from 'node:net';
import { Client, GatewayIntentBits, Partials } from 'discord.js';
import { readVariable, requiredVariable } from '../Config/variables.ts';
import connectDB, { disconnectDB, isDatabaseConnected } from '../DB/db.js';
import { createCrashHandler, onCrash } from '../Runtime/crash.ts';
import { close, createHealthServer, listen } from '../Runtime/healthServer.ts';
import { logger } from '../Runtime/logger.ts';
import { flushReports, reportError, startReporting } from '../Runtime/report.ts';
import { createShutdown, onSignals } from '../Runtime/shutdown.ts';
import { VERSION } from '../Runtime/version.ts';
import { cacheOptions } from './cacheLimits.ts';
import { discordAgent } from './connection.ts';
import { syncMembers, watchMembers } from './memberSync.ts';
import { MEMBER_MENTIONS } from './mentions.ts';
import { registerCommands } from './registration.ts';
import { type IncomingInteraction, routeInteraction } from './router.ts';
import { IDLE_SCHEDULER, type Scheduler, type SchedulerClient, schedulerHealthy, startScheduler } from './scheduler.ts';

const exit = (code: number) => process.exit(code);

startReporting('bot');
const guildId = requiredVariable('GUILD_ID');
const shutdown = createShutdown({ logger, exit, flush: () => flushReports(2000) });
onSignals(shutdown);
onCrash(createCrashHandler({ logger, report: reportError, flush: flushReports, exit }));

logger.info({ event: 'startup.begin', version: VERSION });
await connectDB();

const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
    partials: [Partials.GuildMember],
    allowedMentions: MEMBER_MENTIONS,
    rest: { agent: discordAgent },
    ...cacheOptions(),
});
let scheduler: Scheduler = IDLE_SCHEDULER;

const health = createHealthServer(() => {
    const checks = {
        discord: client.isReady(),
        database: isDatabaseConnected(),
        scheduler: schedulerHealthy(scheduler, Date.now()),
    };
    return { ready: Object.values(checks).every(Boolean), checks };
});
await listen(health, readVariable('BOT_HEALTH_PORT'), '127.0.0.1');
logger.info({ event: 'health.listening', port: (health.address() as AddressInfo).port });

shutdown.add({ name: 'scheduler', run: () => scheduler.stop() });
shutdown.add({ name: 'discord', run: () => client.destroy() });
shutdown.add({ name: 'health', run: () => close(health) });
shutdown.add({ name: 'database', run: disconnectDB });

client.once('clientReady', async (ready) => {
    logger.info({ event: 'discord.ready', botUserId: ready.user.id });
    await registerCommands(ready.user.id, guildId);
    scheduler = await startScheduler(ready as unknown as SchedulerClient, guildId);
    void syncMembers(guildId);
    logger.info({ event: 'startup.ready' });
});

watchMembers(client, guildId);

client.on('interactionCreate', (interaction) =>
    shutdown.stopping() ? undefined : routeInteraction(interaction as unknown as IncomingInteraction),
);

client.login(requiredVariable('BOT_TOKEN')).catch(async (err: unknown) => {
    if (shutdown.stopping()) return;
    logger.fatal({ event: 'startup.login_failed', err });
    reportError(err, { event: 'startup.login_failed' });
    await flushReports(2000);
    exit(1);
});
