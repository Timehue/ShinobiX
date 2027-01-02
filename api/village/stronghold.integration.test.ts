import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { STRONGHOLD_INTEL_TILE, STRONGHOLD_SPAWN, type StrongholdVisit } from '../../shared/sector-stronghold.js';
import { resolveSectorWeather, sectorWeatherElements } from '../../shared/sector-weather.js';
import { sectorBiomeOf } from '../../shared/sector-geo.js';
import { homeVillageForSector } from '../_war-map-sectors.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'stronghold-integration-secret-32chars';
let kv: typeof import('../_storage.js').kv;
let onlineStore: typeof import('../_realtime/online-store.js').onlineStore;
let action: typeof import('./_stronghold.js').handleStrongholdAction;
let location: typeof import('../_stronghold-presence.js');
let gate: typeof import('../_realtime/presence-gating.js').worldInteractionBlock;
let solo: typeof import('../solo-pve/_store.js');
const sector = 12;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ onlineStore } = await import('../_realtime/online-store.js'));
    const { handleStrongholdAction } = await import('./_stronghold.js');
    action = (name, operation, body) => handleStrongholdAction(name, operation, { presenceId: `test-tab-${name}`, ...body });
    location = await import('../_stronghold-presence.js');
    ({ worldInteractionBlock: gate } = await import('../_realtime/presence-gating.js'));
    solo = await import('../solo-pve/_store.js');
});

async function seed(name: string, level = 50, atSector = sector, village = 'Frostfang Village') {
    const character = { name, level, village, hp: 10000, maxHp: 10000, chakra: 1000, maxChakra: 1000,
        stamina: 1000, maxStamina: 1000, stats: {}, equipment: {}, inventory: [], itemStacks: [], jutsu: [], jutsuMastery: [] };
    await kv.set(`save:${name}`, { _saveVersion: 1, character });
    onlineStore.upsert({ name, sector: atSector, character });
}

test('a reserved PvP session blocks exploration, vault access and exit before presence catches up', async () => {
    const name = 'shbattleproof'; await seed(name);
    const entered = await action(name, 'stronghold-enter', { sector }); const visit = visitOf(entered);
    const { pvpPendingSessionKey } = await import('../pvp/_pending-session.js');
    const pointerKey = pvpPendingSessionKey(name);
    await kv.set(pointerKey, JSON.stringify({ version: 1, playerName: name, battleId: 'stronghold-proof-battle-01', role: 'p1', createdAt: Date.now(), phase: 'reserving', reservedUntil: Date.now() + 30_000 }));
    assert.equal(onlineStore.get(name)?.inBattle, undefined, 'there is no heartbeat hint to rely on');
    const blocked = await action(name, 'stronghold-step', { sector, version: visit.version, tile: visit.tile + 1 }); assert.equal(blocked.status, 409);
    assert.deepEqual(await kv.get(`stronghold:${name}:${sector}`), visit);
    assert.equal((await action(name, 'stronghold-state', { sector })).body.combatBlocked, true);
    assert.equal((await action(name, 'stronghold-leave', { sector })).status, 409);
    const { strongholdVaultReady } = await import('./_stronghold.js'); assert.equal(await strongholdVaultReady(name, sector), false);
    await kv.del(pointerKey);
    assert.equal((await action(name, 'stronghold-step', { sector, version: visit.version, tile: visit.tile + 1 })).status, 200);
});

test('a legacy visit inside new architecture relocates safely without erasing owed threat', async () => {
    const name = 'sharchitecturemigration'; await seed(name);
    const original = visitOf(await action(name, 'stronghold-enter', { sector }));
    const { buildStrongholdTiles } = await import('../../shared/sector-stronghold.js');
    const blocked = buildStrongholdTiles(sector).findIndex(tile => tile.solid);
    await kv.set(`stronghold:${name}:${sector}`, { ...original, tile: blocked, threat: 96, steps: 24, visited: [...original.visited, blocked], presenceId: undefined });
    const resumed = visitOf(await action(name, 'stronghold-enter', { sector }));
    assert.equal(resumed.id, original.id); assert.equal(resumed.steps, 24); assert.equal(resumed.threat, 96);
    assert.notEqual(resumed.tile, blocked); assert(!buildStrongholdTiles(sector)[resumed.tile].solid);
    assert.equal(resumed.version, original.version + 1); assert(resumed.visited.includes(blocked));
});

