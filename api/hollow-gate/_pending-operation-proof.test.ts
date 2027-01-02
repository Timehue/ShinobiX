import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KvLike } from '../_storage.js';
import type { HollowGateRunToken } from './_run-token.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

test('ended-pointer repair preserves living start-marker-only and foreign runs', async () => {
    const { hollowGateEndedRunCharacter, makeHollowGatePendingOperation } = await import('./_pending-operation.js');
    assert.equal(hollowGateEndedRunCharacter({ hp: 30, hollowGateRun: null, lastHollowGateStart: { token: 'live' } }, 'live'), null);
    assert.equal(hollowGateEndedRunCharacter({ hp: 0, hollowGateRun: { runToken: 'new' } }, 'old'), null);
    assert.equal(hollowGateEndedRunCharacter({ hp: 0, hollowGateRun: null, lastHollowGateStart: { token: 'new' } }, 'old'), null);
    assert.equal(hollowGateEndedRunCharacter({ hp: 0, hollowGateRun: { runToken: 'old' } }, 'old')?.hp, 0);
    assert.equal(hollowGateEndedRunCharacter({ hp: 30, hollowGateRun: null }, 'old')?.hp, 30);
    const terminal = makeHollowGatePendingOperation({ token: 'old', kind: 'event', id: 'ended', before: null, after: null, response: { ended: true } });
    assert.equal(terminal.terminal, true);
    assert.deepEqual(terminal.changes, []);
});

test('a terminal proof supersedes the same result already applied to a live run', async () => {
    const { _makeMemoryKv } = await import('../_storage.js');
    const { makeHollowGatePendingOperation, recoverHollowGatePendingOperation } = await import('./_pending-operation.js');
    const { publishHollowGatePresence } = await import('./_presence.js');
    const store = _makeMemoryKv();
    const name = 'hgterminalproof';
    const token = 'terminal-proof-run';
    const runKey = `hg-run:${name}:${token}`;
    const run: HollowGateRunToken & { appliedSaveOperationIds: string[] } = {
        playerName: name, mintedAt: Date.now(), floorDepth: 5, currentFloor: 1, seed: 'terminal-proof',
        entryCurrencies: {}, entryItems: {}, appliedSaveOperationIds: ['combat:paid-fight'],
        offeredAugmentIds: ['keen-edge'], chosenAugmentId: 'keen-edge', dailyRunOrdinal: 1,
    };
    const proof = makeHollowGatePendingOperation({ token, kind: 'combat', id: 'paid-fight',
        before: run, after: null, response: { ended: true } });
    const saved = { _saveVersion: 3, character: { name, hp: 0, hollowGateRun: null, hollowGatePendingOperation: proof } };
    await store.set(runKey, run);
    await store.set(`save:${name}`, saved);
    await publishHollowGatePresence(store, name, token);
    assert.ok(await store.get(`battle-state:${name}`));
    for (let retry = 0; retry < 2; retry++) {
        const current = await store.get<HollowGateRunToken>(runKey);
        assert.equal(await recoverHollowGatePendingOperation(store, runKey, current, name, token), null);
        assert.equal(await store.get(runKey), null);
        assert.equal(await store.get(`battle-state:${name}`), null);
        assert.deepEqual(await store.get(`save:${name}`), saved);
    }
    const newer = { ...saved, character: { ...saved.character, hp: 100, hollowGateRun: { runToken: 'newer-run' } } };
    await store.set(`save:${name}`, newer);
    await store.set(runKey, run);
    assert.deepEqual(await recoverHollowGatePendingOperation(store, runKey, run, name, token), run,
        'a saved newer token still prevents an old terminal proof from retiring state');
});

