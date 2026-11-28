import mongoose from 'mongoose';
import { requiredVariable } from '../Config/variables.ts';

const connectDB = async () => {
    try {
        await mongoose.connect(requiredVariable('MONGO_URI'));
        console.log('MongoDB Connected Successfully');
    } catch (err) {
        console.error('MongoDB Connection Error:', err.message);
        process.exit(1);
    }
};

export default connectDB;
