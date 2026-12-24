import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { relayAnswer, relayClue, type RelayView } from '../../shared/seal-relay.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
let kv: typeof import('../_storage.js').kv;
let relay: typeof import('./_seal-relay.js').sealRelay;
let key: typeof import('../hollow-gate/_run-token.js').hollowGateRunKey;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ sealRelay: relay } = await import('./_seal-relay.js'));
    ({ hollowGateRunKey: key } = await import('../hollow-gate/_run-token.js'));
});
const token = (seat: number) => (seat + 101).toString(16).padStart(32, '0');
const name = (seat: number) => 'reader' + seat;

test('a lost seat is held for a minute and replacing it does not carry over a solution', async () => {
    for (const seat of [6, 7, 8]) await seed(seat);
    const host = await relay(name(6), token(6), { activity: 'dungeon', op: 'host' });
    assert.ok('relay' in host && host.relay);
    const { code } = host.relay;
    const send = (seat: number, op: string) => relay(name(seat), token(seat), { activity: 'dungeon', code, op });
    const invite = (seat: number) => relay(name(6), token(6), { activity: 'dungeon', op: 'invite', code, target: name(seat) });
    assert.ok('error' in await send(7, 'join'));
    await invite(7);
    const inbox = await relay(name(7), '', { activity: 'dungeon', op: 'invitations' });
    assert.ok('relay' in inbox && inbox.invitations?.[0]?.host === name(6));
    assert.equal(inbox.invitations[0].detail, 'Fire door');
    await relay(name(7), '', { activity: 'dungeon', op: 'decline', inviteId: inbox.invitations[0].id });
    assert.ok('error' in await send(7, 'join'));
    await invite(7);
    await send(7, 'join');
    await send(6, 'start');
    assert.ok('error' in await send(6, 'reset'));
    assert.ok('error' in await send(8, 'join'));
    const roomKey = 'seal-relay:v1:' + code;
    const room = await kv.get<{ members: { seen: number }[] }>(roomKey);
    room!.members[1]!.seen -= 61_000;
    await kv.set(roomKey, room);
    const reset = await send(6, 'reset');
    assert.ok('relay' in reset && reset.relay?.round === 0 && reset.relay.members.length === 1);
    assert.ok('error' in await send(7, 'claim'));
    await invite(8);
    await send(8, 'join');
    const next = await send(6, 'start');
    assert.ok('relay' in next && next.relay?.round === 1 && next.relay.to === name(8));
    await send(6, 'leave');
    const waiting = await send(8, 'poll');
    assert.ok('relay' in waiting && waiting.relay?.round === 0);
});
async function seed(seat: number, free = false, variantId?: string) {
    await kv.set('save:' + name(seat), { character: {
        activeDungeonRun: { token: token(seat), spentKeyId: 'key', entry: free ? 'free' : 'key', element: 'Fire', floorVersion: 2 },
        lastHollowGateStart: { token: token(seat) },
    } });
    await kv.set(key(name(seat), token(seat)), {
        playerName: name(seat), paidRelay: !free, chosenAugmentId: 'ward', variantId, mintedAt: Date.now(), currentFloor: 1,
    });
}
for (const activity of ['dungeon', 'hollow'] as const) test(activity + ' relay checks paid seats, separate clues, a full solution and personal claims', async () => {
    const seats = activity === 'dungeon' ? [1, 2] : [3, 4, 5];
    for (const seat of seats) await seed(seat);
    const host = seats[0]!;
    let code = '';
    const send = (i: number, op: string, sign?: number, round?: number) => relay(name(i), token(i), { activity, op, code, sign, round });
    async function view(i: number, op: string, sign?: number, round?: number): Promise<RelayView> {
        const result = await send(i, op, sign, round);
        assert.ok('relay' in result && result.relay, JSON.stringify(result));
        assert.ok(!JSON.stringify(result).includes(token(i)));
        return result.relay;
    }
    await seed(9, true);
    assert.ok('error' in await send(9, 'host'));
    if (activity === 'hollow') {
        await seed(9, false, 'rift-mirror-shard');
        assert.ok('error' in await send(9, 'host'));
    }
    code = (await view(host, 'host')).code;
    assert.ok('error' in await send(host, 'start'));
    assert.ok('error' in await send(9, 'join'));
    for (const i of seats.slice(1)) {
        await relay(name(host), token(host), { activity, op: 'invite', code, target: name(i) });
        await view(i, 'join');
    }
    assert.ok('error' in await send(seats[1]!, 'start'));
    await view(host, 'start');
    assert.ok('error' in await send(host, 'claim'));
    assert.ok('error' in await send(host, 'answer', 0, 1));
    assert.ok('error' in await send(9, 'poll'));
    for (const round of [1, 2, 3]) {
        for (const i of seats) {
            const v = await view(i, 'poll');
            assert.equal(v.round, round);
            assert.notEqual(v.to, name(i));
            const mark = [0, 1, 2, 3, 4].find(x => relayClue(x, round) === v.clue)!;
            await view(i, 'signal', mark, round);
        }
        for (const i of seats) {
            const v = await view(i, 'join');
            assert.ok(v.message !== undefined);
            await view(i, 'answer', relayAnswer(v.message, v.shift!), round);
        }
        assert.ok('error' in await send(host, 'signal', 1, round));
    }
    for (const i of seats) {
        assert.equal((await view(i, 'claim')).claimed, true);
        assert.equal((await view(i, 'claim')).claimed, true);
        if (activity === 'dungeon') {
            const { dungeonMapKey } = await import('./_ward.js');
            assert.equal((await kv.get<{ shortcut: boolean }>(dungeonMapKey(name(i))))?.shortcut, true);
        } else {
            const run = await kv.get<{ relaySteps: number }>(key(name(i), token(i)));
            assert.equal(run?.relaySteps, 8);
            await kv.set(key(name(i), token(i)), { ...run, relaySteps: 3 });
            await view(i, 'claim');
            assert.equal((await kv.get<{ relaySteps: number }>(key(name(i), token(i))))?.relaySteps, 3);
        }
    }
});