test('sequential event and checkpoint proofs replace nested snapshots through the real versioned save CAS', async () => {
    const { kv, saveStoreKind } = await import('../_storage.js');
    assert.equal(saveStoreKind, 'memory-qa');
    const { writeVersionedPlayerSaveWithStore } = await import('../save/_mutate-player-save.js');
    const { makeHollowGatePendingOperation, recoverHollowGatePendingOperation } = await import('./_pending-operation.js');
    const { withKvLock } = await import('../_lock.js');
    const name = 'hgpendingproofreplacement';
    const token = 'proof-replacement-run';
    const saveKey = `save:${name}`;
    const runKey = `hg-run:${name}:${token}`;
    const initialRun: HollowGateRunToken = {
        playerName: name, mintedAt: Date.now(), floorDepth: 5, currentFloor: 1, seed: 'proof-replacement',
        entryCurrencies: { ryo: 1000, hollowShards: 100 }, entryItems: {},
        offeredAugmentIds: ['keen-edge'], chosenAugmentId: 'keen-edge', dailyRunOrdinal: 1,
        rewardLedger: { currencies: { ryo: 200 }, items: {}, sourceIds: ['earlier-earned-ryo'] },
        resolvedEventIds: [], recentConsumableIds: [],
    };
    const character = {
        name, ryo: 1200, hollowShards: 100, hollowGateRun: { runToken: token },
    };
    const initialSave = { _saveVersion: 1, character };
    await kv.set(runKey, initialRun);
    await kv.set(saveKey, initialSave);

    await withKvLock(runKey, async () => {
        const afterEvent: HollowGateRunToken = {
            ...initialRun,
            rewardLedger: { currencies: { ryo: 300 }, items: {}, sourceIds: ['earlier-earned-ryo', 'chest'] },
            resolvedEventIds: ['chest:floor:1:tile:28'],
        };
        const eventProof = makeHollowGatePendingOperation({ token, kind: 'event', id: 'chest:floor:1:tile:28',
            before: initialRun, after: afterEvent,
            response: { action: 'chest', credit: { ryo: 100 }, runState: { keys: 2, torch: 4 } },
        });
        const eventWrite = await writeVersionedPlayerSaveWithStore(kv, saveKey, initialSave,
            { ...character, ryo: 1300, hollowGatePendingOperation: eventProof }, {}, { hollowGateCurrencySource: 'run' });
        const recoveredEvent = await recoverHollowGatePendingOperation(kv, runKey, initialRun, name, token);
        assert.ok(recoveredEvent);
        assert.deepEqual(recoveredEvent.rewardLedger, afterEvent.rewardLedger);

        const afterCheckpoint: HollowGateRunToken = {
            ...recoveredEvent,
            entryCurrencies: { ryo: 1300, hollowShards: 86 },
            rewardLedger: { currencies: {}, items: {}, sourceIds: [] },
            recentConsumableIds: ['checkpoint-request'],
        };
        const checkpointProof = makeHollowGatePendingOperation({ token, kind: 'consumable', id: 'checkpoint-request',
            before: recoveredEvent, after: afterCheckpoint,
            response: { action: 'sanctify', entryCurrencies: afterCheckpoint.entryCurrencies, runState: { torch: 4 } },
        });
        const eventCharacter = eventWrite.record.character as Record<string, unknown>;
        const checkpointWrite = await writeVersionedPlayerSaveWithStore(kv, saveKey, eventWrite.record,
            { ...eventCharacter, hollowShards: 86, hollowGatePendingOperation: checkpointProof }, {},
            { hollowGateCurrencySource: 'checkpoint' });
        const stored = await kv.get<{ _saveVersion: number; character: Record<string, unknown> }>(saveKey);
        assert.equal(stored?._saveVersion, 3);
        assert.deepEqual(stored?.character.hollowGatePendingOperation, JSON.parse(JSON.stringify(checkpointProof)),
            'a different operation cannot inherit old positional before/after fields or old response facts');
        assert.deepEqual(checkpointWrite.record, stored, 'the acknowledged snapshot matches the CAS record');

        const recoveredCheckpoint = await recoverHollowGatePendingOperation(kv, runKey, recoveredEvent, name, token);
        assert.ok(recoveredCheckpoint);
        assert.deepEqual(recoveredCheckpoint.entryCurrencies, { ryo: 1300, hollowShards: 86 });
        assert.deepEqual(recoveredCheckpoint.rewardLedger, { currencies: {}, items: {}, sourceIds: [] });
        assert.deepEqual(await recoverHollowGatePendingOperation(kv, runKey, recoveredCheckpoint, name, token), recoveredCheckpoint);
        assert.deepEqual(await kv.get(saveKey), stored, 'repair and repeated repair never charge or rewrite the player save');
    }, { failClosed: true });
});

