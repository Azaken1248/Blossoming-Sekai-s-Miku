import type { QueryFilter, Model } from 'mongoose';
import type { StoredMember } from '../../DB/Schemas/user.ts';
import { MAX_STRIKES } from '../domain/strikes.ts';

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

export const decrementStrikes = (members: Model<StoredMember>, filter: Filter) =>
    change(members, filter, { strikes: { $gt: 0 } }, -1);
