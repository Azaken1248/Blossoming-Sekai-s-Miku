import mongoose from 'mongoose';
import { requiredVariable } from '../Config/variables.ts';
import { logger } from '../Runtime/logger.ts';
import { readState } from '../Utils/Migrations/migrator.ts';
import { MIGRATIONS } from './Migrations/index.ts';

export const SERVER_SELECTION_TIMEOUT_MS = 10_000;
export const MAX_POOL_SIZE = 20;

export const requireMigrations = async (db, migrations = MIGRATIONS) => {
    const { pending, unknown } = await readState(db, migrations);
    if (unknown.length > 0) logger.warn({ event: 'db.migrations_unknown', ids: unknown });
    if (pending.length === 0) return true;
    logger.fatal({ event: 'db.migrations_pending', ids: pending }, 'Run npm run migrate -- up before starting');
    process.exit(1);
    return false;
};

/** @param {{ checkMigrations?: boolean, uri?: string | undefined }} [options] */
const connectDB = async ({ checkMigrations = true, uri } = {}) => {
    try {
        await mongoose.connect(uri ?? requiredVariable('MONGO_URI'), {
            serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
            maxPoolSize: MAX_POOL_SIZE,
            autoIndex: false,
            autoCreate: false,
        });
        logger.info({ event: 'db.connected' });
    } catch (err) {
        logger.fatal({ event: 'db.connect_failed', err });
        process.exit(1);
        return;
    }
    if (checkMigrations) await requireMigrations(mongoose.connection.db);
};

export const isDatabaseConnected = () => mongoose.connection.readyState === mongoose.ConnectionStates.connected;

export const disconnectDB = () => mongoose.disconnect();

/**
 * @param {Pick<import('mongoose').Connection, 'readyState' | 'getClient' | 'once'>} connection
 * @returns {Promise<import('mongodb').MongoClient>}
 */
export const connectedClient = (connection = mongoose.connection) => {
    if (connection.readyState === mongoose.ConnectionStates.connected) return Promise.resolve(connection.getClient());
    return new Promise((resolve) => {
        connection.once('connected', () => {
            resolve(connection.getClient());
        });
    });
};

export default connectDB;
