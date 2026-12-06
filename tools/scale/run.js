import mongoose from 'mongoose';
import Assignment from '../../DB/Schemas/assignment.ts';
import AuditEvent from '../../DB/Schemas/auditEvent.ts';
import User from '../../DB/Schemas/user.ts';
import { createBudget } from './budget.js';
import { auditAt, memberAt, taskAt } from './fixtures.js';
import { createProgressStore } from './progress.js';
import { examined, fullPasses, hotReads, repositoriesAt, schedulerScans, subjectFor, timeRead } from './reads.js';
import { createRate, dropSecondaryIndexes, insertRange } from './seed.js';

const LOG_EVERY_MS = 30_000;

export const createReporter = ({ output, log, clock = () => Date.now() }) => {
    let lastLog = 0;
    const startedAt = new Date(clock()).toISOString();
    return async (fields) => {
        const state = { ...fields, startedAt, updatedAt: new Date(clock()).toISOString(), pid: process.pid };
        await output.state(state);
        if (fields.done === undefined || fields.done === fields.target || clock() - lastLog >= LOG_EVERY_MS) {
            lastLog = clock();
            log({ event: 'scale.progress', ...state });
        }
    };
};

const fill = async ({ name, collection, from, to, make, batch, step, report, save }) => {
    if (from >= to) return;
    const rate = createRate();
    await insertRange({
        collection,
        from,
        to,
        make,
        batch,
        onBatch: async (done) => {
            await save(done);
            await report({ phase: `seeding ${name}`, step: step.name, done, target: to, ...rate(done, to) });
        },
    });
};

const rebuilt = async (model, report, step) => {
    await report({ phase: `building ${model.collection.collectionName} indexes`, step: step.name });
    const started = performance.now();
    await model.createIndexes();
    return Math.round(performance.now() - started);
};

export const seedStep = async ({ step, steps, progress, store, batch, auditPerMember, report }) => {
    const anchor = progress.anchor;
    const indexMs = {};
    await fill({
        name: 'members',
        collection: User.collection,
        from: progress.members,
        to: step.members,
        batch,
        step,
        report,
        make: (index) => memberAt(index, anchor),
        save: (members) => store.save({ members: (progress.members = members) }),
    });
    for (const [name, model, from, to, make] of [
        [
            'audit events',
            AuditEvent,
            progress.audits,
            step.members * auditPerMember,
            (index) => auditAt(index, anchor, auditPerMember),
        ],
        ['tasks', Assignment, progress.tasks, step.tasks, (index) => taskAt(index, anchor, steps)],
    ]) {
        if (from < to) {
            await dropSecondaryIndexes(model.collection);
            const field = model === Assignment ? 'tasks' : 'audits';
            const save = (done) => store.save({ [field]: (progress[field] = done) });
            await fill({ name, collection: model.collection, from, to, make, batch, step, report, save });
        }
        indexMs[model.collection.collectionName] = await rebuilt(model, report, step);
    }
    return indexMs;
};

const timeAll = async (reads, subjects, report, step, phase, guard) => {
    const timings = {};
    for (const [name, read] of Object.entries(reads)) {
        await report({ phase, step: step.name, read: name });
        timings[name] = await timeRead(read, subjects, guard);
    }
    return timings;
};

export const measureStep = async ({ step, anchor, runs, passRuns, report, guard }) => {
    const repositories = repositoriesAt(anchor);
    const hot = hotReads(repositories, anchor);
    const subjects = Array.from({ length: runs }, (_, run) => subjectFor(step, run));
    const heaviest = subjectFor({ members: 1, tasks: step.tasks }, 0);
    const cold = await timeAll(hot, subjects, report, step, 'timing hot reads on a cold cache', guard);
    const warm = await timeAll(hot, subjects, report, step, 'timing hot reads on a warm cache', guard);
    const db = mongoose.connection.db;
    const plans = {};
    for (const [name, read] of Object.entries(hot)) plans[name] = await examined(db, () => guard(() => read(heaviest)));
    return {
        hot: Object.fromEntries(
            Object.entries(warm).map(([name, timing]) => [
                name,
                { ...timing, coldP95: cold[name].p95, ...plans[name] },
            ]),
        ),
        passes: await timeAll(
            fullPasses(repositories),
            subjects.slice(0, passRuns),
            report,
            step,
            'timing full passes',
            guard,
        ),
        scheduler: await timeAll(
            schedulerScans(repositories),
            subjects.slice(0, 1),
            report,
            step,
            'timing the scheduler',
            guard,
        ),
        pending: await Assignment.countDocuments({ status: 'PENDING' }),
    };
};

export const sizesOf = async () => {
    const stats = await mongoose.connection.db.stats();
    const counts = {};
    for (const model of [User, Assignment, AuditEvent])
        counts[model.collection.collectionName] = await model.estimatedDocumentCount();
    return { dataBytes: stats.dataSize, storageBytes: stats.storageSize, indexBytes: stats.indexSize, counts };
};

export const runSteps = async ({ steps, output, log, batch, runs, passRuns, auditPerMember, budgetMs }) => {
    await Promise.all([User.init(), Assignment.init(), AuditEvent.init()]);
    const store = createProgressStore(mongoose.connection.db.collection('scale_progress'));
    const progress = await store.load();
    const report = createReporter({ output, log });
    const { db } = mongoose.connection;
    const guard = createBudget({ admin: db.admin(), database: db.databaseName, budgetMs });
    for (const step of steps) {
        if (await output.hasResult(step.name)) continue;
        const startedAt = performance.now();
        const indexMs = await seedStep({ step, steps, progress, store, batch, auditPerMember, report });
        const seedMs = Math.round(performance.now() - startedAt);
        const measured = await measureStep({ step, anchor: progress.anchor, runs, passRuns, report, guard });
        await output.result(step.name, { step, seedMs, indexMs, sizes: await sizesOf(), ...measured });
        log({ event: 'scale.step_done', step: step.name, seedMs });
    }
    await report({ phase: 'done', step: steps.at(-1).name });
};
