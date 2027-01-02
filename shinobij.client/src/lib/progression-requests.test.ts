import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setActivePlayer } from '../authFetch';
import { feedAuraSphere } from '../../../api/aura/_feed';
import { rollAwakening } from '../../../api/awakening/_roll';
import { rankUpHunter } from '../../../api/hunter/_rank-up';
import { feedAuraSphereServer, feedAuraSphereWithReceipt } from './aura-feed-api';
import { rollAwakeningServer } from './awakening-api';
import { purchaseBloodlineForge } from './bloodline-forge';
import { rankUpHunterServer } from './hunter-rank-api';

type Player = Record<string, unknown>;
const actions = [
    {
        name: 'Aura Sphere', url: '/api/aura/feed',
        player: { inventory: ['aura-sphere'], auraDust: 100, auraSphereLevel: 1 },
        post: () => feedAuraSphereServer('Rill'),
        settle: (p: Player, id: string) => feedAuraSphere(p, id),
        check: (p: Player) => {
            assert.equal(p.auraSphereLevel, 2);
            assert.equal(p.auraDust, 86);
        },
    },
    {
        name: 'Hunter Rank', url: '/api/hunter/rank-up',
        player: { hunterRank: 0, itemStacks: [{ itemId: 'hunt-beast-meat', count: 5 }, { itemId: 'hunt-wolf-fang', count: 5 }] },
        post: () => rankUpHunterServer('Rill'),
        settle: (p: Player, id: string) => rankUpHunter(p, id),
        check: (p: Player) => {
            assert.equal(p.hunterRank, 1);
            assert.deepEqual(p.itemStacks, [{ itemId: 'hunt-wolf-fang', count: 5 }]);
        },
    },
    {
        name: 'paired Awakening', url: '/api/awakening/roll',
        player: { level: 50, elements: ['Fire', 'Earth'], fateShards: 50 },
        post: () => rollAwakeningServer('Rill', 'paid-both'),
        settle: (p: Player, id: string) => rollAwakening(p, 'paid-both', id, () => 0),
        check: (p: Player) => assert.equal(p.fateShards, 35),
    },
];

for (const action of actions) {
    test(`${action.name} preserves its receipt across both a transport retry and a later player retry`, async t => {
        let current: Player = { name: 'Rill', ...action.player };
        const ids: string[] = [];
        const replays: boolean[] = [];
        t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
            assert.equal(url, action.url);
            const { actionId } = JSON.parse(String(init.body));
            ids.push(actionId);
            const settled = action.settle(current, actionId);
            if (!settled.ok) throw new Error(settled.reason);
            current = settled.character;
            replays.push(settled.alreadyApplied);
            if (ids.length <= 2) throw new TypeError('Response lost');
            return Response.json({ ok: true, character: current, alreadyApplied: settled.alreadyApplied, _saveVersion: 13 });
        });
        await assert.rejects(async () => action.post());
        await action.post();
        action.check(current);
        assert.deepEqual(replays, [false, true, true]);
        assert.equal(new Set(ids).size, 1);
        await action.post();
        assert.notEqual(ids[3], ids[2], 'another explicit upgrade starts only after confirmation');
    });
}

test('incomplete or mismatched upgrade snapshots cannot retire a paid action', async t => {
    const ids: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const { actionId, playerName } = JSON.parse(String(init.body));
        ids.push(actionId);
        const character = { name: playerName, auraSphereLevel: 8, redeemedAuraFeeds: [actionId] };
        if (ids.length === 1) return Response.json({ ok: true, character });
        if (ids.length === 2) return Response.json({ character: { name: 'Willow' }, _saveVersion: 9999 });
        if (ids.length === 3) return Response.json({ error: 'Wait.' }, { status: 429 });
        return Response.json({ ok: true, character, _saveVersion: 12, alreadyApplied: true });
    });
    for (let i = 0; i < 3; i++) await assert.rejects(feedAuraSphereWithReceipt('Stone'));
    assert.deepEqual(await feedAuraSphereWithReceipt('Stone'), {
        character: { name: 'Stone', auraSphereLevel: 8, redeemedAuraFeeds: [ids[0]] }, _saveVersion: 12, alreadyApplied: true,
    });
    assert.equal(new Set(ids).size, 1);
});

