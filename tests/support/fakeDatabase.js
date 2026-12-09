import mongoose from 'mongoose';
import { MIGRATIONS } from '../../DB/Migrations/index.ts';

export const historyOf = (ids) => ({
    collection: () => ({
        find: () => ({
            sort: () => ({
                toArray: async () => ids.map((id) => ({ _id: id, appliedAt: new Date(0), ms: 0, backup: 'fake' })),
            }),
        }),
    }),
});

export const connectMigrated = async () => {
    mongoose.connection.db = historyOf(MIGRATIONS.map(({ id }) => id));
    return mongoose;
};
