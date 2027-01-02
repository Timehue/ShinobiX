import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryOnlineStateStore } from './online-store.js';
import { toPlayerRecord } from './presence-input.js';

// Deterministic fake clock so staleness is testable without sleeps.
function makeStore(offlineAfterMs = 60_000) {
    let t = 1_000;
    const store = new MemoryOnlineStateStore({ offlineAfterMs, now: () => t });
    return { store, advance: (ms: number) => { t += ms; }, at: () => t };
}

test('a restart or expired presence restores equipment from the save; a newer equip wins a racing cold read', () => {
    const { store, advance } = makeStore(1000);
    const model = { assetId: 'b'.repeat(32), version: 'c'.repeat(64) };
    const beat = { name: 'traveler', sector: 40, character: null };
    store.upsert(beat);
    const restored = makeStore().store;
    restored.restore(store.snapshot());
    assert.deepEqual(restored.upsert({ ...beat, restoredPlayerModel: model }).playerModel, model);
    advance(1001);
    assert.deepEqual(store.upsert({ ...beat, restoredPlayerModel: model }).playerModel, model);
    advance(1001);
    store.setPlayerModel(beat.name, null);
    assert.equal(store.upsert({ ...beat, restoredPlayerModel: model }).playerModel, undefined);
});

test('upsert is case-insensitive; get/list reflect it', () => {
    const { store } = makeStore();
    store.upsert({ name: 'Rill', sector: 40, character: { level: 5 } });
    const p = store.get('rill');
    assert.ok(p, 'lookup is case-insensitive');
    assert.equal(p!.name, 'rill');
    assert.equal(p!.displayName, 'Rill');
    assert.equal(p!.sector, 40);
    assert.equal(store.list().length, 1);
    assert.equal(store.size(), 1);
});

test('a server NPC keeps its art and walking gait across sector borders', () => {
    const { store, at } = makeStore();
    const npc = { name: 'Kuroto', sector: 46, character: null };
    const ref = { assetId: 'a'.repeat(32), version: 'b'.repeat(64) };
    store.upsert(npc);
    const restored = store.upsert({ ...npc, serverPlayerModel: ref });
    assert.deepEqual(toPlayerRecord(restored).character.playerModel, ref);
    assert.deepEqual(restored.gaitPresentation, { gait: 'walk', style: 'A' });
    const crossed = store.startTravel(npc.name, 47, at(), npc.sector, 78);
    assert.ok(crossed);
    assert.equal(crossed.sector, 47);
    assert.deepEqual(toPlayerRecord(crossed).character.playerModel, ref);
    assert.deepEqual(toPlayerRecord(crossed).gaitPresentation, { gait: 'walk', style: 'A' });
    const disabled = store.upsert({ ...npc, sector: 47, serverPlayerModel: null });
    assert.equal(disabled.playerModel, undefined);
    assert.equal(disabled.gaitPresentation, undefined);
});

test('cold player presence carries the saved starter across refreshes', () => {
    const { store } = makeStore();
    const player = { name: 'Player', sector: 46, character: null };
    store.upsert({ ...player, restoredStarterWorldModel: 'starter-two' });
    assert.equal(toPlayerRecord(store.upsert(player)).character.starterWorldModel, 'starter-two');
});

test('upsert preserves pendingAttacker and connectedAt and rejects an unleased teleport', () => {
    const { store, advance } = makeStore();
    const first = store.upsert({ name: 'rill', sector: 1, character: null });
    assert.equal(store.setPendingAttacker('rill', { name: 'zayah' }), true);
    advance(2_000);
    const second = store.upsert({ name: 'rill', sector: 2, character: null });
    assert.equal(second.connectedAt, first.connectedAt, 'connectedAt is stable');
    assert.deepEqual(second.pendingAttacker, { name: 'zayah' }, 'pendingAttacker survives a refresh');
    assert.equal(second.sector, 1, 'presence cannot teleport an established session');
});

