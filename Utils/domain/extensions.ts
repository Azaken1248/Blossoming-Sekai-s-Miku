import { DAY } from './durations.ts';
import { DomainError } from './errors.ts';
import type { RoleRules } from './model.ts';

export const isExtended = (extensionCount: unknown): boolean =>
    typeof extensionCount === 'number' && extensionCount > 0;

export const withExtended = <Row extends Readonly<Record<string, unknown>>>(
    row: Row,
): Row & { hasExtended: boolean } => ({
    ...row,
    hasExtended: isExtended(row['extensionCount']),
});

interface ExtensionUse {
    readonly extensionCount?: number | undefined;
}

interface ExtendableTask {
    readonly customExtension?: number | null | undefined;
    readonly roleCategoryId: string;
    readonly taskType: string;
}

export class ConfigError extends DomainError<'CONFIG_MISSING_ROLE'> {
    constructor(message: string) {
        super('CONFIG_MISSING_ROLE');
        this.message = message;
        this.name = 'ConfigError';
    }
}

export const countExtensionsUsed = ({ extensionCount }: ExtensionUse): number => extensionCount ?? 0;

export const canExtend = (task: ExtensionUse, limit: number): boolean => countExtensionsUsed(task) < limit;

export const resolveExtensionMs = (task: ExtendableTask, rules: RoleRules): number => {
    if (task.customExtension) return task.customExtension;

    const rule = rules[task.roleCategoryId];
    if (!rule) {
        throw new ConfigError(`Role category ${task.roleCategoryId} is not present in config.RULES`);
    }

    const { extension, taskExtensions = {} } = rule;
    const { taskType } = task;
    return Object.hasOwn(taskExtensions, taskType) ? (taskExtensions[taskType] as number) : extension;
};

export const msToDays = (ms: number): number => Math.floor(ms / DAY);