test('a distinct element or account never reuses another roll, and a final refusal releases its own id', async t => {
    const ids: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const { actionId } = JSON.parse(String(init.body));
        ids.push(actionId);
        if (ids.length === 1) return new Response('{"ok":');
        return Response.json({ error: 'Invalid choice.' }, { status: 409 });
    });
    await assert.rejects(rollAwakeningServer('Moss', 'paid-single', 'Fire'));
    await assert.rejects(rollAwakeningServer('Moss', 'paid-single', 'Earth'), /Invalid choice/);
    await assert.rejects(rollAwakeningServer('Pine', 'paid-single', 'Fire'), /Invalid choice/);
    await assert.rejects(rollAwakeningServer('Moss', 'paid-single', 'Fire'), /Invalid choice/);
    await assert.rejects(rollAwakeningServer('Moss', 'paid-single', 'Fire'), /Invalid choice/);
    assert.equal(new Set(ids.slice(0, 3)).size, 3);
    assert.equal(ids[3], ids[0]);
    assert.notEqual(ids[4], ids[3]);
});

test('Bloodline Awakening requires the correct player, rank and version before a ceremony', async t => {
    const receipt = { ok: true, rank: 'S Rank', character: { name: 'Rill' }, _saveVersion: 7, resumed: false };
    let payload: unknown;
    const requests: Array<{ path: string; init: RequestInit }> = [];
    t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
        requests.push({ path, init });
        return Response.json(payload);
    });
    for (const patch of [
        { ok: 'yes' }, { character: { name: 'Stream' } }, { character: {} }, { rank: 'A Rank' },
        { _saveVersion: undefined }, { _saveVersion: 0 }, { _saveVersion: 1.5 }, { _saveVersion: '7' },
        { resumed: 'false' }, { error: 'Try again.' },
    ]) {
        payload = { ...receipt, ...patch };
        const reply = await purchaseBloodlineForge('Rill', 'S Rank');
        assert.equal(reply.ok, false, JSON.stringify(patch));
        assert.equal(reply.character, undefined);
    }
    payload = receipt;
    assert.deepEqual(await purchaseBloodlineForge('Rill', 'S Rank'), receipt);
    assert.equal((await purchaseBloodlineForge('Rill', 'S Rank', true)).ok, false);
    payload = { ...receipt, resumed: true, character: { name: 'RILL' } };
    assert.deepEqual(await purchaseBloodlineForge('Rill', 'S Rank', true), payload);
    assert.deepEqual(await purchaseBloodlineForge('Rill', 'S Rank'), payload);
    assert.equal(requests.length, 14);
    for (const { path, init } of requests) {
        assert.equal(path, '/api/bloodlines/forge');
        assert.equal(init.method, 'POST');
        assert.equal(JSON.parse(String(init.body)).playerName, 'Rill');
        assert.ok(init.signal instanceof AbortSignal);
    }
});

for (const action of actions) {
    test(`${action.name} waits for the current action in a confirmed save before releasing its id`, async t => {
        const ids: string[] = [];
        let current: Player = { name: 'Rill', ...action.player };
        let charges = 0;
        t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
            const { actionId } = JSON.parse(String(init.body));
            ids.push(actionId);
            const result = action.settle(current, actionId);
            if (!result.ok) throw new Error(result.reason);
            if (!result.alreadyApplied) charges++;
            current = result.character;
            const confirmed = { ok: true, alreadyApplied: result.alreadyApplied, _saveVersion: 25, character: current };
            switch (ids.length) {
                case 1: return Response.json({ ...confirmed, character: { name: 'Rill', ...action.player } });
                case 2: return Response.json({ ...confirmed, character: {
                    ...current, redeemedAuraFeeds: ['earlier_id'], redeemedHunterRanks: ['earlier_id'], redeemedAwakeningActions: ['earlier_id'],
                } });
                case 3: return Response.json({ ...confirmed, alreadyApplied: 'false' });
                case 4: return Response.json({ ...confirmed, ok: 'yes' });
                case 5: return Response.json({ ...confirmed, error: 'No confirmation.' });
                default: return Response.json(confirmed);
            }
        });
        for (let n = 0; n < 5; n++) await assert.rejects(action.post, /could not be confirmed/);
        await action.post();
        assert.equal(new Set(ids).size, 1);
        assert.equal(charges, 1);
        action.check(current);
    });
}

