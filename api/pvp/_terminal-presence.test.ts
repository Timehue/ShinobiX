import assert from 'node:assert/strict';
import { test } from 'node:test';
import { _makeMemoryKv } from '../_storage.js';
import { onlineStore } from '../_realtime/online-store.js';
import { noteBattleStarted } from '../_realtime/battle-projection.js';
import { resolveBattleAuthority, battleAuthorityKeys, battleEvidenceFrom } from '../_realtime/battle-authority.js';
import { releasePvpTerminalPresence } from './_terminal-presence.js';
import type { PvpSession } from './session.js';

test('terminal cleanup invalidates cached battle evidence and preserves a later fight or attack', async () => {
    const store = _makeMemoryKv();
    const name = 'terminal-presence-owner';
    const session = { battleId: 'old-terminal', createdAt: Date.now(), status: 'active', winner: null,
        p1: { name }, p2: { name: 'terminal-presence-opponent' },
        realFighters: { p1: true, p2: false }, lastMoveAt: Date.now(),
    } as PvpSession;
    onlineStore.upsert({ name, sector: 53, character: null });
    noteBattleStarted(name);
    await store.set(`pvp:${session.battleId}`, session);
    const pointer = { version: 1, playerName: name, battleId: session.battleId, role: 'p1',
        createdAt: session.createdAt, phase: 'active' };
    await store.set(`pvp:pending-session:${name}`, JSON.stringify(pointer));
    const evidence = battleEvidenceFrom(await store.mget(...battleAuthorityKeys(name)));
    assert.equal((await resolveBattleAuthority(name, evidence, { kv: store })).inBattle, true);
    const terminal = { ...session, status: 'done', winner: 'draw' } as PvpSession;
    await store.set(`pvp:${session.battleId}`, terminal);
    onlineStore.setPendingAttacker(name, { name: session.p2.name });
    await releasePvpTerminalPresence(store, terminal);
    assert.ok(onlineStore.moveToTile(name, 10));
    assert.equal(onlineStore.get(name)?.pendingAttacker, null);

    onlineStore.setPendingAttacker(name, { name: 'another-attacker' });
    await releasePvpTerminalPresence(store, terminal);
    assert.deepEqual(onlineStore.get(name)?.pendingAttacker, { name: 'another-attacker' });

    noteBattleStarted(name);
    const newerPointer = JSON.stringify({ ...pointer, battleId: 'new-duel', createdAt: session.createdAt + 1 });
    await store.set(`pvp:pending-session:${name}`, newerPointer);
    await releasePvpTerminalPresence(store, terminal);
    assert.equal(onlineStore.moveToTile(name, 11), null);
    assert.equal(await store.get(`pvp:pending-session:${name}`), newerPointer);

    await store.del(`pvp:pending-session:${name}`);
    await store.set(`battle-lock:${name}`, { battleId: 'new-tower', kind: 'battleTowers', screen: 'battleTowers', startedAt: Date.now(), meta: { runId: 'new-tower' } });
    await releasePvpTerminalPresence(store, terminal);
    assert.equal(onlineStore.moveToTile(name, 11), null);
    onlineStore.remove(name);
});


test('terminal replay cannot clear another activity that reuses a duel identifier', async () => {
    const store = _makeMemoryKv();
    const name = 'terminal-other-kind';
    const id = 'same-id';
    const now = Date.now();
    const key = 'battle-state:' + name;
    const projection = { version: 1, kind: 'tower', sessionId: id, startedAt: now, expiresAt: now + 60_000 };
    const session = { battleId: id, createdAt: now - 1000, status: 'done', winner: 'draw',
        p1: { name }, p2: { name: 'other' }, realFighters: { p1: true, p2: false } } as PvpSession;
    onlineStore.upsert({ name, sector: 53, character: null });
    onlineStore.setInBattle(name, true);
    try {
        await store.set(key, projection);
        await releasePvpTerminalPresence(store, session);
        assert.deepEqual(await store.get(key), projection);
        assert.equal(onlineStore.get(name)?.inBattle, true);
    } finally {
        onlineStore.remove(name);
    }
});


test('a start during the final duel read keeps the new battle and pending attack', async (t) => {
    const store = _makeMemoryKv();
    const name = 'terminal-switch-owner';
    const session = { battleId: 'retired-duel', createdAt: Date.now() - 1000, status: 'done', winner: 'draw',
        p1: { name }, p2: { name: 'returning' }, realFighters: { p1: true, p2: false } } as PvpSession;
    onlineStore.upsert({ name, sector: 53, character: null });
    t.after(() => onlineStore.remove(name));
    const { resetRecentBattleStartsForTests } = await import('../_realtime/battle-projection.js');
    t.after(resetRecentBattleStartsForTests);
    const read = store.mget.bind(store);
    t.mock.method(store, 'mget', async (...keys: string[]) => {
        const previous = await read(...keys);
        noteBattleStarted(name);
        onlineStore.setPendingAttacker(name, { name: 'returning' });
        return previous;
    });
    await releasePvpTerminalPresence(store, session);
    assert.equal(onlineStore.get(name)?.inBattle, true);
    assert.deepEqual(onlineStore.get(name)?.pendingAttacker, { name: 'returning' });
});


test('a replaced projection prevents an older result from clearing presence before its conditional write', async (t) => {
    const store = _makeMemoryKv();
    const name = 'terminal-cas-owner';
    const session = { battleId: 'duel-before-cas', createdAt: Date.now() - 1000, status: 'done', winner: 'draw',
        p1: { name }, p2: { name: 'returning' }, realFighters: { p1: true, p2: false } } as PvpSession;
    const key = 'battle-state:' + name;
    const initial = { version: 1, kind: 'pvp', sessionId: session.battleId, startedAt: session.createdAt, expiresAt: Date.now() + 10000 };
    const replacement = { ...initial, sessionId: 'newer-duel', startedAt: Date.now() };
    await store.set(key, initial);
    onlineStore.upsert({ name, sector: 53, character: null });
    t.after(() => onlineStore.remove(name));
    onlineStore.setInBattle(name, true);
    const write = store.compareSet.bind(store);
    t.mock.method(store, 'compareSet', async (...args: Parameters<typeof write>) => {
        await store.set(key, replacement);
        return write(...args);
    });
    await releasePvpTerminalPresence(store, session);
    assert.deepEqual(await store.get(key), replacement);
    assert.equal(onlineStore.get(name)?.inBattle, true);
});
