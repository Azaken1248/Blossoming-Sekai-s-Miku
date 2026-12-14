import '../Config/loadEnv.ts';
import { parseArgs } from 'node:util';
import { MongoClient, ObjectId } from 'mongodb';
import { describeTask, MOMENTS, moveDeadline, pendingTasks, rehearsalDatabase } from './rehearsal/due.js';

const USAGE = `usage: npm run rehearsal:due -- --member DISCORD_ID
       npm run rehearsal:due -- --task TASK_ID --at ${MOMENTS.join('|')}`;

const { values } = parseArgs({
    options: {
        uri: { type: 'string' },
        member: { type: 'string' },
        task: { type: 'string' },
        at: { type: 'string' },
    },
});
if (!values.member && !(values.task && values.at)) throw new Error(USAGE);
const uri = values.uri ?? process.env.MONGO_URI;
const database = rehearsalDatabase(uri);
const client = await MongoClient.connect(uri);
try {
    const tasks = client.db(database).collection('assignments');
    if (values.task) {
        if (!ObjectId.isValid(values.task)) throw new Error(`"${values.task}" is not a task id`);
        const moved = await moveDeadline(tasks, new ObjectId(values.task), values.at);
        console.log(`Moved to the ${values.at} moment: ${describeTask(moved)}`);
        console.log('Restart the test bot: its scheduler runs once at start.');
    } else {
        const found = await pendingTasks(tasks, values.member);
        console.log(found.length === 0 ? 'No pending tasks.' : found.map(describeTask).join('\n'));
    }
} finally {
    await client.close();
}
