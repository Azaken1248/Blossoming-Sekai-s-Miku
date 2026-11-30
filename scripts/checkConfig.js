import '../Config/loadEnv.ts';
import { ROOT_ENV_FILE } from '../Config/loadEnv.ts';
import { findConfigProblems, findConfigWarnings, NEEDS } from '../Config/check.ts';

console.log(`Checking ${ROOT_ENV_FILE}`);
let failed = 0;
for (const kind of Object.keys(NEEDS)) {
    for (const warning of findConfigWarnings(kind)) console.log(`${kind}: warning - ${warning}`);
    const problems = findConfigProblems(kind);
    if (problems.length === 0) {
        console.log(`${kind}: ok`);
        continue;
    }
    failed += 1;
    console.log(`${kind}: ${String(problems.length)} problem(s)`);
    for (const problem of problems) console.log(`  - ${problem}`);
}
process.exitCode = failed === 0 ? 0 : 1;