test('an adjacent solid furnishing rejects movement without charging threat or steps', async () => {
    const name = 'shsolidstep'; await seed(name);
    const visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    const { buildStrongholdTiles, STRONGHOLD_DIMS } = await import('../../shared/sector-stronghold.js');
    const tiles = buildStrongholdTiles(sector), width = STRONGHOLD_DIMS.width;
    const target = tiles.findIndex((tile, index) => tile.solid && [index - width, index + 1, index + width, index - 1].some(n => tiles[n]?.kind === 'empty' && !tiles[n].solid));
    const from = [target - width, target + 1, target + width, target - 1].find(n => tiles[n]?.kind === 'empty' && !tiles[n].solid)!;
    assert(from != null); const before = { ...visit, tile: from }; await kv.set(`stronghold:${name}:${sector}`, before);
    const result = await action(name, 'stronghold-step', { sector, version: visit.version, tile: target });
    assert.equal(result.status, 409); assert.deepEqual(await kv.get(`stronghold:${name}:${sector}`), before);
});
const visitOf = (result: Awaited<ReturnType<typeof action>>) => result.body.visit as StrongholdVisit;

test('a declaration replaces the map, admits only attackers, opens the vault for one window and restores the ordinary map', async t => {
    const { newSectorWarSession, sectorWarKey } = await import('../_sector-war.js');
    const { saveSectorWar, loadSectorWar } = await import('../_sector-war-store.js');
    const { strongholdVaultReady, strongholdVisitKey } = await import('./_stronghold.js');
    const { newInfiltration, orderOffers, orderObjective } = await import('../../shared/stronghold-siege.js');
    const { STRONGHOLD_ROOMS, STRONGHOLD_VAULT } = await import('../../shared/sector-stronghold.js');
    const name = 'siegerunner', defender = 'siegewatcher';
    await seed(name, 100);
    await seed(defender, 100, sector, 'Moonshadow Village');
    const beforeWar = visitOf(await action(name, 'stronghold-enter', { sector }));
    assert.equal(beforeWar.siege, undefined);
    const war = { ...newSectorWarSession({ sector, attackerVillage: 'Frostfang Village', defenderVillage: 'Moonshadow Village',
        winCondition: 'combat', now: Date.now() }), infiltration: newInfiltration(5) };
    t.after(async () => { await kv.del(sectorWarKey(war.id)); });
    await saveSectorWar(war);
    let visit = visitOf(await action(name, 'stronghold-state', { sector }));
    assert.equal(visit.siege?.count, 0);
    const other = visitOf(await action(defender, 'stronghold-enter', { sector }));
    assert.equal(visit.siege?.instance, other.siege?.instance);
    assert.equal((await action(defender, 'stronghold-order', { sector, version: other.version, kind: 0, route: 0 })).status, 403);
    const key = strongholdVisitKey(name, sector);
    for (let i = 0; i < 3; i++) {
        const kind = orderOffers(visit.siege!.instance, 1, i).find(k => k !== 3)!;
        const accepted = await action(name, 'stronghold-order', { sector, version: visit.version, kind, route: 0 });
        assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
        visit = visitOf(accepted);
        for (let stage = 0; stage < 3; stage++) {
            const order = visit.order!;
            assert.equal(order.stage, stage);
            const { original, room } = orderObjective(order, visit.siege!.instance);
            const target = STRONGHOLD_ROOMS[room]!;
            // Set the trusted position directly to isolate the order transaction from patrol combat.
            await kv.set(key, { ...visit, tile: (target.y + 2) * 37 + target.x + 3 });
            const input = { sector, version: visit.version, id: order.id, mark: original };
            const next = await action(name, 'stronghold-order', input);
            assert.equal(next.status, 200, JSON.stringify(next.body));
            visit = visitOf(next);
            assert.notEqual((await action(name, 'stronghold-order', input)).status, 200);
        }
        assert.equal(visit.siege?.count, i + 1);
    }
    assert.ok(visit.siege!.until > Date.now());
    await kv.set(key, { ...visit, tile: STRONGHOLD_VAULT - 1 });
    assert.equal(await strongholdVaultReady(name, sector, 'prior-war'), false);
    assert.equal(await strongholdVaultReady(name, sector, visit.siege!.instance), true);
    const live = (await loadSectorWar(war.id))!;
    await saveSectorWar({ ...live, infiltration: { ...live.infiltration!, until: Date.now() - 1 } });
    visit = visitOf(await action(name, 'stronghold-state', { sector }));
    assert.equal(visit.siege?.cycle, 2);
    assert.equal(visit.siege?.count, 0);
    await kv.del(sectorWarKey(war.id));
    visit = visitOf(await action(name, 'stronghold-state', { sector }));
    assert.equal(visit.siege, undefined);
    assert.equal(visit.tile, STRONGHOLD_SPAWN);
});

