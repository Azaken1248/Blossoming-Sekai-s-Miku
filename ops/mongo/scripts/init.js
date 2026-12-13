const fs = require('fs');

const SECRETS = '/run/miku-mongo';
const MEMBER = '127.0.0.1:27017';
const PRIMARY_WAIT_MS = 60000;

const secret = (name) => fs.readFileSync(`${SECRETS}/${name}`, 'utf8').trim();

const hello = () => db.adminCommand({ hello: 1 });

if (!hello().setName) {
    rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: MEMBER }] });
}

const waitUntil = Date.now() + PRIMARY_WAIT_MS;
while (!hello().isWritablePrimary) {
    if (Date.now() > waitUntil) throw new Error('rs0 did not elect a primary in time');
    sleep(500);
}

const admin = db.getSiblingDB('admin');
const adminPassword = secret('admin-password');
try {
    admin.auth('admin', adminPassword);
} catch {
    admin.createUser({ user: 'admin', pwd: adminPassword, roles: ['root'] });
    admin.auth('admin', adminPassword);
}

const sekai = db.getSiblingDB('sekai');
const mikuPassword = secret('miku-password');
const roles = [
    { role: 'readWrite', db: 'sekai' },
    { role: 'readWrite', db: 'sekai_rehearsal' },
];
if (sekai.getUser('miku')) {
    sekai.updateUser('miku', { pwd: mikuPassword, roles });
} else {
    sekai.createUser({ user: 'miku', pwd: mikuPassword, roles });
}

const migratePassword = secret('migrate-password');
const migrateRoles = [
    { role: 'readWrite', db: 'sekai' },
    { role: 'dbAdmin', db: 'sekai' },
    { role: 'readWrite', db: 'sekai_rehearsal' },
    { role: 'dbAdmin', db: 'sekai_rehearsal' },
];
if (sekai.getUser('miku-migrate')) {
    sekai.updateUser('miku-migrate', { pwd: migratePassword, roles: migrateRoles });
} else {
    sekai.createUser({ user: 'miku-migrate', pwd: migratePassword, roles: migrateRoles });
}

print(`ready: ${rs.status().set} primary ${hello().me}, users admin, miku and miku-migrate`);
