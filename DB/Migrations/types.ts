import type { Db } from 'mongodb';

export type Direction = 'up' | 'down';

export interface MigrationContext {
    readonly db: Db;
}

export interface Migration {
    readonly id: string;
    readonly description: string;
    up(context: MigrationContext): Promise<void>;
    down(context: MigrationContext): Promise<void>;
    verify(context: MigrationContext, direction: Direction): Promise<void>;
}
