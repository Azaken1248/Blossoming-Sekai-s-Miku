import mongoose from 'mongoose';
import { requiredVariable } from '../Config/variables.ts';
import { logger } from '../Runtime/logger.ts';

export const SERVER_SELECTION_TIMEOUT_MS = 10_000;
export const MAX_POOL_SIZE = 20;

const connectDB = async () => {
    try {
        await mongoose.connect(requiredVariable('MONGO_URI'), {
            serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
            maxPoolSize: MAX_POOL_SIZE,
        });
        logger.info({ event: 'db.connected' });
    } catch (err) {
        logger.fatal({ event: 'db.connect_failed', err });
        process.exit(1);
    }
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