test('a stale cancellation preserves the next trip and a matching cancellation prevents arrival', () => {
    const { store, advance, at } = makeStore();
    store.upsert({ name: 'rill', sector: 1, character: null });
    const deadline = at() + 3000;
    assert.ok(store.startTravel('rill', 2, deadline, 1, 55));
    store.cancelTravel('rill', deadline - 1);
    assert.equal(store.listSector(1)[0]?.travelDestinationSector, 2);
    store.cancelTravel('rill', deadline);
    advance(3001);
    const player = store.listSector(1)[0];
    assert.equal(player?.sector, 1);
    assert.equal(player.travelDestinationTile, undefined);
    assert.equal(player.travelDestinationSector, undefined);
    assert.equal(player.travelingUntil, undefined);
    assert.equal(store.consumeSettledTravel('rill'), false);
});

test('server-issued travel changes sector only after its arrival deadline', () => {
    const { store, advance, at } = makeStore();
    store.upsert({ name: 'rill', sector: 1, character: null });
    assert.ok(store.startTravel('rill', 2, at() + 3_000));
    assert.equal(store.upsert({ name: 'rill', sector: 2, character: null }).sector, 1);
    advance(3_000);
    assert.equal(store.upsert({ name: 'rill', sector: 2, character: null }).sector, 2);
    assert.equal(store.listSector(1).length, 0);
    assert.deepEqual(store.listSector(2).map((p) => p.name), ['rill']);
});

test('travel OUT of the safe zone survives origin-0 heartbeats during the mask', () => {
    // Regression (the "can't see players in the same sector" outage): a player in
    // the village (sector 0) travels to a wild sector. The client keeps reporting
    // sector 0 — its ORIGIN — for the whole 3s travel mask, because currentSector
    // only flips to the destination on arrival. Those origin-0 beats must NOT be
    // treated as a safe-zone exit that wipes the outbound lease, or the arrival
    // beat has no lease to settle and the player is stranded at 0 forever,
    // invisible to their real sector and to everyone standing in it.
    const { store, advance, at } = makeStore();
    store.upsert({ name: 'rill', sector: 0, character: null });          // standing in the village
    assert.ok(store.startTravel('rill', 5, at() + 3_000));               // depart for wild sector 5
    advance(1_000);
    const midTravel = store.upsert({ name: 'rill', sector: 0, character: null }); // mask beat: still 0
    assert.equal(midTravel.sector, 0, 'still at the origin during the mask');
    assert.equal(midTravel.travelDestinationSector, 5, 'outbound lease is NOT wiped by the origin-0 beat');
    advance(2_100);
    const arrived = store.upsert({ name: 'rill', sector: 5, character: null }); // arrival beat
    assert.equal(arrived.sector, 5, 'arrives in the destination sector, visible to its peers');
    assert.deepEqual(store.listSector(5).map((p) => p.name), ['rill']);
    assert.equal(store.listSector(0).length, 0);
});

test('a stale origin-0 beat on the arrival boundary does not bounce the player home', () => {
    // Harder variant: the beat carrying the client's stale origin (0) lands at the
    // EXACT moment the lease matures. The store settles the trip to the destination
    // on that beat, so honoring the 0 would immediately bounce the just-arrived
    // player back to the safe zone and strand them. The lease-authoritative guard
    // must keep them at the destination.
    const { store, advance, at } = makeStore();
    store.upsert({ name: 'rill', sector: 0, character: null });
    assert.ok(store.startTravel('rill', 7, at() + 3_000));
    advance(3_000); // now === arrivalAt: the lease matures on this beat
    const arrived = store.upsert({ name: 'rill', sector: 0, character: null }); // still reporting origin 0
    assert.equal(arrived.sector, 7, 'settled destination wins over the stale origin-0 beat');
    assert.deepEqual(store.listSector(7).map((p) => p.name), ['rill']);
    assert.equal(store.listSector(0).length, 0);
});

test('a genuine safe-zone return (no active lease) still snaps to sector 0', () => {
    // The guard above must not weaken the normal safe-zone exit: a player standing
    // in a wild sector who walks back to the village (no outbound lease) still
    // moves to sector 0 on the next beat.
    const { store } = makeStore();
    store.upsert({ name: 'rill', sector: 5, character: null });
    const home = store.upsert({ name: 'rill', sector: 0, character: null });
    assert.equal(home.sector, 0, 'safe-zone exit still works without a lease');
});

