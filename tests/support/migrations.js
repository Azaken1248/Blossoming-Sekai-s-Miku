import mongoose from 'mongoose';

export const migrateTestDatabase = async (db = mongoose.connection.db) => {
    const [{ MIGRATIONS }, { createMigrator }, { createLeaseRepository }, { default: Lease }] = await Promise.all([
        import('../../DB/Migrations/index.ts'),
        import('../../Utils/Migrations/migrator.ts'),
        import('../../Utils/DBUtils/leases.ts'),
        import('../../DB/Schemas/lease.ts'),
    ]);
    const migrator = createMigrator({
        db,
        migrations: MIGRATIONS,
        lock: createLeaseRepository({ leases: Lease }),
        backup: async () => 'test-database',
        log: { info: () => {} },
        owner: 'tests',
    });
    return migrator.up();
};