test('a new patrol settles earned HP and a restored patrol retains its sealed HP', async t => {
    let now = Date.UTC(2026, 9, 29, 12);
    t.mock.method(Date, 'now', () => now);
    const name = 'shpatrolregen'; await seed(name);
    const key = `save:${name}`;
    const original = (await kv.get<{ character: Record<string, unknown> }>(key))!;
    await kv.set(key, { ...original, _saveAt: now - 60_000, _regenAt: now - 60_000,
        character: { ...original.character, hp: 5000 } });
    let visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    for (let step = 1; step <= 25; step++) {
        const result = await action(name, 'stronghold-step', { sector, version: visit.version, tile: STRONGHOLD_SPAWN + step % 2 });
        assert.equal(result.status, 200, JSON.stringify(result.body));
        visit = visitOf(result);
    }
    const { vitalRegenPerTick } = await import('../_elapsed-state.js');
    const patrol = (await solo.readSoloPveSession(visit.patrolId!))!;
    assert.equal(patrol.player.hp, 5000 + 60 * vitalRegenPerTick(10000));
    now += 60_000;
    const restored = await action(name, 'stronghold-state', { sector });
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    assert.deepEqual(restored.body.patrol, patrol);
});

test('Obsidian Stronghold admits level 50, opens the altar, and patrol victory adds no bonus rewards', async () => {
    const name = 'shobsidian', sector = 99;
    await seed('shobsidianlow', 49, sector);
    assert.equal((await action('shobsidianlow', 'stronghold-enter', { sector })).status, 403);
    await seed(name, 50, sector);
    const entered = await action(name, 'stronghold-enter', { sector });
    assert.equal(entered.status, 200, JSON.stringify(entered.body));
    let visit = visitOf(entered);
    const { strongholdVisitKey, strongholdVaultReady } = await import('./_stronghold.js');
    const { STRONGHOLD_VAULT } = await import('../../shared/sector-stronghold.js');
    visit = { ...visit, tile: STRONGHOLD_VAULT - 1, threat: 96, steps: 24 };
    await kv.set(strongholdVisitKey(name, sector), visit);
    const step = await action(name, 'stronghold-step', { sector, version: visit.version, tile: STRONGHOLD_VAULT });
    assert.equal(step.status, 200, JSON.stringify(step.body));
    visit = visitOf(step);
    assert.equal(visit.tile, STRONGHOLD_VAULT);
    assert.equal(visit.threat, 100);
    assert.equal(await strongholdVaultReady(name, sector), false);
    const patrol = (await solo.readSoloPveSession(visit.patrolId!))!;
    assert.equal(patrol.enemy.name, 'Cinder Sentry');
    // Its portrait and battle sprite are one guard, not the borrowed story actor.
    assert.equal(patrol.enemy.character.visual, 'defender');
    assert.equal(patrol.enemy.character.avatarImage, '/portraits/pve/defender.webp');
    assert.equal(patrol.environment.biome, 'volcano');
    const before = (await kv.get<{ character: Record<string, unknown> }>(`save:${name}`))!.character;
    patrol.status = 'done'; patrol.winner = 'player'; patrol.outcome = 'win';
    patrol.terminalEvidence = { finishedAt: Date.now(), finalMoveToken: 'obsidian-win', finalVersion: patrol.version,
        finalEventSeq: patrol.eventSeq, winner: 'player', outcome: 'win', itemsUsed: {}, settlementState: 'pending' };
    await solo.writeSoloPveSession(patrol);
    const report = await action(name, 'stronghold-patrol-report', { sector, runId: patrol.sessionId });
    assert.equal(report.status, 200, JSON.stringify(report.body));
    const after = report.body.character as Record<string, unknown>;
    assert.equal(Number(after.ryo ?? 0), Number(before.ryo ?? 0));
    assert.deepEqual(after.jutsuMastery, before.jutsuMastery);
    assert.equal(visitOf(report).threat, 0);
});

