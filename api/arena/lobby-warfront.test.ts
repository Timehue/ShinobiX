import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Lobby } from './_lobby-core.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coop-warfront-test-secret-at-least-32-bytes';
let kv: typeof import('../_storage.js').kv;
let handler: (req: never, res: never) => Promise<unknown>;
let token = '';
const name = 'coopwarfrontprobe';
const roster = (level = 20) => [1, 2].map((index) => ({ id: `coop-${index}`, name: `Coop ${index}`, rarity: 'rare',
    level, hp: level * 25, attack: level * 3, defense: level * 2, speed: level,
    role: index === 1 ? 'sage' : 'tracker', subRole: index === 1 ? 'support' : 'kite',
    jutsus: [{ name: 'Trained technique', kind: index === 1 ? 'heal' : 'burn', power: level + 80, cooldown: 2 }],
}));

before(async () => {
    ({ kv } = await import('../_storage.js'));
    token = (await import('../_auth.js')).issuePlayerToken(name)!;
    handler = (await import('./lobby.js')).default as unknown as typeof handler;
});
after(() => { delete process.env.SHINOBIX_QA_MEMORY_KV; delete process.env.SESSION_SECRET; });

async function post(body: Record<string, unknown>, player = name) {
    const auth = player === name ? token : (await import('../_auth.js')).issuePlayerToken(player);
    const out = { status: 200, body: {} as Record<string, unknown> };
    const res = { setHeader() { return res; }, status(status: number) { out.status = status; return res; },
        json(value: Record<string, unknown>) { out.body = value; return res; }, end() { return res; } };
    await handler({ method: 'POST', body: { name: player, ...body }, headers: { 'x-player-token': auth }, socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
    return out;
}

test('co-op start seals current earned stats and techniques, then polling preserves the same match', async () => {
    await kv.set(`save:${name}`, { character: { name, level: 20, pets: roster() } });
    const created = await post({ action: 'create' });
    assert.equal(created.status, 200);
    const code = String(created.body.code);
    assert.equal((await post({ action: 'pets', code, petIds: ['coop-1', 'coop-2'] })).status, 200);
    await kv.set(`save:${name}`, { character: { name, level: 20, pets: roster(60) } });
    const started = await post({ action: 'start', code });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const match = (started.body.lobby as Lobby).match!;
    assert.deepEqual(match.blue.slice(0, 2).map((slot) => [slot.pet.level, slot.pet.hp, slot.pet.jutsus?.[0].power]), [[60, 1500, 140], [60, 1500, 140]]);
    assert.ok([...match.blue, ...match.red].every((slot) => slot.pet.jutsus?.length && slot.pet.role === slot.role));
    await kv.set(`save:${name}`, { character: { name, level: 20, pets: roster(100) } });
    const polled = await post({ action: 'poll', code });
    assert.deepEqual((polled.body.lobby as Lobby).match, match, 'a running match must not be rewritten by later training');
    await post({ action: 'leave', code });
});

test('only the intended co-op guest can accept and the host can withdraw an unanswered invite', async () => {
    const host = 'winterfox', guest = 'moonbeam', stranger = 'rain';
    for (const player of [host, guest, stranger]) await kv.set(`save:${player}`, { character: { name: player, pets: roster() } });
    const { code } = (await post({ action: 'create' }, host)).body;
    const invite = () => post({ action: 'invite', code, target: 'Moon Beam' }, host);
    const inbox = async (player: string) => (await post({ action: 'invitations' }, player)).body.invitations as { id: string; room: string; host: string }[];
    assert.equal((await post({ action: 'poll', code }, guest)).status, 403);
    assert.equal((await post({ action: 'join', code }, guest)).status, 403);
    assert.equal((await post({ action: 'invite', code, target: guest }, stranger)).status, 403);
    assert.equal((await invite()).status, 200);
    assert.deepEqual(await inbox(stranger), []);
    const first = (await inbox(guest))[0]!;
    assert.equal(first.host, host);
    assert.equal(first.room, code);
    assert.equal((await post({ action: 'join', code, inviteId: first.id }, stranger)).status, 403);
    await post({ action: 'decline', inviteId: first.id }, guest);
    assert.deepEqual(await inbox(guest), []);
    await invite();
    const second = (await inbox(guest))[0]!;
    await post({ action: 'revoke-invite', code, target: guest }, host);
    await invite();
    assert.equal((await post({ action: 'join', code, inviteId: second.id }, guest)).status, 403);
    const third = (await inbox(guest))[0]!;
    const join = () => post({ action: 'join', code, inviteId: third.id }, guest);
    assert.equal((await join()).status, 200);
    assert.equal((await join()).status, 200, 'retry after a lost response keeps one seat');
    assert.deepEqual(await inbox(guest), []);
    const picks = { action: 'pets', code, petIds: ['coop-1', 'coop-2'] };
    const guestIds = ['coop-2', 'coop-1'];
    assert.equal((await post(picks, host)).status, 200);
    assert.equal((await post({ ...picks, petIds: guestIds }, guest)).status, 200);
    for (const player of [host, guest]) {
        const view = (await post({ action: 'poll', code }, player)).body.lobby as {
            yourPetIds: string[]; seats: Record<string, unknown>[]; match: unknown;
        };
        assert.deepEqual(view.yourPetIds, player === guest ? guestIds : picks.petIds);
        assert.equal(view.match, null);
        for (const seat of view.seats) assert.deepEqual(Object.keys(seat).sort(), ['isYou', 'name', 'petCount', 'ready', 'slot', 'team']);
    }
    const stale = await post({ action: 'start', code, petIds: guestIds }, host);
    assert.equal(stale.status, 409, 'a tab showing an old pair must refresh before it starts');
    assert.equal(((await post({ action: 'poll', code }, guest)).body.lobby as Lobby).state, 'lobby');
    await post({ action: 'invite', code, target: stranger }, host);
    assert.equal((await inbox(stranger)).length, 1);
    const started = await post({ action: 'start', code, petIds: picks.petIds }, host);
    assert.equal(started.status, 200);
    assert.deepEqual(await inbox(stranger), []);
    assert.deepEqual(((await post({ action: 'poll', code }, guest)).body.lobby as Lobby).match, (started.body.lobby as Lobby).match);
    await post({ action: 'leave', code }, host);
});

test('create and join are budgeted per player, so lobby codes cannot be walked', async () => {
    const { __resetRateLimitsForTest } = await import('../_ratelimit.js');
    __resetRateLimitsForTest();
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await post({ action: 'join', code: `Z${String(i).padStart(3, '0')}` })).status);
    assert.ok(statuses.slice(0, 20).every((status) => status !== 429), `the first 20 attempts are served: ${statuses.join(',')}`);
    assert.equal(statuses[20], 429, 'the 21st join in a minute is refused');
    assert.equal((await post({ action: 'create' })).status, 429, 'create shares the join budget');
    __resetRateLimitsForTest();
});
