import assert from "node:assert/strict";
import test from "node:test";
import {
    recoverPendingWorldOutcome,
    takeAmbushResult,
    watchAmbushRecovery,
    resumeGenericAiFight,
    resumeWorldAiFight,
    startAiFight,
} from "./ai-fight-api";
import { createSoloPveSession } from '../../../api/solo-pve/_session';
import { rollOrdinaryPveEncounter } from '../../../shared/ordinary-pve-encounter';

test('start and both resume lanes retain the server-sealed descriptor and only send its id', { concurrency: false }, async () => {
    const encounter = rollOrdinaryPveEncounter({ sourceId: 'receipt_123456', playerLevel: 75, sector: 66, displayName: 'Tsukika the Quiet Blade' });
    const generic = { token: 'token', sessionId: 'session', session: sealedBattle('session'), opponentId: encounter.profileId, opponentName: encounter.displayName,
        battleKind: 'explore', encounter, worldExploreRequestId: 'receipt_123456', sector: 66 };
    const worldContext = { kind: 'wanderer', sourceId: 'w-66-5000-2', sector: 66, stage: 0, displayName: encounter.displayName, encounter };
    const replies = [response(generic), response(generic), response({ ...generic, session: sealedBattle('session', worldContext), worldContext })];
    const previous = globalThis.fetch;
    const requests: Record<string, unknown>[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit) => { requests.push(JSON.parse(String(init.body))); return replies.shift()!; }) as typeof fetch;
    try {
        const started = await startAiFight({ playerName: 'Rill', opponentId: encounter.profileId, opponentLevel: encounter.level,
            battleKind: 'explore', sector: 66, worldExploreRequestId: 'receipt_123456', encounterId: encounter.id });
        assert.ok('encounter' in started);
        assert.deepEqual(started.encounter, encounter);
        assert.deepEqual((await resumeGenericAiFight('Rill'))?.encounter, encounter);
        const world = await resumeWorldAiFight('Rill');
        assert.ok(world && 'worldContext' in world);
        assert.deepEqual(world.worldContext?.encounter, encounter);
        assert.equal(requests[0].encounterId, encounter.id);
        assert.equal('encounter' in requests[0], false, 'the body cannot supply a replacement descriptor');
    } finally { globalThis.fetch = previous; }
});

function sealedBattle(sessionId: string, world?: { kind: string; sourceId: string; sector: number; stage: number; chainId?: string }) {
    const fighter = (name: string, pos: number) => ({ name, pos, hp: 50, maxHp: 50, chakra: 40, maxChakra: 40,
        stamina: 40, maxStamina: 40, shield: 0, statuses: [], character: { name, level: 20 } });
    return createSoloPveSession({
        now: Date.now(), ownerSlug: 'rill', sessionId, player: fighter('Rill', 62), enemy: fighter('Road Bandit', 34),
        encounter: world ? {
            kind: 'world-ai', id: world.kind, sourceId: world.sourceId, bindingId: world.chainId,
            metadata: { sector: world.sector, stage: world.stage },
        } : { kind: 'generic-ai', id: 'training-opponent' },
    });
}

test('only an Arena practice request sends the explicit selected level; resume stays server-owned', { concurrency: false }, async () => {
    const previous = globalThis.fetch;
    const requests: Record<string, unknown>[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)));
        return response({ token: 'token', sessionId: 'session', session: sealedBattle('session'), opponentId: 'builtin-ai-central-champion', opponentName: 'Central Champion', battleKind: 'practice' });
    }) as typeof fetch;
    try {
        for (const battleKind of ['practice', 'explore', 'raidAi', 'dungeon'] as const) {
            await startAiFight({ playerName: 'Rill', opponentId: 'builtin-ai-central-champion', opponentLevel: 100, practiceLevel: 100, battleKind });
        }
        assert.equal(requests[0].practiceLevel, 100);
        for (const request of requests.slice(1)) assert.equal('practiceLevel' in request, false);
        await resumeGenericAiFight('Rill');
        assert.deepEqual(requests.at(-1), { playerName: 'Rill', resumeAiFight: true, recoveryProbeVersion: 2 });
    } finally { globalThis.fetch = previous; }
});

