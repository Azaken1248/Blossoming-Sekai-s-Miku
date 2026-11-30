import { parseArgs } from 'node:util';
import type { ApiKeyService, KeySummary } from '../../Services/apiKeyService.ts';
import { DomainError } from '../../Utils/domain/errors.ts';

export interface KeyConsole {
    readonly log: (line: string) => void;
    readonly error: (line: string) => void;
}

type Keys = Pick<ApiKeyService, 'create' | 'list' | 'revoke'>;

export const USAGE = [
    'Usage:',
    '  npm run keys -- create --name <who uses it> --scopes read,write',
    '  npm run keys -- list',
    '  npm run keys -- revoke <key id>',
].join('\n');

const day = (date: Date | null): string => (date ? date.toISOString().slice(0, 10) : 'never');

const describe = (key: KeySummary): string =>
    [
        key.id,
        key.name,
        key.scopes.join('+'),
        `created ${day(key.createdAt)}`,
        `last used ${day(key.lastUsedAt)}`,
        key.revokedAt ? `revoked ${day(key.revokedAt)}` : 'active',
    ].join('  ');

const create = async (args: readonly string[], keys: Keys, out: KeyConsole) => {
    const { values } = parseArgs({
        args: [...args],
        options: { name: { type: 'string' }, scopes: { type: 'string' } },
        strict: true,
    });
    if (!values.name || !values.scopes) throw new RangeError('create needs --name and --scopes');
    const { key, token } = await keys.create(values.name, values.scopes);
    out.log(`Created key ${describe(key)}`);
    out.log('Copy the key now. It is shown only this once:');
    out.log(token);
};

const list = async (keys: Keys, out: KeyConsole) => {
    const all = await keys.list();
    if (all.length === 0) out.log('No keys yet.');
    for (const key of all) out.log(describe(key));
};

const revoke = async (args: readonly string[], keys: Keys, out: KeyConsole) => {
    const [id] = args;
    if (!id || args.length !== 1) throw new RangeError('revoke needs exactly one key id');
    out.log(`Revoked key ${describe(await keys.revoke(id))}`);
};

const run = (command: string | undefined, rest: readonly string[], keys: Keys, out: KeyConsole): Promise<void> => {
    if (command === 'create') return create(rest, keys, out);
    if (command === 'list') return list(keys, out);
    if (command === 'revoke') return revoke(rest, keys, out);
    throw new RangeError(command ? `Unknown command: ${command}` : 'No command given');
};

const NOT_FOUND = 'No active key has that id.';

export const runKeyCommand = async (args: readonly string[], keys: Keys, out: KeyConsole): Promise<number> => {
    const [command, ...rest] = args;
    try {
        await run(command, rest, keys, out);
        return 0;
    } catch (error) {
        if (error instanceof DomainError) {
            out.error(NOT_FOUND);
            return 1;
        }
        out.error((error as Error).message);
        out.error(USAGE);
        return 1;
    }
};
