/**
 * The owner's off switch and view (api/admin/catacombs-operations.ts): closing
 * the mode stops new parties and new runs, and leaves an open run alone.
 */
import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'catacombs-switch-test';
process.env.ADMIN_PASSWORD = 'r8Wq2nXv6KtYb4LmZc9Hd3Pf';
type Handler = typeof import('./party.js').default;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let party: Handler, start: Handler, state: Handler, step: Handler, leave: Handler, admin: Handler;
let audit: typeof import('../_audit.js');
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    party = (await import('./party.js')).default as unknown as Handler;
    start = (await import('./start.js')).default as unknown as Handler;
    state = (await import('./state.js')).default as unknown as Handler;
    step = (await import('./step.js')).default as unknown as Handler;
    leave = (await import('./leave.js')).default as unknown as Handler;
    admin = (await import('../admin/catacombs-operations.js')).default as unknown as Handler;
    audit = await import('../_audit.js');
});

async function seed(name: string) {
    await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
    await kv.set(`save:${name}`, { _saveVersion: 1, character: { name, level: 100, clan: 'Ember Court', hp: 9_000, maxHp: 12_000 } });
}
let requests = 0;
async function send(handler: Handler, method: string, body: Record<string, unknown>, headers: Record<string, string>) {
    const output: { status: number; body?: Record<string, any> } = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; },
        json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    await handler({ method, body, query: body, headers, socket: { remoteAddress: '127.0.0.39' } } as never, res as never);
    return output;
}
const call = (handler: Handler, player: string, body: Record<string, unknown>, method = 'POST') =>
    send(handler, method, { playerName: player, requestId: `catacombs-switch-${requests += 1}`, ...body }, { 'x-player-name': player, 'x-player-token': issueToken(player)! });
const owner = (method: string, body: Record<string, unknown> = {}) => send(admin, method, body, { 'x-admin-password': process.env.ADMIN_PASSWORD! });

/** A party is invite-only: the leader invites the player by name, and the player then joins. */
async function bringIn(leader: string, name: string, room: { id: string; version: number; inviteCode: string }) {
    const invited = await call(party, leader, { action: 'invite', partyId: room.id, expectedVersion: room.version, target: name });
    assert.equal(invited.status, 200, JSON.stringify(invited.body));
    const joined = await call(party, name, { action: 'join', inviteCode: room.inviteCode });
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    return joined.body!.party;
}
/** A ready room of `names`, every member ready. */
async function readyRoom(names: string[]) {
    for (const name of names) await seed(name);
    let room = (await call(party, names[0]!, { action: 'create' })).body!.party;
    for (const name of names.slice(1)) room = await bringIn(names[0]!, name, room);
    for (const name of names) room = (await call(party, name, { action: 'ready', partyId: room.id, expectedVersion: room.version })).body!.party;
    return room as Record<string, any>;
}

test('closing the Catacombs stops new parties and new runs, and an open run plays on', async () => {
    const playing = ['switch-a1', 'switch-a2'];
    const waiting = ['switch-b1', 'switch-b2'];
    const openRoom = await readyRoom(playing);
    const started = await call(start, playing[0]!, { partyId: openRoom.id, expectedVersion: openRoom.version });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const run = started.body!.run as Record<string, any>;
    const room = await readyRoom(waiting);
    await seed('switch-c1');

    assert.equal((await owner('GET')).body!.closed, false);
    assert.equal((await owner('POST', { action: 'set-closed', closed: true })).status, 400, 'closing needs confirm');
    const closed = await owner('POST', { action: 'set-closed', closed: true, confirm: true });
    assert.deepEqual([closed.status, closed.body!.closed], [200, true]);

    // The view names the run being played, and who is in it.
    const listed = closed.body!.runs as Array<Record<string, any>>;
    const mine = listed.find((entry) => entry.id === run.id)!;
    assert.deepEqual(mine.members.map((member: { name: string }) => member.name).sort(), playing);
    assert.deepEqual([mine.status, mine.bossesDead, mine.bosses, mine.clan], ['active', 0, 10, 'Ember Court']);

    // No new party, no joining or readying, and the ready room that was waiting cannot start.
    for (const refused of [
        await call(party, 'switch-c1', { action: 'create' }),
        await call(party, 'switch-c1', { action: 'join', inviteCode: room.inviteCode }),
        await call(start, waiting[0]!, { partyId: room.id, expectedVersion: room.version }),
    ]) assert.deepEqual([refused.status, refused.body!.errorCode], [503, 'closed']);
    const entry = (await call(party, waiting[0]!, {}, 'GET')).body!.entry;
    assert.deepEqual([entry.closed, entry.activeRunId], [true, null]);
    // Nobody is stuck in the room: unreadying and leaving still work.
    const unready = await call(party, waiting[1]!, { action: 'unready', partyId: room.id, expectedVersion: room.version });
    assert.equal(unready.status, 200, JSON.stringify(unready.body));
    assert.equal((await call(party, waiting[1]!, { action: 'leave', partyId: room.id, expectedVersion: unready.body!.party.version })).status, 200);

    // The open run is untouched: its members still read it, are told when it ends, walk it and leave it.
    const seen = (await call(state, playing[1]!, {}, 'GET')).body!.run;
    assert.deepEqual([seen.id, seen.status], [run.id, 'active']);
    const inside = (await call(party, playing[0]!, {}, 'GET')).body!.entry;
    assert.deepEqual([inside.activeRunId, inside.activeRunEndsAt], [run.id, run.endsAt]);
    const walked = await call(step, playing[1]!, { runId: run.id, x: seen.you.x, y: seen.you.y, expectedStepVersion: seen.you.stepVersion });
    assert.notEqual(walked.status, 503, 'a step in an open run is not refused by the switch');
    assert.equal((await call(leave, playing[1]!, { runId: run.id })).status, 200);

    // Reopening lets the waiting host form a party again, and both changes are in the audit log.
    const opened = await owner('POST', { action: 'set-closed', closed: false, confirm: true });
    assert.deepEqual([opened.status, opened.body!.closed], [200, false]);
    assert.equal((await call(party, 'switch-c1', { action: 'create' })).status, 200);
    const actions = (await audit.readAudit('combat', 20)).map((row) => row.action);
    assert.ok(actions.includes('catacombs.close') && actions.includes('catacombs.open'), actions.join(', '));
});

test('the view is the owner\'s alone', async () => {
    await seed('switch-d1');
    assert.equal((await send(admin, 'GET', {}, { 'x-player-name': 'switch-d1', 'x-player-token': issueToken('switch-d1')! })).status, 403);
    assert.equal((await send(admin, 'POST', { action: 'set-closed', closed: true, confirm: true }, { 'x-admin-password': 'not-the-password-000000' })).status, 403);
    assert.equal((await owner('GET')).body!.closed, false);
});
