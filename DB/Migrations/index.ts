import baseline from './0001-baseline.ts';
import dropMemberTaskList from './0002-drop-member-task-list.ts';
import taskSourceId from './0003-task-source-id.ts';
import extendedFromCount from './0004-extended-from-count.ts';
import timestamps from './0005-timestamps.ts';
import deboardedNames from './0006-deboarded-names.ts';
import freeMembersIndex from './0007-free-members-index.ts';
import readIndexes from './0008-read-indexes.ts';
import memberSearchGrams from './0009-member-search-grams.ts';
import discordNameGrams from './0010-discord-name-grams.ts';
import taskPauseAndLength from './0011-task-pause-and-length.ts';
import writeValidation from './0012-write-validation.ts';
import type { Migration } from './types.ts';

export const MIGRATIONS: readonly Migration[] = [
    baseline,
    dropMemberTaskList,
    taskSourceId,
    extendedFromCount,
    timestamps,
    deboardedNames,
    freeMembersIndex,
    readIndexes,
    memberSearchGrams,
    discordNameGrams,
    taskPauseAndLength,
    writeValidation,
];
