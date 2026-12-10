import type { Db } from 'mongodb';
import mongoose from 'mongoose';
import connectDB, { disconnectDB } from '../../DB/db.js';
import type { MigrateOutput } from './main.ts';

export interface OrphanTask {
    readonly _id: unknown;
    readonly discordUserId?: string;
    readonly status?: string;
    readonly taskName?: string;
    readonly taskType?: string;
}

export const findOrphanTasks = (db: Db): Promise<OrphanTask[]> =>
    db
        .collection('assignments')
        .aggregate<OrphanTask>([
            {
                $lookup: {
                    from: 'users',
                    localField: 'userId',
                    foreignField: '_id',
                    as: 'owner',
                    pipeline: [{ $project: { _id: 1 } }],
                },
            },
            { $match: { owner: [] } },
            { $project: { discordUserId: 1, status: 1, taskName: 1, taskType: 1 } },
            { $sort: { _id: 1 } },
        ])
        .toArray();

const describe = ({ _id, discordUserId, status, taskName, taskType }: OrphanTask): string =>
    `${String(_id)}  ${discordUserId ?? '-'}  ${status ?? '-'}  ${taskName || taskType || '-'}`;

export const ORPHANS_USAGE = 'Usage: npm run db:orphans (it takes no arguments)';

export const runOrphansCli = async (args: readonly string[], output: MigrateOutput): Promise<number> => {
    if (args.length > 0) {
        output.error(ORPHANS_USAGE);
        return 1;
    }
    try {
        await connectDB({ checkMigrations: false });
        try {
            const orphans = await findOrphanTasks(mongoose.connection.db as Db);
            for (const orphan of orphans) output.print(describe(orphan));
            output.print(`${String(orphans.length)} task(s) without a member`);
        } finally {
            await disconnectDB();
        }
        return 0;
    } catch (error) {
        const { name, message } = error as Error;
        output.error(`${name}: ${message}`);
        return 1;
    }
};
