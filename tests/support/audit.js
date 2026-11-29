import mongoose from 'mongoose';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

export const fakeAudit = () => {
    const entries = [];
    return {
        entries,
        within: (work) => work((entry) => entries.push(entry)),
    };
};

export const auditRows = async () => {
    const rows = await mongoose.connection
        .collection('auditevents')
        .find({}, { projection: { _id: 0 } })
        .sort({ _id: 1 })
        .toArray();
    return JSON.parse(JSON.stringify(rows).replace(UUID, '<uuid>'));
};

export const withAudit = async (raw) => {
    const audit = await auditRows();
    return audit.length > 0 ? { ...raw, audit } : raw;
};
