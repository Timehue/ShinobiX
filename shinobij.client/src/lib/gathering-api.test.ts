import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimGatherFind } from './gathering-api';
import { gatherYield, type PendingGatherFind } from '../../../shared/gathering';

const find: PendingGatherFind = { id: 'harvest-pines', sector: 33, biome: 'volcano', rareTrace: true, at: 12 };
const choice = { common: 'gather-iron-sand', takeTrace: true } as const;
const rewards = gatherYield(find, choice)!;
const receipt = { ok: true, character: { name: 'Elm', pendingGatherFinds: [] }, _saveVersion: 5, rewards };

test('a lost harvest reply can be recovered with the original choice and the credited items', async t => {
    const requests: unknown[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        requests.push({ url, body: JSON.parse(String(init.body)), bounded: !!init.signal });
        if (requests.length === 1) throw new Error('lost');
        return Response.json({ ...receipt, replayed: true });
    });
    const missing = await claimGatherFind('Elm', find, choice);
    assert.ok(missing.error);
    assert.equal(missing.character, undefined);
    const confirmed = await claimGatherFind('Elm', find, choice);
    assert.deepEqual(confirmed, { character: receipt.character, saveVersion: 5, rewards });
    const request = { url: '/api/world/claim-gather', body: { playerName: 'Elm', findId: find.id, sector: 33, ...choice }, bounded: true };
    assert.deepEqual(requests, [request, request]);
});

test('a harvest needs the player, version and exact material counts before showing a success', async t => {
    const invalid = [
        { ok: false }, { character: { name: 'Pine' } }, { _saveVersion: 0 }, { _saveVersion: undefined },
        { rewards: undefined }, { rewards: {} }, { rewards: [null] }, { rewards: rewards.slice(0, 1) },
        { rewards: [rewards[0], rewards[0]] }, { rewards: [{ ...rewards[0], count: 12 }, rewards[1]] },
        { rewards: [{ itemId: 'gather-field-herb', count: 2 }, rewards[1]] },
    ];
    let packet: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(packet));
    for (const override of invalid) {
        packet = { ...receipt, ...override };
        const reply = await claimGatherFind('Elm', find, choice);
        assert.equal(reply.character, undefined, JSON.stringify(override));
        assert.equal(reply.rewards, undefined);
        assert.equal(typeof reply.error, 'string');
    }
    packet = receipt;
    const confirmed = await claimGatherFind('Elm', find, choice);
    assert.deepEqual(confirmed.rewards, rewards);
    assert.equal(confirmed.saveVersion, 5);
});

test('a declined harvest keeps the reason and malformed errors are never rendered as objects', async t => {
    let error: unknown = 'That find has already been claimed with another choice.';
    t.mock.method(globalThis, 'fetch', async () => Response.json({ error }, { status: 409 }));
    assert.deepEqual(await claimGatherFind('Elm', find, choice), { error });
    error = { reason: 'retry' };
    assert.equal(typeof (await claimGatherFind('Elm', find, choice)).error, 'string');
});
