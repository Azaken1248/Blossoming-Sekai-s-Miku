import { readFileSync } from 'node:fs';
import dotenv from 'dotenv';

const GUILD_VARIABLE =
    /^(LOG_CHANNEL_ID|REMINDER_CHANNEL_ID|APPROVAL_CHANNEL_ID|OWNER_ROLE_ID|MANAGER_ROLE_IDS|ADMIN_USER_IDS|ROLE_ID_\w+)$/;
const example = dotenv.parse(readFileSync(new URL('../../.env.example', import.meta.url)));

for (const [name, value] of Object.entries(example)) {
    if (GUILD_VARIABLE.test(name)) process.env[name] = value;
}
process.env.NODE_DISABLE_COMPILE_CACHE = '1';
process.env.RATE_LIMIT_READS = '100000';
process.env.RATE_LIMIT_WRITES = '100000';
