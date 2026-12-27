import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';

// The server compiler and the source test runner wrap CommonJS defaults differently.
function route(mod: { default: unknown }) {
    const inner = mod.default as { default?: unknown };
    return (inner?.default ?? inner) as (req: unknown, res: unknown) => Promise<unknown>;
}

test('weekly practice seats only ready players, resumes their one run and never spends solo attempts', async () => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'practice-room-test-secret-in-memory-only';
    const { kv } = await import('./_storage.js');
    const { issuePlayerToken } = await import('./_auth.js');
    const party = route(await import('./weekly-boss-party.js'));
    const settle = route(await import('./towers/settle.js'));
    const state = route(await import('./towers/state.js'));
    const move = route(await import('./towers/action.js'));
    const { practiceRoom } = await import('./_weekly-boss-practice.js');
    const { towerPartyKey, loadTowerParty } = await import('./towers/_party.js');
    const { activeActor } = await import('./towers/_tower-session.js');
    const { readSession, writeSession } = await import('./towers/_tower-store.js');
    const { WEEKLY_BOSS_STATE_KEY } = await import('./weekly-boss.js');
    const spawnId = randomUUID();
    const boss = { spawnId, weekKey: '2026-W50', aiId: 'ashen-dragon', startedAt: Date.now() - 1000,
        expiresAt: Date.now() + 3600000, attemptsByPlayer: { rose: 3 }, damageByPlayer: { rose: 451 } };
    await kv.set(WEEKLY_BOSS_STATE_KEY, boss);
    const save = (name: string) => ({ character: { name, level: 80, hp: 9000, maxHp: 9000,
        stats: {}, equipment: {}, inventory: [], equippedJutsuIds: [] } });
    for (const name of ['rose', 'leaf', 'root', 'tree']) await kv.set(`save:${name}`, save(name));
    type Room = { id: string; invited: string[]; version: number; runId: string };
    const inbox = new Map<string, { id: string; host: string; memberCount: number }[]>();
    async function send(name: string, action?: string, room?: Room, extra = {}, expected = 200, handler = party) {
        const body = { playerName: name, action, spawnId, requestId: randomUUID(), partyId: room?.id,
            version: room?.version, runId: room?.runId, ...extra };
        let status = 0;
        let data: { party: Room; error?: string; invitations?: { id: string; host: string; memberCount: number }[] } = {} as never;
        const res = { status: (n: number) => { status = n; return res; }, setHeader() {}, end() {}, json(value: typeof data) { data = value; } };
        await handler({ method: action ? 'POST' : 'GET', body, query: body, headers: {
            'x-player-name': name, 'x-player-token': issuePlayerToken(name) }, socket: { remoteAddress: '127.0.0.1' } }, res);
        assert.equal(status, expected, `${action ?? 'read'} for ${name}: ${data.error}`);
        if (data.invitations) inbox.set(name, data.invitations);
        return data.party;
    }
    await send('rose', 'create', undefined, { spawnId: 'old' }, 409);
    let room = await send('rose', 'create');
    assert.ok(!('code' in room));
    await send('leaf', 'accept', room, {}, 403);
    await send('rose', 'invite', room, { target: 'rose' }, 400);
    await send('rose', 'invite', room, { target: 'unknown' }, 400);
    await kv.set('player-blocks:leaf', ['rose']);
    await send('rose', 'invite', room, { target: 'Leaf' }, 403);
    await kv.del('player-blocks:leaf');
    room = await send('rose', 'invite', room, { target: 'Leaf' });
    assert.deepEqual(room.invited, ['leaf']);
    await send('leaf');
    assert.deepEqual(inbox.get('leaf'), [{ id: room.id, host: 'rose', memberCount: 1 }]);
    await send('tree');
    assert.deepEqual(inbox.get('tree'), []);
    await send('tree', 'accept', room, {}, 403);
    await send('leaf', 'decline', room);
    assert.deepEqual(inbox.get('leaf'), []);
    room = await send('rose', 'invite', await send('rose'), { target: 'leaf' });
    room = await send('rose', 'revoke-invite', room, { target: 'leaf' });
    await send('leaf', 'accept', room, {}, 403);
    room = await send('rose', 'invite', room, { target: 'leaf' });
    room = await send('leaf', 'accept', room);
    await send('leaf', 'invite', room, { target: 'tree' }, 403);
    await send('rose', 'start', room, {}, 409);
    room = await send('rose', 'invite', room, { target: 'root' });
    room = await send('root', 'accept', room);
    await send('rose', 'invite', room, { target: 'tree' }, 409);
    await send('root', 'leave', await send('root'));
    room = await send('rose', 'ready', await send('rose'));
    room = await send('leaf', 'ready', room);
    await send('leaf', 'start', room, {}, 403);
    const requestId = randomUUID();
    const active = await send('rose', 'start', room, { requestId });
    assert.ok(active.runId);
    assert.equal((await send('rose', 'start', room, { requestId })).runId, active.runId);
    assert.equal((await send('leaf')).runId, active.runId);
    // Simulate an interrupted publication between the session write and
    // activating the lobby. Either member can recover the same run.
    const deps = practiceRoom(spawnId);
    const published = (await loadTowerParty(room.id, deps))!;
    await deps.kv!.set(towerPartyKey(room.id), { ...published, status: 'launching',
        launch: { ...published.launch, state: 'prepared' } });
    assert.equal((await send('leaf')).runId, active.runId);
    assert.equal((await loadTowerParty(room.id, deps))!.status, 'active');
    await send('leaf', undefined, active, {}, 200, state);
    await send('tree', undefined, active, {}, 403, state);
    const fight = (await readSession(active.runId))!;
    assert.equal(fight.towerId, 'weekly-practice');
    assert.equal(fight.roundCap, 20);
    assert.deepEqual(fight.actors.filter(a => !a.ai).map(a => a.ownerSlug).sort(), ['leaf', 'rose']);
    const enemy = fight.actors.find(a => a.id === fight.phaseState.bossId)!;
    assert.ok(enemy.maxHp > 0 && enemy.maxHp < 99999999);
    assert.ok((enemy.character.jutsu as Array<{name:string}>).some(j => j.name === 'Cinder Breath'));
    let current = fight;
    const players = new Set<string>();
    for (let turn = 0; turn < 4 && current.round === 1; turn++) {
        const name = activeActor(current)!.ownerSlug!;
        players.add(name);
        await send(name, 'move', active, { type: 'wait', moveToken: randomUUID() }, 200, move);
        current = (await readSession(active.runId))!;
    }
    assert.equal(players.size, 2);
    assert.ok(current.round > 1);
    await writeSession({ ...current, status: 'done', winner: 'squad' });
    await send('rose', 'settle', active, {}, 409, settle);
    assert.equal(await send('rose'), null);
    assert.deepEqual(await kv.get(WEEKLY_BOSS_STATE_KEY), boss);
    assert.deepEqual(await kv.get('save:rose'), save('rose'));
    const oldRoom = await send('rose', 'create');
    await kv.set(WEEKLY_BOSS_STATE_KEY, { ...boss, spawnId: randomUUID() });
    await send('rose', 'ready', oldRoom, {}, 409);
    assert.equal(await send('rose'), null, 'a same-week replacement has separate rooms');
});
