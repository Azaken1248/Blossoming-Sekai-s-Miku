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

test('pm2 runs the API as one worker per core but one, and waits for each to listen before the next', () => {
    const { apps } = require('../../ecosystem.config.cjs');
    const [bot, api] = apps;
    assert.deepEqual(
        { exec_mode: api.exec_mode, instances: api.instances, wait_ready: api.wait_ready },
        { exec_mode: 'cluster', instances: -1, wait_ready: true },
    );
    assert.ok(api.listen_timeout > api.kill_timeout);
    assert.deepEqual([bot.exec_mode, bot.instances, bot.wait_ready], [undefined, undefined, undefined]);
});
