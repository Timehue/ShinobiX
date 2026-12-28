import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { hollowGateRunKey, type HollowGateRunToken } from './_run-token.js';
import { hollowGateWanderersForRun } from './_wanderers.js';
import { hollowGateCombatReward } from './_combat-session.js';
import { riftCast, riftDuelArt, riftFoe, type RiftId } from '../../shared/rift-guardians.js';
import { riftTechniques } from '../../shared/rift-arena.js';
import { RIFT_QUESTS } from '../sector/_rift-quest.js';
import { deepDuelArt, deepFoe, deepSignatures } from '../../shared/deep-shrine.js';
import { generateSeededHollowGateBoard } from '../../shared/hollow-gate-seeded-floor.js';
import { assertEmptyDisposablePg, configureDisposablePgTest, finishDisposablePgTest } from '../_disposable-pg-test-support.js';
const realPostgres = configureDisposablePgTest('hollow');
process.env.SESSION_SECRET = randomBytes(32).toString('hex');
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let reset: () => void;
type Handler = (req: never, res: never) => Promise<unknown>;
const handlers: Record<string, Handler> = {};
const PLAYER = 'cavernscout', TOKEN = 'wanderertoken01', KEY = hollowGateRunKey(PLAYER, TOKEN);
before(async () => {
    if (realPostgres) await assertEmptyDisposablePg();
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ __resetRateLimitsForTest: reset } = await import('../_ratelimit.js'));
    for (const name of ['floor-seal', 'step', 'event', 'combat-start', 'combat-settle', 'resume']) handlers[name] = (await import(`./${name}.js`)).default as Handler;
});
after(async () => { if (realPostgres) await finishDisposablePgTest(); });
beforeEach(async () => {
    // Finish the previous room's queued events before clearing its store.
    // Deleting an active telemetry lock can interrupt the last write.
    await (await import('../_beta-metrics.js')).flushBetaMetrics();
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    reset();
});
async function call(name: string, body: Record<string, unknown> = {}, player = PLAYER, token = TOKEN) {
    const reply = { status: 200, body: {} as Record<string, unknown> };
    const res = { setHeader: () => res, status: (status: number) => { reply.status = status; return res; }, json: (data: Record<string, unknown>) => { reply.body = data; return res; }, end: () => res };
    await handlers[name]({ method: 'POST', query: {}, body: { playerName: player, token, ...body }, headers: { 'x-player-name': player, 'x-player-token': issuePlayerToken(player) }, socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
    return reply;
}
async function seed(variantId?: string, features = false) {
    // floor-seal seals only the floor the run's seed draws.
    const board = generateSeededHollowGateBoard(1, false, variantId ? { width: 19, height: 15 } : { width: 31, height: 21 }, 'wanderer-seed', false, true, 'auto');
    const run: HollowGateRunToken = { playerName: PLAYER, mintedAt: Date.now(), seed: 'wanderer-seed', floorDepth: 5, currentFloor: 1, entryCurrencies: { ryo: 400 }, entryItems: {}, offeredAugmentIds: ['warded-step'], chosenAugmentId: 'warded-step', dailyRunOrdinal: 1, torch: 10, threat: 0, keys: 0, wardSteps: 40, ...(variantId ? { variantId, riftDistortionId: 'echoed-threat' } : {}) };
    await kv.set(KEY, run);
    await kv.set(`save:${PLAYER}`, { _saveVersion: 1, character: { name: PLAYER, village: 'Moonshadow Village', level: 20, hp: 100, maxHp: 500, ryo: 400, chakra: 100, stamina: 100, itemStacks: [], hollowGateRun: { runToken: TOKEN, serverSeed: run.seed, floor: 1 } } });
    const request = { floor: 1, width: board.width, height: board.height, playerX: board.playerX, playerY: board.playerY, tiles: board.tiles.map(t => ({ kind: t.kind, terrain: t.terrain, roomId: t.roomId })), wanderersVersion: 1, ...(features ? { floorFeaturesVersion: 1 } : {}) };
    const sealed = await call('floor-seal', request); assert.equal(sealed.status, 200, JSON.stringify(sealed.body));
    return { run: (await kv.get<HollowGateRunToken>(KEY))!, request };
}
async function stand(run: HollowGateRunToken, tile: number) {
    const manifest = run.floorManifests!['1']; run.position = { x: tile % manifest.width, y: Math.floor(tile / manifest.width) }; await kv.set(KEY, run);
}
test('floor seals a bounded roster, rival identity, immutable origins and Rift signal; reseal/resume preserve it', async () => {
    for (const variant of [undefined, 'rift-test']) {
        const { run, request } = await seed(variant);
        const npcs = hollowGateWanderersForRun(run)!;
        assert.deepEqual(npcs.map(n => n.role), ['medic', 'wayfarer', 'bandit', 'night-ninja', 'patrol']);
        assert.equal(npcs[0].sluices?.wheels.length, variant ? undefined : 2);
        if (!variant) {
            assert.equal(npcs[0].beat, 'Low water');
            assert.equal(npcs[0].beatStep, 0);
        }
        assert.notEqual(npcs[4].village, 'Moonshadow Village');
        for (const hunter of npcs.slice(2)) {
            assert.equal(run.floorManifests!['1'].nodes[String(hunter.origin)], 'battle');
            assert.notEqual(hunter.origin, run.floorManifests!['1'].riftSignal?.tileIndex);
        }
        const again = await call('floor-seal', request); assert.equal(again.status, 200); assert.deepEqual(again.body.wanderers, npcs);
        const resume = await call('resume'); assert.deepEqual((resume.body.run as { wanderers: unknown }).wanderers, npcs);
    }
});
test('traveler gifts reject remote, wrong-role, forged nodes and pending hunters; healing pays once', async () => {
    const { run } = await seed(); const medic = run.wanderers!['1'][0], wayfarer = run.wanderers!['1'][1];
    assert.equal((await call('event', { nodeId: medic.nodeId, action: 'traveler-heal' })).status, 409);
    await stand(run, medic.tile);
    assert.equal((await call('event', { nodeId: medic.nodeId, action: 'traveler-key' })).status, 409);
    assert.equal((await call('event', { nodeId: 'floor:1:tile:0', action: 'traveler-heal' })).status, 409);
    run.pendingAmbush = { nodeId: run.wanderers!['1'][2].nodeId, kind: 'battle' }; await kv.set(KEY, run);
    assert.equal((await call('event', { nodeId: medic.nodeId, action: 'traveler-heal' })).status, 409);
    run.pendingAmbush = null; await kv.set(KEY, run);
    const healed = await call('event', { nodeId: medic.nodeId, action: 'traveler-heal' }); assert.equal(healed.status, 200, JSON.stringify(healed.body));
    assert.equal((healed.body.character as { hp: number }).hp, 265);
    const replay = await call('event', { nodeId: medic.nodeId, action: 'traveler-heal' }); assert.equal((replay.body.character as { hp: number }).hp, 265);
    const after = (await kv.get<HollowGateRunToken>(KEY))!; await stand(after, wayfarer.tile);
    const key = await call('event', { nodeId: wayfarer.nodeId, action: 'traveler-key' }); assert.equal(key.status, 200); assert.equal((key.body.runState as { keys: number }).keys, 1);
    assert.equal((await call('event', { nodeId: wayfarer.nodeId, action: 'traveler-torch' })).status, 409, 'one choice per traveler');
    assert.equal(hollowGateWanderersForRun((await kv.get<HollowGateRunToken>(KEY))!)![0].spent, true);
});
test('Treasure Sense also seals roaming medic healing; wayfarer torch remains available', async () => {
    const { run } = await seed(); run.chosenAugmentId = 'treasure-sense'; run.torch = 1;
    await stand(run, run.wanderers!['1'][0].tile);
    assert.equal((await call('event', { nodeId: run.wanderers!['1'][0].nodeId, action: 'traveler-heal' })).status, 409);
    await stand(run, run.wanderers!['1'][1].tile);
    const result = await call('event', { nodeId: run.wanderers!['1'][1].nodeId, action: 'traveler-torch' }); assert.equal(result.status, 200); assert.equal((result.body.runState as { torch: number }).torch, 10);
});
for (const variant of ['rift-test', undefined]) {
    test(variant ? 'Rift hunters stay solo with a stale paid flag and invite' : 'paid Hollow Gate hunters link at combat start', async () => {
        const { readSoloPveSession } = await import('../solo-pve/_store.js');
        const relayCode = 'aabbccddee11';
        await kv.set('seal-relay:v1:' + relayCode, {
            activity: 'hollow', expires: Date.now() + 120_000,
            members: [{ name: PLAYER, token: TOKEN, trail: true }, { name: 'reed', token: 'private-token', trail: true }],
        });
        const { run } = await seed(variant);
        const hunter = run.wanderers!['1'][2];
        // Even a stale paid flag and matching invite cannot link a Rift.
        await stand({ ...run, paidRelay: true }, hunter.tile);
        const started = await call('combat-start', { floor: 1, kind: 'battle', nodeId: hunter.nodeId, mode: 'pve', relayCode });
        assert.equal(started.status, 200, JSON.stringify(started.body));
        const session = await readSoloPveSession(String(started.body.runId));
        assert.ok(session);
        if (variant) assert.equal(session.expedition, undefined);
        else assert.deepEqual(session.expedition?.allies.map(a => a.name), ['reed']);
    });
}
test('hunter combat validates moving proximity, human profile and normal battle reward exactly once', async () => {
    const { run } = await seed(); const hunter = run.wanderers!['1'][2], medic = run.wanderers!['1'][0];
    const start = (nodeId = hunter.nodeId, mode = 'pve') => call('combat-start', { floor: 1, kind: 'battle', nodeId, mode });
    assert.equal((await start()).status, 409); assert.equal((await start(medic.nodeId)).status, 409);
    await stand(run, hunter.tile); assert.equal((await start(hunter.nodeId, 'pet')).status, 409);
    run.pendingAmbush = { nodeId: 'floor:1:ambush:threat-v25', kind: 'card' }; await kv.set(KEY, run);
    assert.equal((await start()).status, 409, 'a nearby hunter cannot replace a sealed Chronicle encounter');
    run.pendingAmbush = null; await kv.set(KEY, run);
    const started = await start(); assert.equal(started.status, 200, JSON.stringify(started.body));
    const { readSoloPveSession, writeSoloPveSession } = await import('../solo-pve/_store.js');
    const session = (await readSoloPveSession(String(started.body.runId)))!;
    assert.equal(session.enemy.name, 'Cavern Bandit'); assert.equal(session.enemy.character.avatarImage, '/underground/wanderer-bandit-v1.webp'); assert.notEqual(session.enemy.character.visual, 'hollow-hound');
    session.status = 'done'; session.outcome = 'win'; session.winner = 'player';
    session.terminalEvidence = { finishedAt: Date.now(), finalMoveToken: 'hunter-win', finalVersion: session.version, finalEventSeq: session.eventSeq, winner: 'player', outcome: 'win', itemsUsed: {}, settlementState: 'pending' };
    await writeSoloPveSession(session);
    const result = await call('combat-settle', { runId: started.body.runId }); assert.equal(result.status, 200); assert.equal(result.body.won, true);
    const ryo = (result.body.character as { ryo: number }).ryo; assert.equal(ryo, 400 + Math.floor(hollowGateCombatReward(1, 'battle').ryo * 1.2));
    assert.equal((await start()).status, 409);
    const replay = await call('combat-settle', { runId: started.body.runId }); assert.equal((replay.body.character as { ryo: number }).ryo, ryo);
    assert.equal(hollowGateWanderersForRun((await kv.get<HollowGateRunToken>(KEY))!)![2].spent, true);
});
test('step seals hunter contact, retries without moving twice and resumes the exact pending fight', async () => {
    const { run } = await seed(); const manifest = run.floorManifests!['1'];
    const from = [...manifest.walkable].findIndex((v, i) => v === '1' && !manifest.nodes[String(i)] && i % manifest.width < manifest.width - 2 && manifest.walkable[i + 1] === '1' && !manifest.nodes[String(i + 1)] && manifest.walkable[i + 2] === '1' && !manifest.nodes[String(i + 2)]);
    assert(from >= 0); run.wanderers!['1'] = [ { ...run.wanderers!['1'][2], tile: from + 2 } ]; await stand(run, from);
    const req = { requestId: 'hunter-contact-step01', fromX: from % manifest.width, fromY: Math.floor(from / manifest.width), toX: (from + 1) % manifest.width, toY: Math.floor(from / manifest.width) };
    assert.equal((await call('step', { ...req, floor: 2 })).status, 409, 'a delayed request from another floor cannot move this run');
    assert.equal((await kv.get<HollowGateRunToken>(KEY))!.position!.x, req.fromX);
    const contact = await call('step', req); assert.equal(contact.status, 200); assert.deepEqual(contact.body.ambush, { nodeId: run.wanderers!['1'][0].nodeId, kind: 'battle' });
    const retry = await call('step', req); assert.equal(retry.status, 200); assert.deepEqual(retry.body.wanderers, contact.body.wanderers); assert.equal(retry.body.stepVersion, contact.body.stepVersion); assert.deepEqual(retry.body.ambush, contact.body.ambush);
    const resume = await call('resume'); assert.deepEqual((resume.body.run as { pendingAmbush: unknown }).pendingAmbush, contact.body.ambush);
    const blocked = await call('step', { ...req, requestId: 'hunter-blocked-step01', fromX: req.toX, toX: req.fromX }); assert.equal(blocked.status, 409); assert.deepEqual(blocked.body.pendingAmbush, contact.body.ambush);
});

test('two simultaneous steps advance one patrol twice, hold nearby contacts and preserve private progress', async () => {
    const { readPatrol } = await import('./_party-patrol.js');
    const { run } = await seed();
    const code = 'deadbeef0001', guest = 'silt', id = 'wanderingguest01';
    const guestKey = hollowGateRunKey(guest, id);
    const manifest = run.floorManifests!['1'];
    const width = manifest.width;
    const origin = [...manifest.walkable].findIndex((v, i) => v === '1' && i % width < width - 3
        && [0, 1, 2, 3].every(dx => manifest.walkable[i + dx] === '1' && !manifest.nodes[String(i + dx)]));
    assert.ok(origin >= 0);
    const hunter = { ...run.wanderers!['1'][2], tile: origin + 3 };
    const at = (i: number) => ({ x: i % width, y: Math.floor(i / width) });
    const base = { ...run, stepVersion: 1, patrolRoom: code, paidRelay: true, position: at(origin),
        wanderers: { '1': [hunter] }, relayUsed: true, relaySteps: 8 };
    await kv.set(KEY, base);
    await kv.set(guestKey, { ...base, playerName: guest, resolvedEncounterIds: ['1:battle:' + hunter.nodeId] });
    const room = { activity: 'hollow', expires: Date.now() + 60_000, members: [
        { name: PLAYER, token: TOKEN, trail: true, seen: Date.now() },
        { name: guest, token: id, trail: true, seen: Date.now() },
    ] };
    const roomKey = 'seal-relay:v1:' + code;
    await kv.set(roomKey, room);
    const request = { requestId: 'shared-steps-01', fromX: at(origin).x, fromY: at(origin).y, toX: at(origin + 1).x, toY: at(origin).y };
    const both = await Promise.all([call('step', request), call('step', request, guest, id)]);
    for (const reply of both) assert.equal(reply.status, 200, JSON.stringify(reply.body));
    const load = async (key: string) => (await kv.get<HollowGateRunToken>(key))!;
    const hostPatrol = await readPatrol(await load(KEY), TOKEN);
    const guestPatrol = await readPatrol(await load(guestKey), id);
    assert.equal(hostPatrol?.[0].tile, origin + 2);
    assert.equal(guestPatrol?.[0].tile, origin + 2);
    assert.equal(hostPatrol?.[0].spent, false);
    assert.equal(guestPatrol?.[0].spent, true);
    const resumed = await call('resume');
    assert.equal((resumed.body.run as { wanderers: { tile: number }[] }).wanderers[0].tile, origin + 2);
    assert.equal(JSON.stringify(resumed.body).includes(code), false);
    assert.deepEqual(hostPatrol?.[0].path?.tiles, [origin + 3, origin + 2]);
    assert.equal((await call('step', request)).body.alreadyReported, true);
    assert.deepEqual(await readPatrol(await load(KEY), TOKEN), hostPatrol);
    for (let n = 0; n < 3; n++) {
        const step = { ...request, requestId: 'guest-walk-' + n, ...(n % 2 ? {} : { fromX: request.toX, toX: request.fromX }) };
        assert.equal((await call('step', step, guest, id)).status, 200);
    }
    assert.equal((await readPatrol(await load(KEY), TOKEN))?.[0].tile, origin + 2);
    assert.equal((await load(KEY)).stepVersion, 2);
    assert.equal((await load(KEY)).pendingAmbush, null);
    assert.equal(await readPatrol({ ...base, variantId: 'rift-test' }, TOKEN), undefined);
    assert.equal(await readPatrol(base, id), undefined);
    await kv.set(roomKey, { ...room, expires: 1 });
    assert.equal(await readPatrol(base, TOKEN), undefined);
});

for (const count of [1, 2, 3]) test(`one floodgate release survives duplicate steps and reconnects with ${count} diver(s)`, async () => {
    const { run } = await seed(undefined, true);
    const gate = run.wanderers!['1'][0].sluices!.wheels[0];
    const { width, walkable } = run.floorManifests!['1'];
    const from = [gate - width, gate + width, gate - 1, gate + 1].find(t => walkable[t] === '1'
        && !run.floorFeatures!['1'].some(f => f.cells.includes(t)))!;
    assert.ok(Number.isInteger(from));
    const code = 'deadbeef0002';
    const members = [{ name: PLAYER, token: TOKEN }, { name: 'marsh', token: 'marshdiver000001' }, { name: 'mist', token: 'mistdiver000001' }]
        .slice(0, count).map(m => ({ ...m, seen: Date.now(), trail: true }));
    if (count > 1) await kv.set('seal-relay:v1:' + code, { activity: 'hollow', expires: Date.now() + 60000, members });
    for (const m of members) {
        if (m.name !== PLAYER) await kv.set('save:' + m.name, { _saveVersion: 1, character: { name: m.name,
            hp: 100, maxHp: 500, hollowGateRun: { runToken: m.token, serverSeed: run.seed, floor: 1 } } });
        await kv.set(hollowGateRunKey(m.name, m.token), { ...run, playerName: m.name,
            position: { x: from % width, y: Math.floor(from / width) },
            ...(count > 1 ? { patrolRoom: code, paidRelay: true, relayUsed: true, relaySteps: 8 } : {}) });
    }
    const step = { floorFeaturesVersion: 1, requestId: 'open-floodgate-01', fromX: from % width, fromY: Math.floor(from / width),
        toX: gate % width, toY: Math.floor(gate / width), sluices: { current: 999 } };
    const replies = await Promise.all(members.map(m => call('step', step, m.name, m.token)));
    for (const reply of replies) assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.equal((await call('step', step)).body.alreadyReported, true);
    for (const m of members) {
        const resumed = await call('resume', {}, m.name, m.token);
        assert.equal(resumed.body.live, true, JSON.stringify(resumed.body));
        const [first] = (resumed.body.run as { wanderers: { sluices: { opened: number[]; current: number } }[] }).wanderers;
        assert.deepEqual(first.sluices.opened, [gate]);
        assert.equal(first.sluices.current, 4 - count);
    }
});

test('the sealed fifth floor fields the Ferryman and preserves his first toll across resume', async () => {
    const { run } = await seed();
    const board = generateSeededHollowGateBoard(5, true, { width: 31, height: 21 }, run.seed, false, true, 'auto');
    await kv.set(KEY, { ...run, currentFloor: 5, position: undefined });
    const seal = await call('floor-seal', { floor: 5, width: board.width, height: board.height,
        playerX: board.playerX, playerY: board.playerY, tiles: board.tiles, wanderersVersion: 1, floorFeaturesVersion: 1 });
    assert.equal(seal.status, 200, JSON.stringify(seal.body));
    const tile = board.tiles.findIndex(t => t.kind === 'boss');
    const live = (await kv.get<HollowGateRunToken>(KEY))!;
    live.position = { x: tile % board.width, y: Math.floor(tile / board.width) };
    await kv.set(KEY, live);
    const start = await call('combat-start', { floor: 5, kind: 'boss', nodeId: 'floor:5:tile:' + tile, mode: 'pve' });
    assert.equal(start.status, 200, JSON.stringify(start.body));
    const { readSoloPveSession } = await import('../solo-pve/_store.js');
    const session = (await readSoloPveSession(String(start.body.runId)))!;
    assert.equal(session.enemy.name, 'The Ferryman');
    assert.equal(session.enemy.character.visual, 'ferryman');
    assert.equal(session.enemy.character.avatarImage, '/underground/ferryman-v1.webp');
    assert.equal(session.hollowGateTelegraph?.directive.phaseName, 'First Toll');
    const resumed = await call('resume');
    assert.equal((resumed.body.run as { activeCombat: { runId: string } }).activeCombat.runId, start.body.runId);
});

async function deepFloor(floor: number, enabled = true) {
    const { run } = await seed();
    const board = generateSeededHollowGateBoard(floor, floor % 5 === 0, { width: 31, height: 21 }, run.seed, false, true, 'auto');
    await kv.set(KEY, { ...run, currentFloor: floor, floorDepth: 5 * Math.ceil(floor / 5), position: undefined });
    const request = { floor, width: board.width, height: board.height, playerX: board.playerX, playerY: board.playerY,
        tiles: board.tiles, wanderersVersion: 1, floorFeaturesVersion: 1, ...(enabled ? { deepShrineVersion: 1 } : {}) };
    const reply = await call('floor-seal', request);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return { live: (await kv.get<HollowGateRunToken>(KEY))!, board, request };
}

test('a client upgrade cannot change the roster on a previously sealed deep floor', async () => {
    const { live, request } = await deepFloor(11, false);
    assert.equal(live.wanderers!['11'][0]!.device, undefined);
    const reply = await call('floor-seal', { ...request, deepShrineVersion: 1 });
    assert.equal(reply.status, 200);
    assert.deepEqual((await kv.get<HollowGateRunToken>(KEY))!.wanderers, live.wanderers);
});

for (const rift of Object.keys(riftCast) as RiftId[]) {
    test(rift + ' binds the solo arena and both teams to the quest through a reconnect', async () => {
        const definition = RIFT_QUESTS[rift]!;
        const floor = definition.floors;
        const { run } = await seed();
        const board = generateSeededHollowGateBoard(floor, true, { width: 19, height: 15 }, run.seed, false, true, 'auto');
        const boss = riftFoe(rift, 'boss');
        assert.equal(boss.name, definition.bossName);
        assert.equal(boss.visual, definition.bossAiId);
        await kv.set(KEY, { ...run, currentFloor: floor, floorDepth: floor, floorManifests: undefined,
            position: undefined, wanderers: undefined, variantId: rift, bossProfileId: definition.bossAiId,
            bossName: definition.bossName, floorWidth: board.width, floorHeight: board.height });
        const sealed = await call('floor-seal', { floor, width: board.width, height: board.height,
            playerX: board.playerX, playerY: board.playerY, tiles: board.tiles,
            wanderersVersion: 1, floorFeaturesVersion: 1, deepShrineVersion: 1 });
        assert.equal(sealed.status, 200, JSON.stringify(sealed.body));
        const live = (await kv.get<HollowGateRunToken>(KEY))!;
        const tile = board.tiles.findIndex(t => t.kind === 'boss');
        assert.equal(live.wanderers?.[String(floor)]?.[0]?.device, undefined);
        live.position = { x: tile % board.width, y: Math.floor(tile / board.width) };
        await kv.set(KEY, live);
        const start = await call('combat-start', { floor, kind: 'boss', nodeId: 'floor:' + floor + ':tile:' + tile,
            mode: 'pve', riftCourt: 'rift-forged', expedition: 'other' });
        assert.equal(start.status, 200, JSON.stringify(start.body));
        const { readSoloPveSession } = await import('../solo-pve/_store.js');
        const session = (await readSoloPveSession(String(start.body.runId)))!;
        assert.equal(session.expedition, undefined);
        assert.equal(session.encounter.metadata?.riftCourt, rift);
        assert.equal(session.enemy.name, boss.name);
        assert.equal(session.enemy.character.visual, boss.visual);
        assert.equal(session.hollowGateTelegraph?.directive.phaseName, riftTechniques[rift][0]);
        const resumed = await call('resume');
        assert.equal((resumed.body.run as { activeCombat: { runId: string } }).activeCombat.runId, start.body.runId);
        const { buildHollowGateHoundPack } = await import('../pet/_hollow-gate-showdown.js');
        const team = buildHollowGateHoundPack({ floor, runId: 'seal-' + floor, kind: 'boss' },
            Array(3).fill({ hp: 100, speed: 20, defense: 15, attack: 10, level: 12 }), false, undefined, rift);
        assert.equal(team.teamName, boss.name);
        for (const [i, pet] of team.pets.entries())
            assert.equal(riftDuelArt(pet.id, pet.name), i ? riftFoe(rift, 'battle').avatarImage : boss.avatarImage);
    });
}

test('a Rift corridor chooses the right sentry while moving hunters keep their own identity', async () => {
    const variant = 'rift-hollow-stalker';
    const { run } = await seed(variant);
    const hunters = new Set(run.wanderers!['1'].map(n => n.origin));
    const [key, kind] = Object.entries(run.floorManifests!['1'].nodes).find(([index, type]) =>
        !hunters.has(Number(index)) && (type === 'battle' || type === 'elite'))!;
    await stand(run, Number(key));
    const start = await call('combat-start', { floor: 1, kind, nodeId: 'floor:1:tile:' + key, mode: 'pve' });
    assert.equal(start.status, 200, JSON.stringify(start.body));
    const { readSoloPveSession } = await import('../solo-pve/_store.js');
    const session = (await readSoloPveSession(String(start.body.runId)))!;
    const foe = riftFoe(variant, kind === 'elite' ? 'elite' : 'battle');
    assert.equal(session.enemy.character.visual, foe.visual);
    assert.equal(session.enemy.name, foe.name);
    assert.equal(session.enemy.character.avatarImage, foe.avatarImage);
    assert.equal(session.encounter.metadata?.riftCourt, undefined);
});

for (const [floor, region] of [[10, 'vault'], [15, 'sound'], [20, 'abyss']] as const) {
    test(region + ' guardian uses the floor identity in both modes and through a resume', async () => {
        const { live, board } = await deepFloor(floor);
        const tile = board.tiles.findIndex(t => t.kind === 'boss');
        const watch = live.wanderers![String(floor)][0]!;
        assert.equal(watch.device?.region, region);
        assert.equal(watch.device.sites.length, 2);
        live.position = { x: tile % board.width, y: Math.floor(tile / board.width) };
        await kv.set(KEY, live);
        const start = await call('combat-start', { floor, kind: 'boss', nodeId: 'floor:' + floor + ':tile:' + tile, mode: 'pve' });
        assert.equal(start.status, 200, JSON.stringify(start.body));
        const { readSoloPveSession } = await import('../solo-pve/_store.js');
        const session = (await readSoloPveSession(String(start.body.runId)))!;
        const boss = deepFoe(region, 'boss');
        assert.equal(session.enemy.name, boss.name);
        assert.equal(session.enemy.character.visual, boss.visual);
        assert.equal(session.enemy.character.avatarImage, boss.avatarImage);
        assert.equal(session.hollowGateTelegraph?.directive.phaseName, deepSignatures[region][0]);
        const resumed = await call('resume');
        assert.equal((resumed.body.run as { activeCombat: { runId: string } }).activeCombat.runId, start.body.runId);
        const { buildHollowGateHoundPack } = await import('../pet/_hollow-gate-showdown.js');
        const team = buildHollowGateHoundPack({ floor, runId: 'deep-' + floor, kind: 'boss' },
            Array(3).fill({ hp: 100, speed: 20, defense: 15, attack: 10, level: 12 }), false, region);
        assert.equal(team.teamName, boss.name);
        for (const [i, pet] of team.pets.entries())
            assert.equal(deepDuelArt(pet.id, pet.name), i ? deepFoe(region, 'battle').avatarImage : boss.avatarImage);
    });

    test(region + ' shares one charge pool, keeps private bearings, rejects forged counts and resumes in step', async () => {
        const { live } = await deepFloor(floor - 4);
        const f = String(floor - 4);
        const { width, walkable, nodes } = live.floorManifests![f];
        const device = live.wanderers![f][0]!.device!;
        const site = device.sites[0]!;
        const from = [site - width, site + width, site - 1, site + 1].find(i =>
            walkable[i] === '1' && !nodes[i] && !live.floorFeatures![f].some(item => item.cells.includes(i)))!;
        assert.ok(Number.isInteger(from));
        const fromX = from % width, fromY = Math.floor(from / width), toX = site % width, toY = Math.floor(site / width);
        const code = 'deadbeef0004';
        const members = [{ name: PLAYER, token: TOKEN }, { name: 'river', token: 'riverdiver000001' }]
            .map(m => ({ ...m, seen: Date.now(), trail: true }));
        await kv.set('seal-relay:v1:' + code, { activity: 'hollow', expires: Date.now() + 60000, members });
        for (const m of members) {
            await kv.set('save:' + m.name, { _saveVersion: 1, character: { name: m.name, hp: 100, maxHp: 500,
                hollowGateRun: { runToken: m.token, serverSeed: live.seed, floor: floor - 4 } } });
            await kv.set(hollowGateRunKey(m.name, m.token), { ...live, playerName: m.name, stepVersion: 3,
                position: { x: fromX, y: fromY }, patrolRoom: code, paidRelay: true, relayUsed: true, relaySteps: 8 });
        }
        const request = { floorFeaturesVersion: 1, requestId: 'device-trip-0001', fromX, fromY, toX, toY,
            device: { remaining: 250, region: 'other' } };
        const results = await Promise.all(members.map(m => call('step', request, m.name, m.token)));
        for (const result of results) assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.equal((await call('step', request)).body.alreadyReported, true);
        const current = async (m: typeof members[number]) => {
            const reply = await call('resume', {}, m.name, m.token);
            assert.equal(reply.body.live, true, JSON.stringify(reply.body));
            const run = reply.body.run as { wanderers: NonNullable<typeof live.wanderers>[string] };
            return run.wanderers[0]!.device!;
        };
        for (const m of members) {
            const shared = await current(m);
            assert.equal(shared.region, region);
            assert.equal(shared.turn, 5);
            assert.equal(shared.remaining, region === 'vault' ? 4 : 3);
            assert.deepEqual(shared.used, [site]);
        }
        const reverse = { ...request, requestId: 'device-trip-0002', fromX: toX, fromY: toY, toX: fromX, toY: fromY };
        for (const m of members) assert.equal((await call('step', reverse, m.name, m.token)).status, 200);
        const state = await current(members[1]!);
        assert.equal(state.turn, 7);
        // Both players reversed their own stride, even though the shared
        // sequence went forward, forward, back, back.
        assert.equal(state.remaining, region === 'sound' ? 1 : 2);
        await kv.set('seal-relay:v1:' + code, { activity: 'hollow', expires: 1, members });
        const solo = await call('step', { ...request, requestId: 'device-trip-0003' }, 'river', 'riverdiver000001');
        assert.equal(solo.status, 200, JSON.stringify(solo.body));
        const separated = await current(members[1]!);
        assert.equal(separated.turn, 8);
        assert.equal(separated.remaining, region === 'sound' ? 0 : 1);
        assert.deepEqual(separated.used, [site]);
    });
}

test('floor architecture is sealed, collision is server-owned, and resume retains the same footprints', async () => {
    const { run, request } = await seed(undefined, true), manifest = run.floorManifests!['1'];
    const features = run.floorFeatures!['1']; assert(features.length > 0);
    const blocked = new Set(features.flatMap(f => f.cells));
    assert(run.wanderers!['1'].every(n => !blocked.has(n.tile)), 'travelers spawn off structural footprints');
    const target = [...blocked].find(index => [index - manifest.width, index + 1, index + manifest.width, index - 1].some(n => manifest.walkable[n] === '1' && !blocked.has(n) && Math.abs(n % manifest.width - index % manifest.width) + Math.abs(Math.floor(n / manifest.width) - Math.floor(index / manifest.width)) === 1))!;
    const from = [target - manifest.width, target + 1, target + manifest.width, target - 1].find(n => manifest.walkable[n] === '1' && !blocked.has(n) && Math.abs(n % manifest.width - target % manifest.width) + Math.abs(Math.floor(n / manifest.width) - Math.floor(target / manifest.width)) === 1)!;
    assert(from != null); await stand(run, from);
    const before = await kv.get<HollowGateRunToken>(KEY);
    const result = await call('step', { floor: 1, floorFeaturesVersion: 1, requestId: 'solid-footprint-attempt', fromX: from % manifest.width, fromY: Math.floor(from / manifest.width), toX: target % manifest.width, toY: Math.floor(target / manifest.width), floorFeatures: [] });
    assert.equal(result.status, 409); assert.deepEqual(await kv.get(KEY), before, 'blocked movement spends no torch, threat, ward or resources');
    const oldClient = await call('step', { requestId: 'old-architecture-client', fromX: from % manifest.width, fromY: Math.floor(from / manifest.width), toX: target % manifest.width, toY: Math.floor(target / manifest.width) });
    assert.match(String(oldClient.body.error), /Reload/);
    const replay = await call('floor-seal', { ...request, floorFeatures: [] }); assert.equal(replay.status, 200); assert.deepEqual(replay.body.floorFeatures, features);
    const recovered = await call('resume'); assert.deepEqual((recovered.body.run as { floorFeatures: unknown }).floorFeatures, features);
});

test('upgrading a legacy floor never puts architecture under the player or a current traveler', async () => {
    const { run, request } = await seed(); const manifest = run.floorManifests!['1'];
    const { deriveHollowGateFloorFeatures } = await import('./_floor-features.js');
    const possible = deriveHollowGateFloorFeatures(manifest, request.tiles);
    assert(possible.length > 0); const standing = possible[0].cells[0]; await stand(run, standing);
    const sealed = await call('floor-seal', { ...request, floorFeaturesVersion: 1 }); assert.equal(sealed.status, 200);
    const features = sealed.body.floorFeatures as import('../../shared/underground-floor-features.js').UndergroundFloorFeature[];
    const blocked = new Set(features.flatMap(f => f.cells)); assert(!blocked.has(standing));
    assert(run.wanderers!['1'].every(n => !blocked.has(n.tile)));
    assert.deepEqual((await kv.get<HollowGateRunToken>(KEY))!.position, run.position);
});