test('a free awakening claimed elsewhere needs the right milestone but no new roll', async t => {
    const ids: string[] = [];
    const kind = 'awakening-free-lv20';
    const character = { name: 'Brook', level: 20, element: 'Fire', elements: ['Fire', 'Earth'], claimedAwakenings: [kind] };
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const { actionId } = JSON.parse(String(init.body));
        ids.push(actionId);
        const result = rollAwakening(character, kind, actionId, () => assert.fail('already claimed'));
        if (!result.ok) throw new Error(result.reason);
        const receipt = { ...result, _saveVersion: 40 };
        if (ids.length === 1) return Response.json({ ...receipt, character: {
            ...character, claimedAwakenings: ['awakening-free-lv2'], redeemedAwakeningActions: [actionId],
        } });
        if (ids.length === 2) return Response.json({ ...receipt, alreadyApplied: false });
        return Response.json(receipt);
    });
    for (let i = 0; i < 2; i++) await assert.rejects(rollAwakeningServer('Brook', kind), /could not be confirmed/);
    assert.equal((await rollAwakeningServer('Brook', kind)).alreadyApplied, true);
    assert.equal(new Set(ids).size, 1);
});


test('element receipts preserve the action until a valid replacement is confirmed', async t => {
    const ids: string[] = [];
    const invalid = [
        ['Water', 'Water'], ['Water', 'Mist'], ['Water', 'Earth'], ['Water', 'Fire'],
    ];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const { actionId } = JSON.parse(String(init.body));
        ids.push(actionId);
        const elements = invalid[ids.length - 1] ?? ['Water', 'Fire'];
        return Response.json({ ok: true, alreadyApplied: false, _saveVersion: 5, character: {
            name: 'Pebble', elements, element: ids.length === 4 ? 'Wind' : 'Water', redeemedAwakeningActions: [actionId],
        } });
    });
    const roll = () => rollAwakeningServer('Pebble', 'paid-single', 'Earth');
    for (let i = 0; i < invalid.length; i++) await assert.rejects(roll, /could not be confirmed/);
    assert.deepEqual((await roll()).character.elements, ['Water', 'Fire']);
    assert.equal(new Set(ids).size, 1);
});

test('a confirmed paired reroll requires both slots', async t => {
    const ids: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const { actionId } = JSON.parse(String(init.body));
        ids.push(actionId);
        return Response.json({ ok: true, alreadyApplied: true, _saveVersion: 5, character: {
            name: 'Reef', element: 'Wind', elements: ids.length > 1 ? ['Wind', 'Earth'] : ['Wind'],
            redeemedAwakeningActions: [actionId],
        } });
    });
    await assert.rejects(rollAwakeningServer('Reef', 'paid-both'), /could not be confirmed/);
    assert.equal((await rollAwakeningServer('Reef', 'paid-both')).alreadyApplied, true);
    assert.equal(new Set(ids).size, 1);
});

for (const lost of [true, false]) {
    test(`signing out during an upgrade prevents a stale ${lost ? 'retry' : 'confirmation'}`, async t => {
        const ids: string[] = [];
        t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
            const { actionId } = JSON.parse(String(init.body));
            ids.push(actionId);
            if (ids.length === 1) {
                setActivePlayer(null);
                if (lost) throw new Error('Connection lost.');
            }
            return Response.json({ ok: true, alreadyApplied: ids.length > 1, _saveVersion: 5,
                character: { name: 'Birch', auraSphereLevel: 3, redeemedAuraFeeds: [actionId] } });
        });
        await assert.rejects(feedAuraSphereWithReceipt('Birch'));
        assert.equal(ids.length, 1);
        assert.equal((await feedAuraSphereWithReceipt('Birch')).alreadyApplied, true);
        assert.equal(ids[1], ids[0]);
    });
}