function response(body: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    } as Response;
}

test('an explicitly resumable 503 adopts its sealed World fight without retrying the start', { concurrency: false }, async () => {
    const worldContext = { kind: 'wanderer-ambush', sourceId: 'wanderer-ambush', sector: 60, stage: 3, chainId: 'saved_chain', displayName: 'Road Bandit' };
    const sealed = { token: 'sealed-token', sessionId: 'sealed-session', session: sealedBattle('sealed-session', worldContext), worldContext, resumed: true };
    const replies = [response({ error: 'World encounter start is still finalizing.', resumable: true }, 503), response(sealed)];
    const requests: Record<string, unknown>[] = [];
    const previous = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)));
        return replies.shift()!;
    }) as typeof fetch;
    try {
        const result = await startAiFight({ playerName: 'Rill', opponentId: worldContext.sourceId, opponentLevel: 20, battleKind: 'world', worldEncounter: worldContext as never });
        assert.equal('sessionId' in result && result.sessionId, sealed.sessionId);
        assert.equal(requests.length, 2);
        assert.equal(requests[1].resumeWorldFight, true);
    } finally { globalThis.fetch = previous; }
});

test("AI fight API preserves sealed resume identity and durable handoffs", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    const bodies: Record<string, unknown>[] = [];
    const replies = [
        response({
            ok: true,
            resumed: true,
            pendingWorldChain: {
                request: { kind: "hunt-pack", sourceId: "hunt-wolf", sector: 61, stage: 2, chainId: "chain_12345678", decisionId: "decision_123" },
                displayName: "Frost Wolf Pack — Wave 3",
                createdAt: 10,
            },
        }),
        response({
            ok: true,
            resumed: true,
            pendingWorldOutcome: {
                kind: "wanderer-ambush-reward",
                claimId: "ambush:chain_12345678:61",
                chainId: "chain_12345678",
                sourceId: "wanderer-ambush",
                sector: 61,
                createdAt: 20,
                action: "claim",
                endpoint: "/api/sector/wanderer-ambush",
            },
        }),
        response({
            ok: true,
            token: "token123456",
            sessionId: "aifight-session123",
            session: sealedBattle('aifight-session123'),
            resumed: true,
            opponentId: "builtin-ai-guard",
            opponentName: "Village Guard",
            battleKind: "raidAi",
            sector: 66,
        }),
        response({
            ok: true,
            replayed: true,
            claimId: "ambush:chain_12345678:61",
            reward: { ryo: 75, fateShards: 1, boneCharms: 0 },
            character: { name: "Rill", ryo: 500 },
            _saveVersion: 42,
        }),
        response({
            ok: true,
            token: "token654321",
            sessionId: "aifight-session456",
            session: sealedBattle('aifight-session456'),
            opponentId: "builtin-ai-bandit",
            opponentName: "Bandit",
            battleKind: "explore",
            sector: 61,
        }),
    ];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return replies.shift()!;
    }) as typeof fetch;

    try {
        const chain = await resumeWorldAiFight("Rill");
        assert.ok(chain && "pendingWorldChain" in chain);
        assert.deepEqual(chain.pendingWorldChain.request, {
            kind: "hunt-pack", sourceId: "hunt-wolf", sector: 61, stage: 2,
            chainId: "chain_12345678", decisionId: "decision_123",
        });

        const pending = await resumeWorldAiFight("Rill");
        assert.ok(pending && "pendingWorldOutcome" in pending);

        const generic = await resumeGenericAiFight("Rill");
        assert.equal(generic?.battleKind, "raidAi");
        assert.equal(generic?.opponentId, "builtin-ai-guard");
        assert.equal(generic?.sector, 66);

        const claimed = await recoverPendingWorldOutcome("Rill", pending.pendingWorldOutcome);
        assert.equal(claimed.character.name, "Rill");
        assert.equal(claimed._saveVersion, 42);

        await startAiFight({
            playerName: "Rill",
            opponentId: "builtin-ai-bandit",
            opponentLevel: 20,
            battleKind: "explore",
            sector: 61,
            worldExploreRequestId: "explore_receipt_123",
            raidToken: "raid_proof_123",
        });
        assert.equal(bodies[4].sector, 61);
        assert.equal(bodies[4].worldExploreRequestId, "explore_receipt_123");
        assert.equal(bodies[4].raidToken, "raid_proof_123");
        assert.deepEqual(bodies.slice(0, 3), [
            { playerName: "Rill", resumeWorldFight: true, recoveryProbeVersion: 2 },
            { playerName: "Rill", resumeWorldFight: true, recoveryProbeVersion: 2 },
            { playerName: "Rill", resumeAiFight: true, recoveryProbeVersion: 2 },
        ]);
        assert.deepEqual(bodies[3], { action: "claim", playerName: "Rill", claimId: pending.pendingWorldOutcome.claimId });
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("resume probes treat current 204 and legacy 404 missing-pointer responses as normal", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    try {
        globalThis.fetch = (async () => response(undefined, 204)) as typeof fetch;
        assert.equal(await resumeWorldAiFight("Rill"), null);
        assert.equal(await resumeGenericAiFight("Rill"), null);
        globalThis.fetch = (async () => response({ error: "none" }, 404)) as typeof fetch;
        assert.equal(await resumeWorldAiFight("Rill"), null);
        assert.equal(await resumeGenericAiFight("Rill"), null);
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("World resume hands an active generic pointer to generic recovery", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => response({ error: "generic-active", mode: "generic" }, 409)) as typeof fetch;
    try {
        assert.equal(await resumeWorldAiFight("Rill"), null);
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("a lost generic start ACK resumes the sealed pointer immediately", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    const bodies: Record<string, unknown>[] = [];
    const replies = [
        response({ error: "An AI encounter is already active.", resumable: true, sessionId: "session-existing" }, 409),
        response({
            ok: true,
            resumed: true,
            token: "token-existing",
            sessionId: "session-existing",
            session: sealedBattle('session-existing'),
            opponentId: "server-derived-bandit",
            opponentName: "Sealed Bandit",
            battleKind: "explore",
            sector: 61,
            worldExploreRequestId: "explore_receipt_existing",
        }),
    ];
    globalThis.fetch = (async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return replies.shift()!;
    }) as typeof fetch;
    try {
        const started = await startAiFight({
            playerName: "Rill",
            opponentId: "client-suggestion",
            opponentLevel: 20,
            battleKind: "explore",
            sector: 61,
            worldExploreRequestId: "explore_receipt_existing",
        });
        assert.equal(started.resumed, true);
        assert.equal(started.opponentId, "server-derived-bandit");
        assert.deepEqual(bodies[1], { playerName: "Rill", resumeAiFight: true, recoveryProbeVersion: 2 });
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("a lost World start ACK recovers the sealed active fight without reload", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    const bodies: Record<string, unknown>[] = [];
    let attempt = 0;
    globalThis.fetch = (async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        attempt += 1;
        if (attempt === 1) throw new Error("lost start ACK");
        return response({
            ok: true,
            resumed: true,
            token: "world-token-existing",
            sessionId: "world-session-existing",
            session: sealedBattle('world-session-existing', { kind: 'wanderer', sourceId: 'wanderer-44', sector: 44, stage: 0 }),
            worldContext: {
                kind: "wanderer",
                sourceId: "wanderer-44",
                sector: 44,
                stage: 0,
                displayName: "Scarred Wanderer",
            },
        });
    }) as typeof fetch;
    try {
        const started = await startAiFight({
            playerName: "Rill",
            opponentId: "client-placeholder",
            opponentLevel: 20,
            battleKind: "world",
            worldEncounter: { kind: "wanderer", sourceId: "wanderer-44", sector: 44 },
        });
        assert.ok("worldContext" in started);
        if ("worldContext" in started) assert.equal(started.worldContext?.sourceId, "wanderer-44");
        assert.deepEqual(bodies[1], { playerName: "Rill", resumeWorldFight: true, recoveryProbeVersion: 2 });
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("a lost chain-start ACK returns the durable next-wave handoff", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    let attempt = 0;
    globalThis.fetch = (async () => {
        attempt += 1;
        if (attempt === 1) throw new Error("lost chain ACK");
        return response({
            ok: true,
            resumed: true,
            pendingWorldChain: {
                request: { kind: "wanderer-ambush", sourceId: "wanderer-ambush", sector: 44, stage: 2, chainId: "chain_12345678" },
                displayName: "Ambushers — Wave 3",
                createdAt: 30,
            },
        });
    }) as typeof fetch;
    try {
        const recovered = await startAiFight({
            playerName: "Rill",
            opponentId: "ambusher",
            opponentLevel: 20,
            battleKind: "world",
            worldEncounter: { kind: "wanderer-ambush", sourceId: "wanderer-ambush", sector: 44, stage: 2, chainId: "chain_12345678" },
        });
        assert.ok("pendingWorldChain" in recovered);
        if ("pendingWorldChain" in recovered) assert.equal(recovered.pendingWorldChain.request.stage, 2);
    } finally {
        globalThis.fetch = realFetch;
    }
});

const ambush = {
    kind: "wanderer-ambush-reward", action: "claim", endpoint: "/api/sector/wanderer-ambush",
    sourceId: "wanderer-ambush", claimId: "ambush:final_wave_156:21", chainId: "final_wave_156", sector: 21, createdAt: 10,
} as const;
const reward = { ryo: 145, fateShards: 1, boneCharms: 0 };
const receipt = { ok: true, claimId: ambush.claimId, character: { name: "Rill" }, _saveVersion: 34, reward };

test("an ambush needs its own receipt, player, version and complete loot", async t => {
    const wrong = [
        { character: { name: "Birch" } }, { claimId: "ambush:other_wave_130:21" }, { claimId: undefined },
        { _saveVersion: 0 }, { _saveVersion: 4.2 }, { reward: null }, { reward: { ryo: 55 } },
        { reward: { ...reward, boneCharms: -1 } }, { reward: { ...reward, ryo: "75" } }, { replayed: "false" },
    ];
    const fetch = t.mock.method(globalThis, 'fetch', async () => response({ ...receipt, ...wrong.shift() }));
    for (const invalid of [{ ...ambush, sector: 22 }, { ...ambush, chainId: "" }, { ...ambush, claimId: "ambush:other_wave_130:21" }]) {
        await assert.rejects(recoverPendingWorldOutcome("Rill", invalid));
    }
    assert.equal(fetch.mock.callCount(), 0);
    for (const sample of [...wrong]) {
        await assert.rejects(recoverPendingWorldOutcome("Rill", ambush), JSON.stringify(sample));
    }
    const result = await recoverPendingWorldOutcome("Rill", ambush);
    assert.deepEqual(result.reward, reward);
    assert.equal(result._saveVersion, 34);
});

test("concurrent recovery shares the request and releases it after a daily limit", async t => {
    const responses = [response({ ok: false, reason: "daily-cap", retryAfterMs: 26_000 }), response(receipt)];
    let signal: AbortSignal | null | undefined;
    const fetch = t.mock.method(globalThis, "fetch", async (_url: unknown, options: RequestInit) => {
        signal = options.signal;
        return responses.shift()!;
    });
    const recover = () => recoverPendingWorldOutcome("Rill", ambush);
    await Promise.all([recover(), recover()].map(call => assert.rejects(call, { retryAfterMs: 26_000 })));
    assert.ok(signal instanceof AbortSignal);
    assert.equal(fetch.mock.callCount(), 1);
    const [map, host] = await Promise.all([recover(), recover()]);
    assert.equal(map.claimId, ambush.claimId);
    assert.deepEqual(map.reward, reward);
    assert.equal(fetch.mock.callCount(), 2);
    const queued = watchAmbushRecovery(" rILL ");
    const other = watchAmbushRecovery("Birch");
    assert.equal(queued(ambush), false);
    assert.equal(takeAmbushResult(map), true);
    assert.equal(queued(ambush), true, "an immediate reply finished before the queued recovery started");
    assert.equal(queued({ ...ambush, chainId: "other_wave_130" }), false);
    assert.equal(queued({ ...ambush, sector: ambush.sector + 1 }), false);
    assert.equal(other(ambush), false);
    assert.equal(watchAmbushRecovery("Rill")(ambush), false, "a new probe can resume normally");
    assert.equal(takeAmbushResult(host), false);
    assert.equal(takeAmbushResult({ ...host }), true, "a later response can refresh the save again");
});


test('a start and either recovery probe reject a foreign, inconsistent or unreadable battle', async t => {
    const identity = { kind: 'wanderer' as const, sourceId: 'w-11-7', stage: 0, sector: 11, displayName: 'Road Bandit' };
    const valid = { ok: true, token: 'battle-token', sessionId: 'original', session: sealedBattle('original'),
        opponentId: 'training-opponent', opponentName: 'Road Bandit', battleKind: 'practice' };
    let payload: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
    for (const bad of [
        { session: { ...valid.session, ownerSlug: 'other' } },
        { session: { ...valid.session, player: null } },
        { sessionId: 'another' }, { token: ' ' }, { ok: false }, { error: 'Wrong fight.' },
    ]) {
        payload = { ...valid, ...bad };
        await assert.rejects(startAiFight({ playerName: 'Rill', battleKind: 'practice', opponentId: valid.opponentId, opponentLevel: 20 }));
        await assert.rejects(resumeGenericAiFight('Rill'));
    }
    const session = sealedBattle('original', identity);
    for (const bad of [{ sourceId: 'different' }, { sector: 12 }, { kind: 'hunt-pack' }, { stage: 3 }]) {
        payload = { ...valid, session, worldContext: { ...identity, ...bad } };
        await assert.rejects(resumeWorldAiFight('Rill'));
    }
    payload = { ...valid, session, worldContext: identity };
    assert.ok(await resumeWorldAiFight('Rill'));
});

test('a stalled start checks for a sealed fight once and bounds both recovery probes', async t => {
    const requests: Array<{ resumeAiFight?: boolean; resumeWorldFight?: boolean }> = [];
    const signals: unknown[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        signals.push(init.signal);
        requests.push(JSON.parse(String(init.body)));
        if (requests.length === 1) throw new DOMException('Start stalled', 'TimeoutError');
        if (requests.length === 2) return new Response(null, { status: 204 });
        return Response.json({ ok: true, token: 'active-token', sessionId: 'active', session: sealedBattle('active'),
            opponentId: 'training-opponent', opponentName: 'Road Bandit', battleKind: 'practice', resumed: true });
    });
    const result = await startAiFight({ playerName: 'Rill', battleKind: 'world', opponentId: 'bandit', opponentLevel: 20,
        worldEncounter: { kind: 'wanderer', sector: 11, sourceId: 'w-11-7', stage: 0 } });
    assert.equal('sessionId' in result && result.sessionId, 'active');
    assert.deepEqual(requests.map(r => r.resumeWorldFight ? 'world' : r.resumeAiFight ? 'generic' : 'start'), ['start', 'world', 'generic']);
    assert.ok(signals.every(signal => signal instanceof AbortSignal));
});

test('a partial chain or a mismatched reward cannot open another wave or a claim', async t => {
    const replies = [
        { pendingWorldChain: { request: {} } },
        { pendingWorldChain: { request: { kind: 'hunt-pack', sector: 4, sourceId: 'hunt-wolf', stage: 0 },
            displayName: 'Wolves', createdAt: 23 } },
        { pendingWorldOutcome: { kind: 'wanderer-ambush-reward', sourceId: 'wanderer-ambush', claimId: 'ambush:first:4',
            chainId: 'second', sector: 4, createdAt: 20, action: 'claim', endpoint: '/api/sector/wanderer-ambush' } },
    ];
    t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, resumed: true, ...replies.shift() }));
    while (replies.length) await assert.rejects(resumeWorldAiFight('Rill'));
});

test('an unconfirmed battle start keeps the timeout when no encounter can be resumed', async t => {
    const timeout = new DOMException('Start stalled', 'TimeoutError');
    const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        if (JSON.parse(String(init.body)).resumeAiFight) return new Response(null, { status: 204 });
        throw timeout;
    });
    await assert.rejects(startAiFight({
        playerName: 'Rill', battleKind: 'practice', opponentId: 'training-opponent', opponentLevel: 20,
    }), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /Retry to check your encounter/);
        assert.equal(error.cause, timeout);
        return true;
    });
    assert.equal(fetch.mock.callCount(), 2);
});
