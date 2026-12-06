export const killRunning = async (admin, database) => {
    const { inprog } = await admin.command({ currentOp: 1, active: true });
    const ours = inprog.filter(({ ns }) => typeof ns === 'string' && ns.startsWith(`${database}.`));
    for (const { opid } of ours) await admin.command({ killOp: 1, op: opid });
    return ours.length;
};

export const createBudget = ({ admin, database, budgetMs, pollMs = 1000 }) => {
    const seconds = Math.round(budgetMs / 1000);
    return async (work) => {
        let over = false;
        let done = false;
        let timer;
        const kill = async () => {
            over = true;
            await killRunning(admin, database);
            if (!done) timer = setTimeout(kill, pollMs);
        };
        const settle = () => {
            done = true;
            clearTimeout(timer);
        };
        timer = setTimeout(kill, budgetMs);
        try {
            const answer = await work();
            settle();
            return answer;
        } catch (error) {
            settle();
            if (over)
                throw new Error(`over the ${String(seconds)} s budget, so the query was stopped`, { cause: error });
            throw error;
        }
    };
};