test('admission needs actual sector presence and saved level 50, ignoring client level claims', async () => {
    assert.equal((await action('shmissing', 'stronghold-enter', { sector })).status, 409);
    await seed('shlow', 49);
    const rejected = await action('shlow', 'stronghold-enter', { sector, level: 100, character: { level: 100 } });
    assert.equal(rejected.status, 403);
    assert.match(String(rejected.body.error), /level 50/);
    assert.equal(await kv.get(`stronghold:shlow:${sector}`), null);
    assert.equal(location.strongholdLocation('shlow', sector), undefined);
    await seed('shminimum', 50);
    assert.equal((await action('shminimum', 'stronghold-enter', { sector, level: 1 })).status, 200);
    await seed('shwrong');
    assert.equal((await action('shwrong', 'stronghold-enter', { sector: 21 })).status, 409);
});

test('re-entry validates the saved minimum and preserves the visit when rejected', async () => {
    for (const atSector of [sector, 99]) {
        const name = `shlevelresume${atSector}`; await seed(name, 50, atSector);
        assert.equal((await action(name, 'stronghold-enter', { sector: atSector })).status, 200);
        await action(name, 'stronghold-leave', { sector: atSector });
        const before = await kv.get(`stronghold:${name}:${atSector}`);
        const save = (await kv.get<{ character: Record<string, unknown> }>(`save:${name}`))!;
        for (const level of [49, undefined, 'invalid', Infinity]) {
            await kv.set(`save:${name}`, { ...save, character: { ...save.character, level } });
            assert.equal((await action(name, 'stronghold-enter', { sector: atSector, level: 100 })).status, 403);
            assert.deepEqual(await kv.get(`stronghold:${name}:${atSector}`), before);
            assert.equal(location.strongholdLocation(name, atSector), undefined);
        }
        await kv.set(`save:${name}`, save);
        assert.equal((await action(name, 'stronghold-enter', { sector: atSector })).status, 200);
    }
});