test('validated edge travel reconciles a stale presence origin sector', () => {
    let now = 1_000;
    const store = new MemoryOnlineStateStore({ now: () => now });
    store.upsert({ name: 'rill', sector: 40, character: null, tile: 78 });

    const started = store.startTravel('rill', 10, now + 3_000, 55);
    assert.equal(started?.sector, 55);
    assert.equal(store.listSector(40).length, 0);
    assert.equal(store.listSector(55)[0]?.name, 'rill');

    now += 3_000;
    const arrived = store.upsert({ name: 'rill', sector: 10, character: null, tile: 67 });
    assert.equal(arrived.sector, 10);
    assert.equal(store.listSector(55).length, 0);
    assert.equal(store.listSector(10)[0]?.name, 'rill');
});

test('server-issued travel settles without a client-authored destination update', () => {
    const { store, advance, at } = makeStore();
    store.upsert({ name: 'rill', sector: 1, character: null, tile: 10 });
    assert.ok(store.startTravel('rill', 2, at() + 3_000, undefined, 55));
    advance(3_000);
    const settled = store.get('rill');
    assert.equal(settled?.sector, 2);
    assert.equal(settled?.tile, 55);
    assert.equal(settled?.travelingUntil, undefined);
    assert.equal(store.consumeSettledTravel('rill'), true);
    assert.equal(store.consumeSettledTravel('rill'), false, 'settlement signal is one-shot');
});

test('stale mid-travel disconnect is swept at its matured destination', () => {
    const { store, advance, at } = makeStore(60_000);
    store.upsert({ name: 'rill', sector: 1, character: null });
    assert.ok(store.startTravel('rill', 2, at() + 3_000));
    advance(60_001);
    const [removed] = store.sweepStale();
    assert.equal(removed?.sector, 2, 'sleeper materialization receives the destination');
    assert.equal(removed?.departureSector, 1, 'socket departure still targets the room that saw the player');
    assert.equal(removed?.travelingUntil, undefined);
});

test('moveToTile refreshes a player and increments movement sequence', () => {
    const { store } = makeStore();
    store.upsert({ name: 'rill', sector: 1, character: null, tile: 112 });
    const firstSequence = store.moveToTile('rill', 113)?.movementSeq;
    assert.equal(store.moveToTile('rill', 26), null, 'the solid gate outskirts reject a move');
    const second = store.moveToTile('rill', 114);
    assert.equal(firstSequence, 1);
    assert.equal(second?.movementSeq, 2);
    assert.equal(second?.tile, 114);
});

test('character falls back to the previously-stored slim character', () => {
    const { store } = makeStore();
    store.upsert({ name: 'rill', sector: 1, character: { level: 9 } });
    const next = store.upsert({ name: 'rill', sector: 1, character: null });
    assert.deepEqual(next.character, { level: 9 });
});

test('stale entries disappear from get/list and are removed by sweepStale', () => {
    const { store, advance } = makeStore(60_000);
    store.upsert({ name: 'rill', sector: 1, character: null });
    assert.equal(store.list().length, 1);
    advance(60_001); // just past the offline window
    assert.equal(store.get('rill'), null, 'stale get returns null');
    assert.equal(store.list().length, 0, 'stale entry excluded from list');
    assert.equal(store.size(), 1, 'still in the map until swept');
    const removed = store.sweepStale();
    assert.deepEqual(removed.map((p) => p.name), ['rill']);
    assert.equal(store.size(), 0, 'swept out of the map');
});

test('setPendingAttacker returns false for an offline target', () => {
    const { store, advance } = makeStore(60_000);
    store.upsert({ name: 'rill', sector: 1, character: null });
    advance(60_001);
    assert.equal(store.setPendingAttacker('rill', { name: 'x' }), false, 'cannot queue on a stale target');
    assert.equal(store.setPendingAttacker('ghost', { name: 'x' }), false, 'cannot queue on an absent target');
});