test('a run repair whose compare-set reply is lost is recognised from the JSON Postgres hands back', async () => {
    const { _makeMemoryKv } = await import('../_storage.js');
    const { makeHollowGatePendingOperation, recoverHollowGatePendingOperation } = await import('./_pending-operation.js');
    const base = _makeMemoryKv();
    const name = 'hgpendinglostreply';
    const token = 'lost-reply-run';
    const runKey = `hg-run:${name}:${token}`;
    // A run copied with `variantId: source.variantId` from one that has no
    // variant holds the key as undefined. Postgres drops it.
    const run: HollowGateRunToken = {
        playerName: name, mintedAt: 1_800_000_000_000, floorDepth: 5, currentFloor: 1, seed: 'lost-reply',
        variantId: undefined,
        entryCurrencies: { ryo: 1000 }, entryItems: {},
        offeredAugmentIds: ['keen-edge'], chosenAugmentId: 'keen-edge', dailyRunOrdinal: 1,
        rewardLedger: { currencies: {}, items: {}, sourceIds: [] },
        resolvedEventIds: [], recentConsumableIds: [],
    };
    const afterEvent: HollowGateRunToken = { ...run, resolvedEventIds: ['chest:floor:1:tile:28'] };
    const proof = makeHollowGatePendingOperation({ token, kind: 'event', id: 'chest:floor:1:tile:28',
        before: run, after: afterEvent, response: { action: 'chest' } });
    await base.set(runKey, run);
    await base.set(`save:${name}`, { _saveVersion: 2, character: {
        name, hollowGateRun: { runToken: token }, hollowGatePendingOperation: proof,
    } });
    const store: KvLike = {
        ...base,
        async get<T = unknown>(key: string): Promise<T | null> {
            const stored = await base.get<T>(key);
            return stored === null ? null : JSON.parse(JSON.stringify(stored)) as T;
        },
        async compareSet(key, expected, value, options) {
            await base.compareSet(key, expected, value, options);
            throw new Error('Connection terminated unexpectedly');
        },
    };

    const repaired = await recoverHollowGatePendingOperation(store, runKey, run, name, token) as
        (HollowGateRunToken & { appliedSaveOperationIds?: string[] }) | null;
    assert.deepEqual(repaired?.resolvedEventIds, ['chest:floor:1:tile:28']);
    assert.deepEqual(repaired?.appliedSaveOperationIds, ['event:chest:floor:1:tile:28']);
});

test('guardian recovery keeps other floors, live fights, other players and newer steps intact', async () => {
    const { _makeMemoryKv } = await import('../_storage.js');
    const { loadHollowGateRunForAction, recoverHollowGatePendingOperation } = await import('./_pending-operation.js');
    const { hollowGateRunKey } = await import('./_run-token.js');
    const store = _makeMemoryKv();
    const playerName = 'deepkeeper';
    const token = 'stair-guardian';
    const key = hollowGateRunKey(playerName, token);
    const marker = { character: { hollowGateRun: { runToken: token } } };
    await store.set(`save:${playerName}`, marker);
    const nodeId = 'floor:5:ambush:threat-v37';
    const run: HollowGateRunToken = {
        playerName, mintedAt: 1, currentFloor: 5, floorDepth: 5, seed: 'deep',
        offeredAugmentIds: ['keen-edge'], chosenAugmentId: 'keen-edge', dailyRunOrdinal: 1,
        entryCurrencies: {}, resolvedEncounterIds: ['5:boss:floor:5:tile:7'], threat: 100,
        pendingAmbush: { kind: 'boss', nodeId },
    };
    const keep: HollowGateRunToken[] = [
        { ...run, playerName: 'other' },
        { ...run, resolvedEncounterIds: ['1:boss:floor:1:tile:7'] },
        { ...run, resolvedEncounterIds: ['5:battle:floor:5:tile:7'] },
        { ...run, pendingAmbush: { kind: 'card', nodeId } },
        { ...run, pendingAmbush: { kind: 'boss', nodeId: 'floor:5:tile:7' } },
        { ...run, activeEncounter: { floor: 5, kind: 'boss', runId: 'held', nodeId, enemyProfileId: 'warden', createdAt: 1 } },
    ];
    for (const current of keep) {
        await store.set(key, current);
        assert.deepEqual(await loadHollowGateRunForAction(store, key, playerName, token), current);
        assert.deepEqual(await store.get(key), current);
    }
    await store.set(key, run);
    await store.set(`save:${playerName}`, { character: { hollowGateRun: { runToken: 'newer' } } });
    assert.deepEqual(await loadHollowGateRunForAction(store, key, playerName, token), run);
    await store.set(`save:${playerName}`, marker);
    const newer = { ...run, stepVersion: 38 };
    await store.set(key, newer);
    await assert.rejects(recoverHollowGatePendingOperation(store, key, run, playerName, token), /ambush-repair-conflict/);
    assert.deepEqual(await store.get(key), newer);
    assert.deepEqual(await loadHollowGateRunForAction(store, key, playerName, token), { ...newer, pendingAmbush: null, threat: 0 });
    assert.deepEqual(await store.get(`save:${playerName}`), marker);
});