test('War Archives intel is optional, visit-bound, idempotent, and has no economic payout', async () => {
    const name = 'shintel'; await seed(name);
    let visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    assert.equal((await action(name, 'stronghold-intel', { sector, presenceId: undefined })).status, 409, 'presence lease is required');
    assert.equal((await action(name, 'stronghold-intel', { sector, presenceId: `test-tab-${name}` })).status, 409,
        'the cache cannot be claimed remotely');
    visit = { ...visit, tile: STRONGHOLD_INTEL_TILE, visited: [...visit.visited, STRONGHOLD_INTEL_TILE] };
    await kv.set(`stronghold:${name}:${sector}`, visit);
    const before = await kv.get<{ character: Record<string, unknown> }>(`save:${name}`);
    const claimed = await action(name, 'stronghold-intel', { sector });
    assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
    assert.equal(visitOf(claimed).intelClaimed, true);
    assert.equal(visitOf(claimed).threat, visit.threat);
    assert.equal(visitOf(claimed).version, visit.version + 1);
    const replay = await action(name, 'stronghold-intel', { sector });
    assert.equal(replay.status, 200);
    assert.equal(visitOf(replay).version, visit.version + 1, 'retry returns the same claimed state');
    const claimedVisit = visitOf(claimed);
    await kv.set(`stronghold:${name}:${sector}`, { ...claimedVisit, tile: STRONGHOLD_SPAWN });
    const movedReplay = await action(name, 'stronghold-intel', { sector });
    assert.equal(movedReplay.status, 200, 'a retry after movement returns the completed receipt');
    assert.equal(visitOf(movedReplay).version, claimedVisit.version);
    assert.equal(visitOf(movedReplay).tile, STRONGHOLD_SPAWN);
    assert.deepEqual(await kv.get(`save:${name}`), before, 'intel grants no currency or items');
});

test('War Archives intel waits until an owed patrol is resolved', async () => {
    const name = 'shintelpatrol'; await seed(name);
    let visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    visit = { ...visit, tile: STRONGHOLD_INTEL_TILE, visited: [...visit.visited, STRONGHOLD_INTEL_TILE],
        threat: 100, patrolId: 'owed-intel-patrol' };
    await kv.set(`stronghold:${name}:${sector}`, visit);
    const result = await action(name, 'stronghold-intel', { sector });
    assert.equal(result.status, 409);
    assert.match(String(result.body.error), /patrol/i);
    assert.equal((await kv.get<StrongholdVisit>(`stronghold:${name}:${sector}`))?.intelClaimed, undefined);
});

test('War Archives intel cannot be claimed during combat', async () => {
    const name = 'shintelcombat'; await seed(name);
    let visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    visit = { ...visit, tile: STRONGHOLD_INTEL_TILE, visited: [...visit.visited, STRONGHOLD_INTEL_TILE] };
    await kv.set(`stronghold:${name}:${sector}`, visit);
    onlineStore.setPendingAttacker(name, { name: 'rival' });
    const result = await action(name, 'stronghold-intel', { sector });
    assert.equal(result.status, 409);
    assert.match(String(result.body.error), /combat or travel/i);
    assert.equal((await kv.get<StrongholdVisit>(`stronghold:${name}:${sector}`))?.intelClaimed, undefined);
    onlineStore.clearPendingAttacker(name);
});

test('the authenticated public route drives entry, movement and exit and rejects another identity', async () => {
    const { default: handler } = await import('./hush-infiltration.js');
    const { issuePlayerToken } = await import('../_auth.js');
    const name = 'shhttproute'; await seed(name, 50, sector, homeVillageForSector(sector));
    async function post(operation: string, fields: Record<string, unknown> = {}) {
        const result: { status: number; body: Record<string, unknown> } = { status: 200, body: {} };
        const response = { setHeader() { return response; }, status(status: number) { result.status = status; return response; },
            json(body: Record<string, unknown>) { result.body = body; return response; }, end() { return response; } };
        await (handler as unknown as (req: never, res: never) => Promise<unknown>)({ method: 'POST', query: {}, body: { action: `stronghold-${operation}`, playerName: name, sector, presenceId: 'http-route-lease', ...fields },
            headers: { 'x-player-name': name, 'x-player-token': issuePlayerToken(name), 'x-forwarded-for': '10.43.0.1' }, socket: { remoteAddress: '10.43.0.1' } } as never, response as never);
        return result;
    }
    assert.equal((await post('enter', { playerName: 'somebodyelse' })).status, 403);
    const enter = await post('enter'); assert.equal(enter.status, 200, JSON.stringify(enter.body));
    for (const level of [50, 99]) {
        const save = (await kv.get<{ character: Record<string, unknown> }>(`save:${name}`))!;
        await kv.set(`save:${name}`, { ...save, character: { ...save.character, level } });
        const beforeSave = await kv.get(`save:${name}`), beforeVisit = await kv.get(`stronghold:${name}:${sector}`);
        const raid = await post('enter', { action: 'start', level: 100 });
        assert.equal(raid.status, 403, JSON.stringify(raid.body));
        assert.match(String(raid.body.error), /requires level 100/);
        assert.deepEqual(await kv.get(`save:${name}`), beforeSave, 'under-level raid admission has no save/economy side effects');
        assert.deepEqual(await kv.get(`stronghold:${name}:${sector}`), beforeVisit, 'under-level raid leaves exploration intact');
    }
    const saved = (await kv.get<{ character: Record<string, unknown> }>(`save:${name}`))!;
    await kv.set(`save:${name}`, { ...saved, character: { ...saved.character, level: 100 } });
    const defended = await post('enter', { action: 'start' });
    assert.equal(defended.status, 400, JSON.stringify(defended.body));
    assert.match(String(defended.body.error), /cannot infiltrate your own village/);
    const visit = enter.body.visit as StrongholdVisit;
    const moved = await post('step', { tile: visit.tile + 1, version: visit.version });
    assert.equal((moved.body.visit as StrongholdVisit).threat, 4);
    assert.equal((await post('leave')).status, 200);
    assert.equal((await post('state')).status, 409);
});

