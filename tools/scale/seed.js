const DUPLICATE = 11000;

export const onlyDuplicates = (error) => {
    const errors = error?.writeErrors;
    return Array.isArray(errors) && errors.length > 0 && errors.every(({ code }) => code === DUPLICATE);
};

export const insertRange = async ({ collection, from, to, make, batch, onBatch }) => {
    for (let start = from; start < to; start += batch) {
        const end = Math.min(start + batch, to);
        const documents = [];
        for (let index = start; index < end; index += 1) documents.push(make(index));
        try {
            await collection.insertMany(documents, { ordered: false });
        } catch (error) {
            if (!onlyDuplicates(error)) throw error;
        }
        await onBatch(end);
    }
};

export const dropSecondaryIndexes = async (collection) => {
    const names = (await collection.listIndexes().toArray()).map(({ name }) => name).filter((name) => name !== '_id_');
    for (const name of names) await collection.dropIndex(name);
    return names.length;
};

export const createRate = (clock = () => performance.now(), windowMs = 60_000) => {
    const marks = [];
    return (done, target) => {
        const now = clock();
        marks.push([now, done]);
        while (marks.length > 2 && now - marks[0][0] > windowMs) marks.shift();
        const [startedAt, startedDone] = marks[0];
        const seconds = (now - startedAt) / 1000;
        const perSecond = seconds > 0 ? (done - startedDone) / seconds : 0;
        return {
            perSecond: Math.round(perSecond),
            etaSeconds: perSecond > 0 ? Math.round((target - done) / perSecond) : null,
        };
    };
};
