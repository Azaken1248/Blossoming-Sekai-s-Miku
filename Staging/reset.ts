import type { Db } from 'mongodb';
import type { GuildSettings } from '../Config/guildSettings.ts';
import Assignment from '../DB/Schemas/assignment.ts';
import User from '../DB/Schemas/user.ts';
import { HISTORY } from '../Utils/Migrations/migrator.ts';
import { sampleWorld } from './world.ts';

const KEPT = new Set([HISTORY, 'apikeys', 'leases']);

export const emptyDatabase = async (db: Db): Promise<void> => {
    const collections = await db.listCollections({ type: 'collection' }, { nameOnly: true }).toArray();
    for (const { name } of collections) {
        if (!KEPT.has(name) && !name.startsWith('system.')) await db.collection(name).deleteMany({});
    }
};

export interface SampleCounts {
    readonly members: number;
    readonly tasks: number;
}

export const addSamples = async (settings: GuildSettings, now = new Date()): Promise<SampleCounts> => {
    let count = 0;
    const world = sampleWorld(settings, now);
    for (const { member, tasks } of world) {
        const { _id } = await User.create(member);
        await Assignment.create(tasks.map((task) => ({ ...task, userId: _id })));
        count += tasks.length;
    }
    return { members: world.length, tasks: count };
};