test('server rejects walls and stale steps; reload and leave retain exploration and threat', async () => {
    await seed('shwalker');
    let visit = visitOf(await action('shwalker', 'stronghold-enter', { sector }));
    assert.equal((await action('shwalker', 'stronghold-step', { sector, version: visit.version, tile: 0 })).status, 409);
    const step = { sector, version: visit.version, tile: visit.tile + 1 };
    visit = visitOf(await action('shwalker', 'stronghold-step', step));
    assert.equal(visit.threat, 4);
    assert.equal(visitOf(await action('shwalker', 'stronghold-step', step)).steps, 1);
    await action('shwalker', 'stronghold-leave', { sector });
    assert.equal(location.strongholdLocation('shwalker', sector), undefined);
    assert.deepEqual(visitOf(await action('shwalker', 'stronghold-enter', { sector })), visit);
});

test('only interior peers appear, and PvP co-location separates the stronghold from outside', async () => {
    await seed('shinside1'); await seed('shinside2'); await seed('shoutside');
    await action('shinside1', 'stronghold-enter', { sector });
    assert.match(gate(onlineStore.get('shinside1'), onlineStore.get('shoutside'))!.error, /inside the stronghold/);
    await action('shinside2', 'stronghold-enter', { sector });
    assert.equal(gate(onlineStore.get('shinside1'), onlineStore.get('shinside2')), null);
    const snapshot = await action('shinside1', 'stronghold-state', { sector });
    const peers = snapshot.body.peers as Array<{ name: string; stronghold?: { tile: number } }>;
    assert.ok(peers.some(p => p.name === 'shinside2' && p.stronghold?.tile === STRONGHOLD_SPAWN));
    assert.ok(!peers.some(p => p.name === 'shoutside'));
    const t = Date.now();
    location.touchStrongholdPresence('shexpired', sector, STRONGHOLD_SPAWN, t);
    assert.equal(location.strongholdLocation('shexpired', sector, t + location.STRONGHOLD_PRESENCE_TTL + 1), undefined);
});

test('queued polls and steps cannot re-enter after exit; another tab replaces the old exploration lease', async () => {
    const name = 'shlease'; await seed(name);
    const visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    assert.equal((await action(name, 'stronghold-leave', { sector })).status, 200);
    assert.equal((await action(name, 'stronghold-state', { sector })).status, 409);
    assert.equal((await action(name, 'stronghold-step', { sector, tile: visit.tile + 1, version: visit.version })).status, 409);
    assert.equal(location.strongholdLocation(name, sector), undefined);
    await action(name, 'stronghold-enter', { sector, presenceId: 'new-tab-lease' });
    assert.equal((await action(name, 'stronghold-state', { sector })).status, 409);
    assert.equal((await action(name, 'stronghold-leave', { sector })).status, 409);
    assert.equal((await action(name, 'stronghold-state', { sector, presenceId: 'new-tab-lease' })).status, 200);
});