test('clearPendingAttacker and setInBattle mutate in place', () => {
    const { store } = makeStore();
    store.upsert({ name: 'rill', sector: 1, character: null });
    store.setPendingAttacker('rill', { name: 'z' });
    store.clearPendingAttacker('rill');
    assert.equal(store.get('rill')!.pendingAttacker, null);
    store.setInBattle('rill', true);
    assert.equal(store.get('rill')!.inBattle, true);
    store.setInBattle('rill', false);
    assert.equal(store.get('rill')!.inBattle, undefined, 'false clears the flag');
});

test('a client-claimed inBattle confers NO immunity — the flag is server-owned (F01)', () => {
    // The target-side reads of `inBattle` grant attack immunity. A beat used to
    // set it, so a tampered client could stand in the wild un-attackable
    // forever. upsert now ignores the claim in both directions: it cannot set
    // the flag, and it cannot clear one a fight host set.
    const { store } = makeStore();
    store.upsert({ name: 'rill', sector: 1, character: null, inBattle: true });
    assert.equal(store.get('rill')!.inBattle, undefined, 'a claim sets nothing');
    store.setInBattle('rill', true);
    store.upsert({ name: 'rill', sector: 1, character: null, inBattle: false });
    assert.equal(store.get('rill')!.inBattle, true, 'a claim clears nothing a fight host set');
    store.upsert({ name: 'rill', sector: 1, character: null });
    assert.equal(store.get('rill')!.inBattle, true, 'and it survives an ordinary beat');
    store.setInBattle('rill', false);
    assert.equal(store.get('rill')!.inBattle, undefined);
});

test('a client-claimed travelingUntil confers NO immunity — only a minted lease does', () => {
    // "Target is traveling" is a hard 409 in attackBlock / sessionOpponentBlock /
    // challengeBlock, so if presence honoured a self-reported travelingUntil a
    // tampered client could re-assert it every beat and stand in the wild
    // permanently un-attackable while still farming it.
    //
    // It cannot: upsert seeds travelingUntil from `prev` alone and never reads
    // `entry.travelingUntil`, so the field is accepted by the handler, capped by
    // capTravelingUntil, and then discarded. This test exists because that is
    // invisible at the call site — api/player/heartbeat.ts and
    // api/_realtime/socket.ts both still PASS the client value in, which reads
    // exactly like it is trusted. If a future upsert starts honouring it, the
    // immunity hole opens silently; this fails first.
    const { store, at } = makeStore();
    store.upsert({ name: 'rill', sector: 5, character: null });
    store.upsert({ name: 'rill', sector: 5, character: null, travelingUntil: at() + 600_000 });
    assert.equal(store.get('rill')!.travelingUntil, undefined,
        'a self-reported travel window must never reach the presence row');

    // The server-minted path is the only one that sets it.
    assert.ok(store.startTravel('rill', 6, at() + 3_000));
    assert.equal(store.get('rill')!.travelingUntil, at() + 3_000);

    // ...and a beat cannot EXTEND a real lease either.
    store.upsert({ name: 'rill', sector: 5, character: null, travelingUntil: at() + 600_000 });
    assert.equal(store.get('rill')!.travelingUntil, at() + 3_000, 'the lease deadline is not client-extendable');
});

test('remove forgets the player', () => {
    const { store } = makeStore();
    store.upsert({ name: 'rill', sector: 1, character: null });
    store.remove('RILL');
    assert.equal(store.get('rill'), null);
    assert.equal(store.size(), 0);
});

// ── Snapshot / restore across a process restart ──────────────────────────────
// Presence is process memory, so every deploy blanked the online roster: players
// vanished from each other's sectors and the online count read 0 until each
// client's next heartbeat. These pin the handover semantics.

test('snapshot carries identity and position but never the character blob', () => {
    const { store } = makeStore();
    store.upsert({ name: 'Rill', sector: 7, character: { level: 42, avatarImage: 'data:image/webp;base64,AAAA' } });

    const rows = store.snapshot();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, 'rill');
    assert.equal(rows[0].displayName, 'Rill');
    assert.equal(rows[0].sector, 7);
    // The blob is what would make this write expensive at 200 players; the next
    // heartbeat (~20s) refills display data anyway.
    assert.equal('character' in rows[0], false);
});

