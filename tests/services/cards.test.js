import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createCardService } from '../../Services/cardService.ts';
import { fakes, member, refuses } from './fakes.js';

describe('cards', () => {
    const FACTS = { discordId: '1', username: 'one' };
    const service = (found) => {
        const drawn = [];
        const { port } = fakes({ findByDiscordId: found });
        const render = async (facts) => {
            drawn.push(facts);
            return { png: Buffer.from('PNG'), etag: 'e' };
        };
        return { drawn, ...createCardService({ members: port, render }) };
    };

    test('draws the card of an active member from their facts', async () => {
        const run = service(member());
        const asked = [];
        const factsOf = async (discordId) => {
            asked.push(discordId);
            return FACTS;
        };
        assert.deepEqual(await run.get('1', factsOf), { kind: 'card', image: Buffer.from('PNG') });
        assert.deepEqual([asked, run.drawn], [['1'], [FACTS]]);
    });

    test('answers for a deboarded member without drawing', async () => {
        const gone = member({ isDeboarded: true });
        const run = service(gone);
        assert.deepEqual(await run.get('1', async () => FACTS), { kind: 'deboarded', member: gone });
        assert.deepEqual(run.drawn, []);
    });

    test('reports a member with no record, or no card facts', async () => {
        await refuses(
            service(null).get('1', async () => FACTS),
            'CARD_NOT_FOUND',
        );
        await refuses(
            service(member()).get('1', async () => null),
            'CARD_NOT_FOUND',
        );
    });
});