test('combat retains interior presence while the exploration screen is unmounted', async () => {
    const name = 'shcombatpresence'; await seed(name);
    const now = Date.now();
    location.touchStrongholdPresence(name, sector, STRONGHOLD_SPAWN, now - location.STRONGHOLD_PRESENCE_TTL - 1);
    onlineStore.setInBattle(name, true);
    assert.equal(location.strongholdLocation(name, sector, now)?.tile, STRONGHOLD_SPAWN);
    onlineStore.setInBattle(name, false);
    assert.equal(location.strongholdLocation(name, sector, now), undefined);
});

for (const outcome of ['loss', 'fled'] as const) test(`patrol ${outcome} settles once, removes interior presence and returns to the entrance`, async () => {
    const name = `sh${outcome}`; await seed(name);
    let visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    for (let n = 1; n <= 25; n++) visit = visitOf(await action(name, 'stronghold-step', { sector, version: visit.version, tile: STRONGHOLD_SPAWN + n % 2 }));
    const session = (await solo.readSoloPveSession(visit.patrolId!))!;
    session.status = 'done'; session.winner = 'enemy'; session.outcome = outcome;
    session.player.hp = outcome === 'loss' ? 0 : 5000;
    session.terminalEvidence = { finishedAt: Date.now(), finalMoveToken: `test-${outcome}`, finalVersion: session.version,
        finalEventSeq: session.eventSeq, winner: 'enemy', outcome, itemsUsed: {}, settlementState: 'pending' };
    await solo.writeSoloPveSession(session);
    const report = await action(name, 'stronghold-patrol-report', { sector, runId: session.sessionId });
    assert.equal(report.status, 200, JSON.stringify(report.body));
    assert.equal(report.body.runId, session.sessionId);
    assert.equal(report.body.won, false);
    assert.equal(visitOf(report).tile, STRONGHOLD_SPAWN);
    assert.equal(visitOf(report).threat, 0);
    assert.equal(location.strongholdLocation(name, sector), undefined);
    assert.equal((await action(name, 'stronghold-state', { sector })).status, 409);
    const replay = await action(name, 'stronghold-patrol-report', { sector, runId: session.sessionId });
    assert.equal(replay.body.runId, session.sessionId);
    assert.equal(replay.body._saveVersion, report.body._saveVersion);
    assert.equal(location.strongholdLocation(name, sector), undefined);
});

test('25 steps seal one patrol; retries resume it, victory settles once and resumes the same tile', async () => {
    const name = 'shpatrol'; await seed(name);
    let visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    for (let count = 1; count <= 25; count++) {
        const result = await action(name, 'stronghold-step', { sector, version: visit.version, tile: STRONGHOLD_SPAWN + count % 2 });
        assert.equal(result.status, 200, JSON.stringify(result.body));
        visit = visitOf(result);
    }
    assert.equal(visit.threat, 100); assert.ok(visit.patrolId);
    const runId = visit.patrolId!;
    const sealed = (await solo.readSoloPveSession(runId))!;
    assert.equal(sealed.enemy.name, 'Stronghold Sentry');
    assert.equal(sealed.enemy.character.visual, 'defender');
    assert.equal(sealed.enemy.character.avatarImage, '/portraits/pve/defender.webp');
    const resumed = await action(name, 'stronghold-enter', { sector });
    assert.equal((resumed.body.patrol as { sessionId: string }).sessionId, runId);
    const stopped = visitOf(await action(name, 'stronghold-step', { sector, version: visit.version, tile: STRONGHOLD_SPAWN }));
    assert.equal(stopped.steps, 25);
    assert.equal((await action(name, 'stronghold-patrol-report', { sector, runId })).status, 409);
    const session = (await solo.readSoloPveSession(runId))!;
    session.status = 'done'; session.winner = 'player'; session.outcome = 'win'; session.player.hp = 8000;
    session.terminalEvidence = { finishedAt: Date.now(), finalMoveToken: 'test-win', finalVersion: session.version,
        finalEventSeq: session.eventSeq, winner: 'player', outcome: 'win', itemsUsed: {}, settlementState: 'pending' };
    await solo.writeSoloPveSession(session);
    const result = await action(name, 'stronghold-patrol-report', { sector, runId });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.runId, runId);
    assert.equal(result.body.won, true); assert.equal(visitOf(result).threat, 0);
    assert.equal(visitOf(result).tile, visit.tile); assert.equal(visitOf(result).patrolId, undefined);
    assert.equal((result.body.character as { hp: number }).hp, 8000);
    const replay = await action(name, 'stronghold-patrol-report', { sector, runId });
    assert.equal(replay.body.runId, runId);
    assert.equal(replay.body._saveVersion, result.body._saveVersion);
});

