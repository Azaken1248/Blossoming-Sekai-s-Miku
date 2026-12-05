import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { PRIMARY_DEADLINE_MS, READY_MS } from '../../API/cluster.ts';
import { SHUTDOWN_DEADLINE_MS } from '../../Runtime/shutdown.ts';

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
        assert.equal(app.exp_backoff_restart_delay, 1_000);
        assert.equal(app.autorestart, true);
        assert.equal(app.merge_logs, true);
    }
});

test('pm2 runs the bot as one process with time to shut down', () => {
    const [bot] = require('../../ecosystem.config.cjs').apps;
    assert.equal(bot.kill_timeout, 12_000);
    assert.ok(bot.kill_timeout > SHUTDOWN_DEADLINE_MS);
    assert.deepEqual(
        [bot.exec_mode, bot.instances, bot.wait_ready, bot.treekill],
        [undefined, undefined, undefined, undefined],
    );
});

test('pm2 runs the API as one process on this Node, which starts its own workers and signals them itself', () => {
    const [, api] = require('../../ecosystem.config.cjs').apps;
    assert.deepEqual([api.exec_mode, api.instances], [undefined, undefined]);
    assert.equal(api.treekill, false);
    assert.equal(api.wait_ready, true);
    assert.equal(api.kill_timeout, 15_000);
    assert.ok(api.kill_timeout > PRIMARY_DEADLINE_MS);
    assert.ok(api.listen_timeout > READY_MS);
});
