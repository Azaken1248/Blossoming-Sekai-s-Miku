import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { scratchDatabase } from './scale/guard.js';
import { stepsFrom } from './scale/plan.js';
import { createOutput } from './scale/progress.js';
import { runSteps } from './scale/run.js';
import { migrateScratch } from './scale/migrate.js';

const { values } = parseArgs({
    options: {
        uri: { type: 'string' },
        out: { type: 'string' },
        steps: { type: 'string' },
        batch: { type: 'string', default: '5000' },
        runs: { type: 'string', default: '50' },
        'pass-runs': { type: 'string', default: '1' },
        'audit-per-member': { type: 'string', default: '10' },
        'budget-seconds': { type: 'string', default: '120' },
    },
});

if (!values.uri || !values.out)
    throw new Error('usage: npm run scale:run -- --uri mongodb://127.0.0.1:PORT/sekai_scale --out DIRECTORY');
scratchDatabase(values.uri);
const log = (fields) => console.log(JSON.stringify({ at: new Date().toISOString(), ...fields }));

await mongoose.connect(values.uri);
try {
    await migrateScratch(mongoose.connection.db);
    await runSteps({
        steps: stepsFrom(values.steps),
        output: createOutput(values.out),
        log,
        batch: Number(values.batch),
        runs: Number(values.runs),
        passRuns: Number(values['pass-runs']),
        auditPerMember: Number(values['audit-per-member']),
        budgetMs: Number(values['budget-seconds']) * 1000,
    });
} finally {
    await mongoose.disconnect();
}
