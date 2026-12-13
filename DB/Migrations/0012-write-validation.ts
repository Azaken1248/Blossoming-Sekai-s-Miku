import type { Db, Document } from 'mongodb';
import { MigrationCheckError, requireNone } from './checks.ts';
import type { Migration } from './types.ts';

const COMPLETION_RECORDED_FROM = new Date('2026-11-25T00:00:00.000Z');

const text = { bsonType: 'string', minLength: 1 };
const flag = { bsonType: 'bool' };
const dateOrNull = { bsonType: ['date', 'null'] };

const taskShape = {
    bsonType: 'object',
    required: [
        'userId',
        'discordUserId',
        'roleCategoryId',
        'roleName',
        'taskType',
        'status',
        'assignedAt',
        'deadline',
        'durationMs',
        'extensionCount',
        'firstReminderSent',
        'finalReminderSent',
    ],
    properties: {
        userId: { bsonType: 'objectId' },
        discordUserId: text,
        roleCategoryId: text,
        roleName: text,
        taskType: text,
        status: { enum: ['PENDING', 'COMPLETED', 'LATE', 'EXCUSED'] },
        assignedAt: { bsonType: 'date' },
        deadline: dateOrNull,
        pausedAt: dateOrNull,
        completedAt: dateOrNull,
        durationMs: { bsonType: 'number', minimum: 0, exclusiveMinimum: true },
        extensionCount: { bsonType: 'number', minimum: 0, maximum: 2 },
        customExtension: { bsonType: ['number', 'null'] },
        firstReminderSent: flag,
        finalReminderSent: flag,
        lateNotice: flag,
        lateStrikes: { bsonType: 'number', minimum: 0 },
    },
};

const memberShape = {
    bsonType: 'object',
    required: ['discordId', 'strikes', 'isOnHiatus', 'isDeboarded', 'profileVisibility'],
    properties: {
        discordId: text,
        username: { bsonType: ['string', 'null'] },
        strikes: { bsonType: 'number', minimum: 0, maximum: 3 },
        isOnHiatus: flag,
        isDeboarded: flag,
        profileVisibility: { enum: ['public', 'private'] },
        roles: { bsonType: 'array', items: { bsonType: 'string' } },
        deboardedAt: dateOrNull,
    },
};

export const RULES: Readonly<Record<'assignments' | 'users', Document>> = {
    assignments: {
        $and: [
            { $jsonSchema: taskShape },
            {
                $or: [
                    { status: { $ne: 'PENDING' } },
                    { deadline: { $type: 'date' }, pausedAt: null },
                    { deadline: null, pausedAt: { $type: 'date' } },
                ],
            },
            { $or: [{ status: 'PENDING' }, { pausedAt: null }] },
            {
                $or: [
                    { status: { $ne: 'COMPLETED' } },
                    { completedAt: { $type: 'date' } },
                    { createdAt: { $lt: COMPLETION_RECORDED_FROM } },
                ],
            },
        ],
    },
    users: { $jsonSchema: memberShape },
};

const NAMES = Object.keys(RULES) as (keyof typeof RULES)[];

const DEFAULTS: Readonly<Record<keyof typeof RULES, Readonly<Record<string, unknown>>>> = {
    assignments: { extensionCount: 0, firstReminderSent: false, finalReminderSent: false },
    users: { strikes: 0, isOnHiatus: false, isDeboarded: false, profileVisibility: 'private' },
};

const fillDefaults = async (db: Db) => {
    for (const name of NAMES) {
        for (const [field, value] of Object.entries(DEFAULTS[name])) {
            await db.collection(name).updateMany({ [field]: { $exists: false } }, { $set: { [field]: value } });
        }
    }
};

const requireAllPass = async (db: Db) => {
    for (const name of NAMES)
        await requireNone(db.collection(name), { $nor: [RULES[name]] }, `${name} breaking the rules`);
};

const setRules = async (db: Db, name: string, validator: Document) => {
    const exists = (await db.listCollections({ name }, { nameOnly: true }).toArray()).length > 0;
    const options = { validator, validationLevel: 'strict', validationAction: 'error' } as const;
    if (exists) await db.command({ collMod: name, ...options });
    else await db.createCollection(name, options);
};

const rulesOf = async (db: Db, name: string): Promise<Document | undefined> => {
    const [info] = await db.listCollections({ name }).toArray();
    const validator = (info as { readonly options?: { readonly validator?: Document } } | undefined)?.options
        ?.validator;
    return validator && Object.keys(validator).length > 0 ? validator : undefined;
};

const migration: Migration = {
    id: '0012-write-validation',
    description: 'Fill missing defaults, then make MongoDB reject task and member writes that break the rules',
    up: async ({ db }) => {
        await fillDefaults(db);
        await requireAllPass(db);
        for (const name of NAMES) await setRules(db, name, RULES[name]);
    },
    down: async ({ db }) => {
        for (const name of NAMES) {
            if ((await db.listCollections({ name }, { nameOnly: true }).toArray()).length > 0) {
                await db.command({ collMod: name, validator: {}, validationLevel: 'off' });
            }
        }
    },
    verify: async ({ db }, direction) => {
        const wrong = [];
        for (const name of NAMES)
            if (((await rulesOf(db, name)) === undefined) === (direction === 'up')) wrong.push(name);
        if (wrong.length > 0)
            throw new MigrationCheckError(
                `collections with rules in the wrong state (${wrong.join(', ')})`,
                wrong.length,
            );
        if (direction === 'up') await requireAllPass(db);
    },
};

export default migration;