test('restore brings players back into their sector on a fresh store', () => {
    const { store } = makeStore();
    store.upsert({ name: 'Rill', sector: 7, character: { level: 1 } });
    store.upsert({ name: 'Nyne', sector: 7, character: { level: 2 } });
    const rows = store.snapshot();

    // A brand-new process: empty store, same clock.
    const fresh = new MemoryOnlineStateStore({ offlineAfterMs: 60_000, now: () => 1_000 });
    assert.equal(fresh.list().length, 0, 'a new process starts empty — the bug being fixed');
    assert.equal(fresh.restore(rows), 2);
    assert.equal(fresh.list().length, 2);
    assert.deepEqual(fresh.listSector(7).map((p) => p.name).sort(), ['nyne', 'rill']);
});

test('restore drops rows already past the offline window instead of resurrecting ghosts', () => {
    const { store, advance } = makeStore(60_000);
    store.upsert({ name: 'Rill', sector: 3, character: null });
    const rows = store.snapshot();

    advance(120_000); // snapshot is now older than the offline window
    const fresh = new MemoryOnlineStateStore({ offlineAfterMs: 60_000, now: () => 121_000 });
    assert.equal(fresh.restore(rows), 0);
    assert.equal(fresh.list().length, 0);
});

test('origin-sector tiles cannot replace a matured arrival while stale beats drain', () => {
    const { store, advance, at } = makeStore();
    store.upsert({ name: 'rill', sector: 12, tile: 17, character: null });
    store.startTravel('rill', 13, at() + 3000, 12, 44);
    advance(3000);
    assert.equal(store.upsert({ name: 'rill', sector: 12, tile: 17, character: null }).tile, 44);
    assert.equal(store.upsert({ name: 'rill', sector: 13, tileSector: 12, tile: 17, character: null }).tile, 44);
    assert.equal(store.upsert({ name: 'rill', sector: 13, tileSector: 13, tile: 45, character: null }).tile, 45);
});

test('an expired boot row still emits a departure while retaining its unverified marker', () => {
    const { store, advance } = makeStore(60_000);
    store.restore([{ name: 'rill', displayName: 'Rill', sector: 7, lastSeenAt: 1_000, connectedAt: 1_000 }]);
    advance(60_001);
    const removed = store.sweepStale();
    assert.equal(removed.length, 1);
    assert.equal(removed[0].sector, 7);
    assert.equal(removed[0].locationUnverified, true);
    assert.equal(store.listSector(7).length, 0);
});

test('restore never overwrites a live heartbeat that already landed', () => {
    const { store } = makeStore();
    store.upsert({ name: 'Rill', sector: 3, character: null });
    const rows = store.snapshot();

    // New process where Rill has ALREADY reconnected, in a different sector.
    const fresh = new MemoryOnlineStateStore({ offlineAfterMs: 60_000, now: () => 1_000 });
    fresh.upsert({ name: 'Rill', sector: 9, character: { level: 5 } });
    assert.equal(fresh.restore(rows), 0, 'a live entry is fresher than any snapshot');
    assert.equal(fresh.get('rill')?.sector, 9);
});

test('restore ignores malformed rows without throwing', () => {
    const fresh = new MemoryOnlineStateStore({ offlineAfterMs: 60_000, now: () => 1_000 });
    const bad = [
        { name: '', displayName: '', sector: 1, lastSeenAt: 1_000, connectedAt: 1_000 },
        { name: '!!!', displayName: '?', sector: 1, lastSeenAt: 1_000, connectedAt: 1_000 },
        { name: 'ok', displayName: 'Ok', sector: Number.NaN, lastSeenAt: 1_000, connectedAt: 1_000 },
    ];
    assert.doesNotThrow(() => fresh.restore(bad));
    // The NaN sector must land somewhere real rather than creating a NaN bucket.
    assert.equal(fresh.listSector(0)[0]?.name, 'ok');
    assert.equal(fresh.get('ok'), null, 'a display snapshot cannot authorize actions');
});