test('a patrol fights under the sector sky, the same one the vault fight in this stronghold seals', async () => {
    const name = 'shpatrolsky'; await seed(name);
    let visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    const skyAt = (ms: number) => sectorWeatherElements(resolveSectorWeather(sectorBiomeOf(sector), sector, ms));
    let before = skyAt(Date.now());
    for (let count = 1; count <= 25; count++) {
        if (count === 25) before = skyAt(Date.now());
        visit = visitOf(await action(name, 'stronghold-step', { sector, version: visit.version, tile: STRONGHOLD_SPAWN + count % 2 }));
    }
    const afterwards = skyAt(Date.now());
    const env = (await solo.readSoloPveSession(visit.patrolId!))!.environment;
    // A sealed clear sky is still a string; undefined would mean nothing was sealed.
    assert.equal(typeof env.weatherPositiveElement, 'string');
    assert.ok(
        [before, afterwards].some((sky) => sky.positiveElement === env.weatherPositiveElement && sky.negativeElement === env.weatherNegativeElement),
        `sealed ${JSON.stringify(env)} is not the sector's scheduled sky ${JSON.stringify([before, afterwards])}`,
    );
});

test('an engaged player cannot leave or move through a pending PvP attack', async () => {
    const name = 'shengaged'; await seed(name);
    const visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    onlineStore.setPendingAttacker(name, { name: 'rival' });
    assert.equal((await action(name, 'stronghold-leave', { sector })).status, 409);
    assert.equal((await action(name, 'stronghold-step', { sector, version: visit.version, tile: visit.tile + 1 })).status, 409);
    onlineStore.clearPendingAttacker(name);
});

test('final Anbu admission requires vault proximity and refuses an unresolved patrol', async () => {
    const { strongholdVaultReady, strongholdVisitKey } = await import('./_stronghold.js');
    const { STRONGHOLD_VAULT } = await import('../../shared/sector-stronghold.js');
    const name = 'shvault'; await seed(name);
    const visit = visitOf(await action(name, 'stronghold-enter', { sector }));
    assert.equal(await strongholdVaultReady(name, sector), false);
    const atVault = { ...visit, tile: STRONGHOLD_VAULT - 1 };
    await kv.set(strongholdVisitKey(name, sector), atVault);
    location.touchStrongholdPresence(name, sector, atVault.tile);
    assert.equal(await strongholdVaultReady(name, sector), true);
    onlineStore.startTravel(name, 21, Date.now() - 1);
    assert.equal(await strongholdVaultReady(name, sector), false, 'a fresh interior stamp cannot admit a player who left the sector');
    onlineStore.startTravel(name, sector, Date.now() - 1); onlineStore.get(name);
    onlineStore.startTravel(name, 21, Date.now() + 10_000);
    assert.equal(await strongholdVaultReady(name, sector), false, 'travel cannot race the async vault admission');
    onlineStore.startTravel(name, sector, Date.now() - 1); onlineStore.get(name);
    await kv.set(strongholdVisitKey(name, sector), { ...atVault, threat: 100, patrolId: 'owed' });
    assert.equal(await strongholdVaultReady(name, sector), false);
});
