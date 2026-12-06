import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const PROGRESS_ID = 'seed';

export const createProgressStore = (collection, now = () => new Date()) => ({
    load: async () => {
        const stored = await collection.findOne({ _id: PROGRESS_ID });
        if (stored) return stored;
        const fresh = {
            _id: PROGRESS_ID,
            anchor: new Date(Math.floor(now().getTime() / 3_600_000) * 3_600_000),
            members: 0,
            tasks: 0,
            audits: 0,
        };
        await collection.insertOne(fresh);
        return fresh;
    },
    save: (fields) => collection.updateOne({ _id: PROGRESS_ID }, { $set: fields }),
});

const writeJson = async (file, value) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
    await rename(`${file}.tmp`, file);
};

export const createOutput = (directory) => ({
    state: (value) => writeJson(path.join(directory, 'state.json'), value),
    result: (name, value) => writeJson(path.join(directory, 'results', `${name}.json`), value),
    named: (name, value) => writeJson(path.join(directory, `${name}.json`), value),
    hasResult: async (name) =>
        (await readdir(path.join(directory, 'results')).catch(() => [])).includes(`${name}.json`),
});

export const readOutput = async (directory) => {
    const read = async (file) => JSON.parse(await readFile(file, 'utf8'));
    const optional = (file) => read(path.join(directory, file)).catch(() => null);
    const names = (await readdir(path.join(directory, 'results')).catch(() => [])).filter((name) =>
        name.endsWith('.json'),
    );
    const results = await Promise.all(names.sort().map((name) => read(path.join(directory, 'results', name))));
    return {
        state: await optional('state.json'),
        results: results.sort((left, right) => left.step.tasks - right.step.tasks),
        load: await optional('load.json'),
        bot: await optional('bot.json'),
    };
};
