import connectDB from '../DB/db.js';
import app from './app.ts';
import { describeCorsPolicy } from './corsPolicy.ts';
import { reportApiKeyStatus } from './middleware/requireApiKey.ts';
import { readVariable } from '../Config/variables.ts';
import { describeAddress } from './serverAddress.ts';

const PORT = readVariable('PORT');
const HOST = readVariable('HOST');

void connectDB();

app.listen(PORT, HOST, () => {
    console.log(`API Server running on ${describeAddress(HOST, PORT)}`);
    console.log(describeCorsPolicy());
    reportApiKeyStatus();
});
