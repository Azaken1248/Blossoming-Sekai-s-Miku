import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../support/guild.js';
import { NOW, run, seedTask, useCharacterisation } from './harness.js';

const state = useCharacterisation('open_lists');
const command = (name, options = {}) => state.world.command(name, { user: state.cast.va, options });
const MESSAGE_LIMIT = 2000;

const seedTasks = async (count, name = (index) => `Task ${String(index + 1)}`) => {
    const tasks = [];
    for (let index = 0; index < count; index += 1) {
        const assignedAt = new Date(NOW - index * 1000);
        tasks.push(await seedTask(state, state.cast.va, { taskName: name(index), assignedAt }));
    }
    return tasks;
};

const collect = async (collector, interaction) => {
    for (const listener of collector.listeners('collect')) await listener(interaction);
};

const reply = () => state.world.take().findLast(({ kind }) => ['editReply', 'followUp'].includes(kind)).payload;
const menusOf = ({ components }) => components.map((row) => row.components[0]);

describe('/submit with many open tasks', () => {
    test('25 tasks fit one menu', async () => {
        await seedTasks(25);
        await run(state, command('submit'));
        const answer = reply();
        const [menu, ...others] = menusOf(answer);
        assert.deepEqual([menu.options.length, menu.max_values, others], [25, 25, []]);
        assert.equal(menu.placeholder, 'Select task(s) to submit...');
        assert.doesNotMatch(answer.content, /another menu/);
    });

    test('26 tasks take a second menu, and a pick from it is sent for review', async () => {
        const tasks = await seedTasks(26);
        await run(state, command('submit'));
        const answer = reply();
        const menus = menusOf(answer);
        assert.deepEqual(
            menus.map(({ options, max_values: most, placeholder }) => [options.length, most, placeholder]),
            [
                [25, 25, 'Tasks 1 to 25: select task(s) to submit...'],
                [1, 1, 'Tasks 26 to 26: select task(s) to submit...'],
            ],
        );
        assert.match(answer.content, /Use `\/submit` again for tasks in another menu/);
        assert.doesNotMatch(answer.content, /Showing/);
        const values = [tasks[25]._id.toString()];
        await run(state, state.world.stringSelect(menus[1].custom_id, { user: state.cast.va, values }));
        const sent = state.world.take();
        assert.equal(sent.filter(({ target }) => target === config.APPROVAL_CHANNEL_ID).length, 1);
        assert.match(sent.at(-1).payload.content, /Successfully sent 1 task/);
    });

    test('more than five menus can hold says how many are shown', async () => {
        await seedTasks(126);
        await run(state, command('submit'));
        const answer = reply();
        const menus = menusOf(answer);
        assert.equal(new Set(menus.map(({ custom_id: id }) => id)).size, 5);
        assert.equal(menus.flatMap(({ options }) => options).length, 125);
        assert.match(answer.content, /Showing 125 of 126 tasks/);
    });
});

describe('/extension with many open tasks', () => {
    test('lists what fits in one message', async () => {
        await seedTasks(40, (index) => String(index).padEnd(100, 'x'));
        await run(state, command('extension', { reason: 'Exams' }));
        const { content } = reply();
        assert.ok(content.length <= MESSAGE_LIMIT, String(content.length));
        assert.match(content, /…and \d+ more\. See them all with `\/tasks`/);
        assert.match(content, /Use: `\/extension/);
    });
});

describe('/history with more than 50 tasks', () => {
    test('counts and reaches every task, with First and Last', async () => {
        await seedTasks(53);
        await run(state, command('history'));
        const footer = ({ embeds }) => embeds[0].footer.text;
        assert.match(footer(reply()), /Page 1\/11 \| Total: 53/);
        const [collector] = state.world.collectors;
        const press = async (button) => {
            await collect(collector, state.world.button(`history_${button}`, { user: state.cast.va }));
            return reply();
        };
        const last = await press('last');
        assert.match(footer(last), /Page 11\/11/);
        assert.deepEqual(
            last.embeds[0].fields.map(({ name }) => name.replace(/^\S+ /, '')),
            ['Task 51', 'Task 52', 'Task 53'],
        );
        assert.deepEqual(
            last.components[0].components.map(({ label, disabled }) => [label, disabled]),
            [
                ['First', false],
                ['Previous', false],
                ['Next', true],
                ['Last', true],
            ],
        );
        assert.match(footer(await press('prev')), /Page 10\/11/);
        assert.match(footer(await press('first')), /Page 1\/11/);
    });

    test('a search reaches tasks older than the newest 50', async () => {
        await seedTasks(53);
        await run(state, command('history', { task: 'Task 53' }));
        const { embeds } = reply();
        assert.match(embeds[0].footer.text, /Total: 1 /);
        assert.match(embeds[0].fields[0].name, /Task 53/);
    });
});
