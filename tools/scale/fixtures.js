import { Types } from 'mongoose';
import { ROLE_TABLE } from '../../Config/roleTable.ts';
import { AUDIT_VIAS } from '../../Utils/domain/audit.ts';
import { searchGramsOf } from '../../Utils/domain/search.ts';

const DAY = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 3 * 365;
const FIRST_ID = 200000000000000000n;
const KINDS = { member: '5ca1e000', task: '5ca1e001', audit: '5ca1e002' };
const WORDS =
    'mix master vocal harmony chorus verse bridge timing script line take retake cover lyric draft final'.split(' ');
const ACTIONS = [
    'task.assigned',
    'task.completed',
    'task.extended',
    'strike.added',
    'hiatus.started',
    'member.onboarded',
];

export const unit = (index, salt) => {
    let value = (index * 0x9e3779b1 + salt * 0x85ebca6b) | 0;
    value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
    return ((value ^ (value >>> 15)) >>> 0) / 4294967296;
};

const pick = (list, index, salt) => list[Math.floor(unit(index, salt) * list.length)];

export const idOf = (kind, index) => new Types.ObjectId(`${KINDS[kind]}${index.toString(16).padStart(16, '0')}`);

export const discordIdOf = (index) => String(FIRST_ID + BigInt(index));

export const isPublic = (index) => index % 2 === 0;

export const ownerOf = (taskIndex, steps) => {
    const step = steps.find(({ tasks }) => taskIndex < tasks);
    return Math.floor(unit(taskIndex, 1) * step.members);
};

const strikesOf = (roll) => (roll < 0.9 ? 0 : roll < 0.97 ? 1 : roll < 0.99 ? 2 : 3);

export const memberAt = (index, anchor) => {
    const deboarded = unit(index, 2) < 0.05;
    const joinedAt = new Date(anchor.getTime() - unit(index, 3) * HISTORY_DAYS * DAY);
    return {
        _id: idOf('member', index),
        discordId: discordIdOf(index),
        username: `member${String(index)}`,
        searchGrams: searchGramsOf(discordIdOf(index), `member${String(index)}`),
        discordNameGrams: searchGramsOf(`Member ${String(index)}`, `member${String(index)}`),
        strikes: strikesOf(unit(index, 4)),
        isOnHiatus: !deboarded && unit(index, 5) < 0.03,
        isDeboarded: deboarded,
        roles: [pick(ROLE_TABLE, index, 6).name],
        joinedAt,
        deboardedAt: deboarded ? new Date(joinedAt.getTime() + unit(index, 7) * (anchor - joinedAt)) : null,
        createdAt: joinedAt,
        updatedAt: joinedAt,
        profileVisibility: isPublic(index) ? 'public' : 'private',
        discord: {
            displayName: `Member ${String(index)}`,
            names: [`Member ${String(index)}`, `member${String(index)}`],
            avatar: null,
            roleIds: [],
            inGuild: !deboarded,
            syncedAt: anchor,
        },
    };
};

const statusOf = (roll) => (roll < 0.01 ? 'PENDING' : roll < 0.015 ? 'LATE' : roll < 0.035 ? 'EXCUSED' : 'COMPLETED');

const descriptionOf = (index) =>
    Array.from({ length: 8 + Math.floor(unit(index, 8) * 24) }, (_, word) => pick(WORDS, index, 100 + word)).join(' ');

const timesOf = (index, status, anchor, length) => {
    if (status !== 'PENDING') {
        const assignedAt = anchor.getTime() - (14 + unit(index, 9) * HISTORY_DAYS) * DAY;
        return { assignedAt, deadline: assignedAt + length };
    }
    const deadline = anchor.getTime() + (unit(index, 10) < 0.02 ? -unit(index, 11) * DAY : unit(index, 11) * length);
    return { assignedAt: deadline - length, deadline };
};

export const taskAt = (index, anchor, steps) => {
    const owner = ownerOf(index, steps);
    const role = pick(ROLE_TABLE, index, 12);
    const [taskType, length] = pick(Object.entries(role.tasks), index, 13);
    const status = statusOf(unit(index, 14));
    const { assignedAt, deadline } = timesOf(index, status, anchor, length);
    const extensions = unit(index, 15) < 0.2 ? 1 + Math.floor(unit(index, 16) * 2) : 0;
    const late = status === 'LATE';
    return {
        _id: idOf('task', index),
        userId: idOf('member', owner),
        discordUserId: discordIdOf(owner),
        roleCategoryId: '1',
        roleName: role.name,
        taskType,
        taskName: `${taskType} #${String(index)}`,
        description: descriptionOf(index),
        assignedAt: new Date(assignedAt),
        createdAt: new Date(assignedAt),
        updatedAt: new Date(assignedAt),
        deadline: new Date(deadline),
        durationMs: length,
        extensionCount: extensions,
        customExtension: null,
        submissionChannelId: null,
        firstReminderSent: status !== 'PENDING',
        finalReminderSent: status !== 'PENDING',
        status,
        completedAt: status === 'COMPLETED' ? new Date(deadline - unit(index, 17) * 7 * DAY) : null,
        ...(late ? { lateNotice: unit(index, 18) < 0.001, lateStrikes: 1 } : {}),
    };
};

export const auditAt = (index, anchor, perMember) => {
    const member = Math.floor(index / perMember);
    return {
        _id: idOf('audit', index),
        at: new Date(anchor.getTime() - unit(index, 19) * HISTORY_DAYS * DAY),
        action: pick(ACTIONS, index, 20),
        actor: { kind: 'system' },
        via: pick(AUDIT_VIAS, index, 21),
        target: { discordId: discordIdOf(member) },
        context: {},
    };
};
