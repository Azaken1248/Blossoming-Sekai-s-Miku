const fs = require('fs');

const adminPassword = fs.readFileSync('/run/miku-mongo/admin-password', 'utf8').trim();
db.getSiblingDB('admin').auth('admin', adminPassword);

const result = db.getSiblingDB('sekai_rehearsal').dropDatabase();
print(`sekai_rehearsal dropped: ${result.ok === 1}`);
