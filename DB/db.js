import mongoose from 'mongoose';
import { requiredVariable } from '../Config/variables.ts';
import { logger } from '../Runtime/logger.ts';

export const SERVER_SELECTION_TIMEOUT_MS = 10_000;

const connectDB = async () => {
    try {
        await mongoose.connect(requiredVariable('MONGO_URI'), {
            serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
        });
        logger.info({ event: 'db.connected' });
    } catch (err) {
        logger.fatal({ event: 'db.connect_failed', err });
        process.exit(1);
    }
};

export const isDatabaseConnected = () => mongoose.connection.readyState === mongoose.ConnectionStates.connected;

export const disconnectDB = () => mongoose.disconnect();

export default connectDB;
