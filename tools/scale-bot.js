import { parseArgs } from 'node:util';
import { Client } from 'discord.js';
import { cacheOptions, IDLE_MS, MEMBERS_KEPT } from '../Discord/cacheLimits.ts';
import { discordIdOf } from './scale/fixtures.js';
import { createOutput } from './scale/progress.js';

const { values } = parseArgs({
    options: {
        out: { type: 'string' },
        checkpoints: { type: 'string', default: '10000,100000,1000000' },
    },
});
if (!values.out) throw new Error('usage: node --expose-gc tools/scale-bot.js --out DIRECTORY');
if (typeof globalThis.gc !== 'function')
    throw new Error('run with node --expose-gc so the heap can be measured after collection');

const MIB = 1024 * 1024;
const BOT_ID = '100000000000000009';
const log = (fields) => console.log(JSON.stringify({ at: new Date().toISOString(), ...fields }));
const checkpoints = values.checkpoints.split(',').map(Number);

let now = Date.now();
const client = new Client({ intents: [], ...cacheOptions(() => now) });
client.user = { id: BOT_ID };
const guild = client.guilds._add({
    id: '100000000000000001',
    name: 'Sekai',
    roles: [],
    channels: [],
    members: [],
    emojis: [],
});

const measure = (label) => {
    globalThis.gc();
    const { heapUsed, rss } = process.memoryUsage();
    const row = {
        label,
        heapMiB: Math.round(heapUsed / MIB),
        rssMiB: Math.round(rss / MIB),
        cachedMembers: guild.members.cache.size,
        cachedUsers: client.users.cache.size,
    };
    log({ event: 'scale.bot_measured', ...row });
    return row;
};

const rows = [measure('empty')];
let added = 0;
for (const checkpoint of checkpoints) {
    for (; added < checkpoint; added += 1) {
        const id = discordIdOf(added);
        guild.members._add({
            user: { id, username: `member${String(added)}` },
            roles: [],
            joined_at: new Date(now).toISOString(),
        });
    }
    rows.push(measure(`${String(checkpoint)} members seen`));
}
now += IDLE_MS;
client.sweepers.sweepGuildMembers(client.sweepers.options.guildMembers.filter());
client.sweepers.sweepUsers(client.sweepers.options.users.filter());
rows.push(measure('after an idle sweep'));

await createOutput(values.out).named('bot', {
    membersKept: MEMBERS_KEPT,
    rows,
    peakHeapMiB: Math.max(...rows.map((row) => row.heapMiB)),
});
await client.destroy();
