import type { GuildSettings, RoleSetting } from '../Config/guildSettings.ts';
import type { StoredTask } from '../DB/Schemas/assignment.ts';
import type { StoredMember } from '../DB/Schemas/user.ts';
import { DAY } from '../Utils/domain/durations.ts';

const FIRST_ID = 10_000_000_000_000_000n;

export const sampleId = (index: number): string => String(FIRST_ID + BigInt(index));

interface SampleTask {
    readonly name: string;
    readonly daysAgo: number;
    readonly status?: 'COMPLETED' | 'LATE';
}

interface Sample {
    readonly username: string;
    readonly member?: Partial<StoredMember>;
    readonly tasks: readonly SampleTask[];
}

const SAMPLES: readonly Sample[] = [
    {
        username: 'sample_alto',
        tasks: [
            { name: 'Opening skit', daysAgo: 1 },
            { name: 'First take', daysAgo: 60, status: 'COMPLETED' },
        ],
    },
    { username: 'sample_bass', tasks: [{ name: 'Verse two', daysAgo: 3 }] },
    {
        username: 'sample_cello',
        member: { profileVisibility: 'public' },
        tasks: [
            { name: 'Chorus', daysAgo: 2 },
            { name: 'Bridge', daysAgo: 90, status: 'COMPLETED' },
            { name: 'Intro', daysAgo: 120, status: 'COMPLETED' },
        ],
    },
    { username: 'sample_drum', member: { strikes: 1 }, tasks: [{ name: 'Outro', daysAgo: 70, status: 'LATE' }] },
    {
        username: 'sample_echo',
        member: { strikes: 2 },
        tasks: [
            { name: 'Backing vocals', daysAgo: 75, status: 'LATE' },
            { name: 'Ad-libs', daysAgo: 100, status: 'LATE' },
        ],
    },
    { username: 'sample_flute', member: { isOnHiatus: true }, tasks: [{ name: 'Harmony', daysAgo: 4 }] },
    {
        username: 'sample_gong',
        member: { isDeboarded: true },
        tasks: [{ name: 'Old cover', daysAgo: 200, status: 'COMPLETED' }],
    },
    { username: 'sample_harp', member: { profileVisibility: 'public' }, tasks: [] },
];

const JOINED_DAYS_AGO = 300;
const DEBOARDED_DAYS_AGO = 30;

const stateOf = (status: SampleTask['status'], onHiatus: boolean, deadline: Date, now: Date) => {
    if (status)
        return { status, completedAt: status === 'COMPLETED' ? new Date(deadline.getTime() - DAY) : null, deadline };
    return onHiatus ? { status: 'PENDING', deadline: null, pausedAt: now } : { status: 'PENDING', deadline };
};

type NewMember = Partial<StoredMember> & Pick<StoredMember, 'discordId' | 'username'>;
type NewTask = Omit<StoredTask, '_id' | 'userId'>;

export interface SampleWorld {
    readonly member: NewMember;
    readonly tasks: readonly NewTask[];
}

const taskOf = (role: RoleSetting, sample: Sample, discordUserId: string, task: SampleTask, now: Date): NewTask => {
    const [taskType, durationMs] = Object.entries(role.tasks)[0] as [string, number];
    const assignedAt = new Date(now.getTime() - task.daysAgo * DAY);
    const deadline = new Date(assignedAt.getTime() + durationMs);
    return {
        discordUserId,
        roleCategoryId: role.id,
        roleName: role.name,
        taskType,
        taskName: task.name,
        description: 'Made-up task for staging',
        assignedAt,
        durationMs,
        ...stateOf(task.status, sample.member?.isOnHiatus === true, deadline, now),
    } as NewTask;
};

export const sampleWorld = ({ roles }: Pick<GuildSettings, 'roles'>, now: Date): SampleWorld[] =>
    SAMPLES.map((sample, index) => {
        const role = roles[index % roles.length] as RoleSetting;
        const discordId = sampleId(index);
        const deboarded = sample.member?.isDeboarded === true;
        return {
            member: {
                discordId,
                username: sample.username,
                roles: [role.name],
                joinedAt: new Date(now.getTime() - JOINED_DAYS_AGO * DAY),
                ...sample.member,
                ...(deboarded ? { deboardedAt: new Date(now.getTime() - DEBOARDED_DAYS_AGO * DAY) } : {}),
            },
            tasks: sample.tasks.map((task) => taskOf(role, sample, discordId, task, now)),
        };
    });
