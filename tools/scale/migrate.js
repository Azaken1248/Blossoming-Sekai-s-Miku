import { MIGRATIONS } from '../../DB/Migrations/index.ts';
import Lease from '../../DB/Schemas/lease.ts';
import { createLeaseRepository } from '../../Utils/DBUtils/leases.ts';
import { createMigrator } from '../../Utils/Migrations/migrator.ts';

export const migrateScratch = (db) =>
    createMigrator({
        db,
        migrations: MIGRATIONS,
        lock: createLeaseRepository({ leases: Lease }),
        backup: async () => 'none (scratch database)',
        log: { info: () => {} },
        owner: 'scale-tools',
    }).up();
