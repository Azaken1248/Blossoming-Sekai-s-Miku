import { mock } from 'node:test';
import { captureLogs } from './logs.js';

export const loadBot = async (world, { silent = true, login = (token) => Promise.resolve(token) } = {}) => {
    const discord = await import('discord.js');
    const handlers = { on: new Map(), once: new Map() };
    const restCalls = [];
    const logs = captureLogs();

    class FakeClient {
        constructor(options) {
            this.options = options;
            Object.assign(this, world.client);
            world.client = this;
        }

        on(event, handler) {
            handlers.on.set(event, handler);
            return this;
        }

        once(event, handler) {
            handlers.once.set(event, handler);
            return this;
        }

        isReady() {
            return true;
        }

        destroy() {
            return Promise.resolve();
        }

        login(token) {
            this.token = token;
            return login(token);
        }
    }

    const registered = new Map();

    class FakeREST {
        setToken() {
            return this;
        }

        get(route) {
            return Promise.resolve(registered.get(route) ?? []);
        }

        put(route, body) {
            restCalls.push({ route, body });
            registered.set(route, body.body);
            return Promise.resolve([]);
        }
    }

    const { default: _original, ...named } = discord;
    const replaced = { ...named, Client: FakeClient, REST: FakeREST };
    mock.module('discord.js', { exports: { ...replaced, default: { ...replaced } } });
    mock.module('dotenv', { exports: { default: { config: () => ({ parsed: {} }) } } });

    if (!silent) logs.restore();

    process.env.MONGO_URI ??= 'mongodb://127.0.0.1:27017/sekai_bot_test';
    process.env.BOT_TOKEN ??= 'test-bot-token';
    process.env.GUILD_ID ??= world.guild.id;
    process.env.BOT_HEALTH_PORT ??= '0';
    await import('../../bot.js');

    return {
        handlers,
        restCalls,
        registered,
        logs,
        emit: (event, ...args) => handlers.on.get(event)(...args),
        ready: () => handlers.once.get('clientReady')(world.client),
    };
};
