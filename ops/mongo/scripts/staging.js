const fs = require('fs');

const SECRETS = '/run/miku-mongo';
const STAGING = 'sekai_staging';

const secret = (name) => fs.readFileSync(`${SECRETS}/${name}`, 'utf8').trim();

db.getSiblingDB('admin').auth('admin', secret('admin-password'));

const staging = db.getSiblingDB(STAGING);
const ensureUser = (user, pwd, roles) => {
    const settings = { pwd, roles: roles.map((role) => ({ role, db: STAGING })) };
    if (staging.getUser(user)) staging.updateUser(user, settings);
    else staging.createUser({ user, ...settings });
};

ensureUser('miku-staging', secret('staging-password'), ['readWrite']);
ensureUser('miku-staging-migrate', secret('staging-migrate-password'), ['readWrite', 'dbAdmin']);

print(`ready: ${STAGING} with miku-staging and miku-staging-migrate, which can open nothing else`);
