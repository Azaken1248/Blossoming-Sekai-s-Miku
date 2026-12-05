const path = require('node:path');

const shared = {
    interpreter: process.execPath,
    time: false,
    kill_timeout: 12_000,
    exp_backoff_restart_delay: 1_000,
    autorestart: true,
    merge_logs: true,
    env: { FONTCONFIG_FILE: path.join(__dirname, 'Cards', 'fonts.conf') },
};

module.exports = {
    apps: [
        { ...shared, name: 'blossoming-sekai-bot', script: 'bot.js', cwd: __dirname },
        {
            ...shared,
            name: 'miku-sekai-api',
            script: 'api.js',
            cwd: path.join(__dirname, 'API'),
            exec_mode: 'cluster',
            instances: -1,
            wait_ready: true,
            listen_timeout: 30_000,
        },
    ],
};
