import type { QueryFilter, Model } from 'mongoose';
import type { StoredMember } from '../../DB/Schemas/user.ts';
import { MAX_STRIKES } from '../domain/strikes.ts';
import type { StrikeMove } from './types.ts';

type Filter = QueryFilter<StoredMember>;

const change = async (
    members: Model<StoredMember>,
    filter: Filter,
    allowed: Filter,
    amount: 1 | -1,
): Promise<number | null> => {
    const updated = await members
        .findOneAndUpdate({ ...filter, ...allowed }, { $inc: { strikes: amount } }, { returnDocument: 'after' })
        .lean<StoredMember>();
    const member = updated ?? (await members.findOne(filter).lean<StoredMember>());
    return member ? (member.strikes ?? 0) : null;
};

export const incrementStrikes = (members: Model<StoredMember>, filter: Filter) =>
    change(members, filter, { strikes: { $lt: MAX_STRIKES } }, 1);

export const addStrikeOnce = async (members: Model<StoredMember>, filter: Filter): Promise<StrikeMove | null> => {
    const before = await members
        .findOneAndUpdate(
            { ...filter, strikes: { $lt: MAX_STRIKES } },
            { $inc: { strikes: 1 } },
            { returnDocument: 'before' },
        )
        .lean<StoredMember>();
    if (before) {
        const from = Number(before.strikes);
        return { from, to: from + 1 };
    }
    const member = await members.findOne(filter).lean<StoredMember>();
    if (!member) return null;
    const strikes = member.strikes ?? 0;
    return { from: strikes, to: strikes };
};

export const decrementStrikes = (members: Model<StoredMember>, filter: Filter) =>
    change(members, filter, { strikes: { $gt: 0 } }, -1);
