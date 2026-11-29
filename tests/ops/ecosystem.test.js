import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '../..');

test('pm2 runs both processes on this Node, without its own timestamps, with time to shut down', () => {
    const { apps } = require('../../ecosystem.config.cjs');
    assert.deepEqual(
        apps.map(({ name, script, cwd }) => ({ name, script, cwd })),
        [
            { name: 'blossoming-sekai-bot', script: 'bot.js', cwd: root },
            { name: 'miku-sekai-api', script: 'api.js', cwd: path.join(root, 'API') },
        ],
    );
    for (const app of apps) {
        assert.equal(app.interpreter, process.execPath);
        assert.equal(app.time, false);
        assert.equal(app.kill_timeout, 12_000);
        assert.ok(app.kill_timeout > 10_000);
        assert.equal(app.exp_backoff_restart_delay, 1_000);
        assert.equal(app.autorestart, true);
        assert.equal(app.merge_logs, true);
    }
});
