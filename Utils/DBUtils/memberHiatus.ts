import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import { TASK_STATUS, type Task } from '../domain/model.ts';
import type { RepositoryDependencies } from './dependencies.ts';
import { toTask } from './mappers.ts';
import type { MemberRepository } from './types.ts';

export const createMemberHiatus = ({
    tasks,
    members,
    transaction,
    clock,
}: RepositoryDependencies): Pick<MemberRepository, 'startHiatus' | 'endHiatus'> => ({
    startHiatus: (discordId) =>
        transaction(async (session) => {
            await members.updateOne({ discordId }, { isOnHiatus: true }, { session });
            const { matchedCount } = await tasks.updateMany(
                { discordUserId: discordId, status: TASK_STATUS.Pending, pausedAt: null },
                { deadline: null, pausedAt: clock.now() },
                { session },
            );
            return matchedCount;
        }),

    endHiatus: (discordId) =>
        transaction(async (session) => {
            const { matchedCount } = await members.updateOne(
                { discordId, isOnHiatus: true },
                { isOnHiatus: false },
                { session },
            );
            if (matchedCount === 0) return null;
            const paused = await tasks
                .find({ discordUserId: discordId, status: TASK_STATUS.Pending, pausedAt: { $ne: null } })
                .session(session)
                .lean<StoredTask[]>();
            const now = clock.now().getTime();
            const restored: Task[] = [];
            const skipped: Task[] = [];
            for (const stored of paused) {
                const task = toTask(stored);
                if (!task.durationMs) {
                    skipped.push(task);
                    continue;
                }
                const changes = {
                    deadline: new Date(now + task.durationMs),
                    pausedAt: null,
                    firstReminderSent: false,
                    finalReminderSent: false,
                };
                await tasks.updateOne({ _id: stored._id }, changes, { session });
                restored.push({ ...task, ...changes });
            }
            return { restored, skipped };
        }),
});
