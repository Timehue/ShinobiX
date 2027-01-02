import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DungeonProbeError, dungeonProbeFailureMessage, mutateDungeonRunServer, probeFreeDungeonServer } from "./dungeon-api";

test("free-dungeon probes replay one stable id and adopt the sealed sector", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    let body: Record<string, unknown> | null = null;
    globalThis.fetch = (async (_url, init) => {
        body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({
            ok: true,
            requestId: "olderprobe123",
            found: false,
            token: "",
            sector: 33,
            character: { name: "Rill", serverFreeDungeonProbesToday: 1 },
            _saveVersion: 19,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    try {
        const result = await probeFreeDungeonServer("Rill", 61, "newprobe123");
        assert.deepEqual(body, {
            playerName: "Rill", action: "probe-free", sector: 61, requestId: "newprobe123",
        });
        assert.equal(result.requestId, "olderprobe123", "cross-device recovery must rebind to the server receipt");
        assert.equal(result.sector, 33, "the newly clicked sector cannot replace the sealed discovery sector");
        assert.equal(result.found, false);
        assert.equal(result.resolved, false);
        assert.equal(result._saveVersion, 19);
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("resolved dungeon receipts retire without resurrecting a spent run", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({
        ok: true,
        requestId: "settledprobe123",
        found: true,
        resolved: true,
        token: "spentdungeontoken123",
        sector: 33,
        character: { name: "Rill", activeDungeonRun: null },
        _saveVersion: 20,
    }), { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;
    try {
        const result = await probeFreeDungeonServer("Rill", 61, "settledprobe123");
        assert.equal(result.resolved, true);
        assert.equal(result.found, true);
    } finally {
        globalThis.fetch = realFetch;
    }

    const worldMap = readFileSync(new URL("../screens/WorldMap.tsx", import.meta.url), "utf8");
    const continueDiscovery = worldMap.slice(
        worldMap.indexOf("async function continueWorldDiscovery"),
        worldMap.indexOf("async function resolveExplore"),
    );
    const resolved = continueDiscovery.indexOf("if (probe.resolved)");
    const launch = continueDiscovery.indexOf("onDungeonFound(probe.token)");
    assert.ok(resolved >= 0 && launch > resolved);
    assert.match(continueDiscovery.slice(resolved, launch), /return "recovered"/,
        "the terminal replay must return before the stale token can open Dungeon");
});

test("definitive probe conflicts retire while transport failures stay retryable", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    try {
        globalThis.fetch = (async () => new Response(JSON.stringify({ error: "active-dungeon-conflict" }), {
            status: 409, headers: { "Content-Type": "application/json" },
        })) as typeof fetch;
        await assert.rejects(
            probeFreeDungeonServer("Rill", 41, "probeconflict123"),
            (error) => error instanceof DungeonProbeError && error.retryable === false && error.status === 409,
        );

        globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
        await assert.rejects(
            probeFreeDungeonServer("Rill", 41, "probeoffline123"),
            (error) => error instanceof DungeonProbeError && error.retryable === true,
        );
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("World recovery advances an authoritative cross-device miss into the pet stage", () => {
    const worldMap = readFileSync(new URL("../screens/WorldMap.tsx", import.meta.url), "utf8");
    const recover = worldMap.slice(
        worldMap.indexOf("async function recoverPendingExternalDiscovery"),
        worldMap.indexOf("async function recoverPendingWorldRewards"),
    );
    assert.match(recover, /const current = \{ \.\.\.operation, discoveryStage: source \};[\s\S]{0,90}continueWorldDiscovery\(current, false, reportFailure\)/);
    const shared = worldMap.slice(worldMap.indexOf("async function continueWorldDiscovery"), worldMap.indexOf("async function resolveExplore"));
    assert.match(shared, /if \(probe\.found && probe\.token\)[\s\S]*?return "recovered";\s*\}\s*if \(probe\.requestId !== operation\.id\)[^;]+;\s*operation = beginWorldDiscoveryOperation\(\s*character\.name,\s*probe\.sector,\s*"pet",\s*undefined,\s*probe\.requestId,/,
        "an older unresolved miss must continue at its sealed sector and id");
    assert.match(shared, /operation\.discoveryStage === "pet"[\s\S]{0,110}startWildPetEncounter\(character\.name, operation\.sector, operation\.id\)/);
});

function jsonReply(body: Record<string, unknown>, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function validProbe(requestId = 'recoveryprobe01'): Record<string, unknown> {
    return { requestId, found: false, token: '', sector: 33, character: { name: 'Rill' }, _saveVersion: 21 };
}

async function withProbeReplies(replies: Array<Response | Error>, run: (bodies: Record<string, unknown>[]) => Promise<void>) {
    const realFetch = globalThis.fetch;
    const bodies: Record<string, unknown>[] = [];
    globalThis.fetch = (async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        const response = replies.shift();
        if (response instanceof Error) throw response;
        return response ?? jsonReply({ error: 'Unexpected extra request.' }, 503);
    }) as typeof fetch;
    try { await run(bodies); } finally { globalThis.fetch = realFetch; }
}

test('overlapping dungeon probes share the entire exact-id retry sequence', { concurrency: false }, async () => {
    await withProbeReplies([jsonReply({ error: 'busy', reason: 'busy' }, 503), jsonReply(validProbe())], async (bodies) => {
        const [first, second] = await Promise.all([
            probeFreeDungeonServer('Rill', 33, 'recoveryprobe01'),
            probeFreeDungeonServer('Rill', 33, 'recoveryprobe01'),
        ]);
        assert.deepEqual(first, second);
        assert.equal(bodies.length, 2, 'two callers share one initial request plus one retry');
        assert.deepEqual(bodies, Array.from({ length: 2 }, () => ({
            playerName: 'Rill', action: 'probe-free', sector: 33, requestId: 'recoveryprobe01',
        })));
    });
});

test('lost dungeon acknowledgement recovers the same sealed result', { concurrency: false }, async () => {
    await withProbeReplies([new Error('lost response'), jsonReply({ ...validProbe(), found: true, token: 'sealedtoken01' })], async (bodies) => {
        const recovered = await probeFreeDungeonServer('Rill', 61, 'recoveryprobe01');
        assert.equal(recovered.token, 'sealedtoken01');
        assert.equal(recovered.sector, 33);
        assert.deepEqual(bodies[0], bodies[1], 'recovery cannot mint another discovery ID');
    });
});

test('presence startup, including older server responses, recovers without retiring a discovery', { concurrency: false }, async () => {
    for (const data of [
        { error: 'Your world presence is not ready — give it a moment and try again.', reason: 'no-presence' },
        { error: 'Your world presence is not ready — give it a moment and try again.' },
    ]) {
        await withProbeReplies([jsonReply(data, 409), jsonReply(validProbe())], async (bodies) => {
            assert.equal((await probeFreeDungeonServer('Rill', 33, 'recoveryprobe01')).found, false);
            assert.equal(bodies.length, 2);
        });
    }
});

test('incomplete dungeon replies are retried instead of becoming authoritative misses', { concurrency: false }, async () => {
    const complete = validProbe();
    for (const incomplete of [
        { ...complete, requestId: undefined },
        { ...complete, sector: undefined },
        { ...complete, sector: 75 }, // one past MAX_WILD_SECTOR (74, Cinderhold)
        { ...complete, found: undefined },
        { ...complete, found: true, token: '' },
        { ...complete, worldExploreRequestId: 'bad' },
    ]) {
        await withProbeReplies([jsonReply(incomplete), jsonReply(complete)], async (bodies) => {
            assert.equal((await probeFreeDungeonServer('Rill', 33, 'recoveryprobe01')).found, false);
            assert.equal(bodies.length, 2, 'an incomplete result must not advance the discovery stage');
        });
    }
});

test('malformed JSON recovers and exhausted retries remain pending with a useful message', { concurrency: false }, async () => {
    await withProbeReplies([new Response('invalid JSON'), jsonReply(validProbe())], async (bodies) => {
        assert.equal((await probeFreeDungeonServer('Rill', 33, 'recoveryprobe01')).found, false);
        assert.equal(bodies.length, 2);
    });
    await withProbeReplies(Array.from({ length: 3 }, () => jsonReply({ error: 'Temporary outage.' }, 503)), async (bodies) => {
        await assert.rejects(probeFreeDungeonServer('Rill', 33, 'recoveryprobe01'), (error) => {
            assert.ok(error instanceof DungeonProbeError && error.retryable);
            assert.match(dungeonProbeFailureMessage(error), /Temporary outage.*saved attempt will be reused/);
            return true;
        });
        assert.equal(bodies.length, 3);
    });
    await withProbeReplies([jsonReply(validProbe())], async (bodies) => {
        await probeFreeDungeonServer('Rill', 33, 'recoveryprobe01');
        assert.equal(bodies.length, 1, 'failed single-flight entries are released for a later recovery');
    });
});

test('session and rate-limit refusals retain a receipt without automatic requests', { concurrency: false }, async () => {
    for (const status of [401, 429]) {
        await withProbeReplies([jsonReply({ error: 'Refused.' }, status)], async (bodies) => {
            await assert.rejects(probeFreeDungeonServer('Rill', 33, 'recoveryprobe01'), (error) => {
                assert.ok(error instanceof DungeonProbeError && error.retryable);
                assert.equal(error.status, status);
                assert.match(dungeonProbeFailureMessage(error), status === 401 ? /Sign in again/ : /Too many exploration requests/);
                return true;
            });
            assert.equal(bodies.length, 1);
        });
    }
});

test('daily cap and definitive sector conflicts stop with accurate explanations', { concurrency: false }, async () => {
    for (const failure of [
        { error: 'Daily hidden-dungeon search limit reached.', reason: 'daily-limit', message: /100\/100.*midnight UTC/ },
        { error: 'You are not in that sector.', reason: 'sector-mismatch', message: /You are not in that sector/ },
    ]) {
        await withProbeReplies([jsonReply({ error: failure.error, reason: failure.reason }, 409)], async (bodies) => {
            await assert.rejects(probeFreeDungeonServer('Rill', 33, 'recoveryprobe01'), (error) => {
                assert.ok(error instanceof DungeonProbeError && !error.retryable);
                assert.equal(error.reason, failure.reason);
                assert.match(dungeonProbeFailureMessage(error), failure.message);
                return true;
            });
            assert.equal(bodies.length, 1);
        });
    }
});

test("a dungeon search waits for the right player's complete and versioned result", { concurrency: false }, async () => {
    const original = globalThis.fetch;
    const changes = [
        { character: { name: "Other" } }, { _saveVersion: 0 }, { _saveVersion: 2.5 },
        { resolved: "true" }, { ok: false }, { found: false, token: "ambiguous" },
    ];
    try {
        const counts = new Map<string, number>();
        let bounded = true;
        globalThis.fetch = async (_, init) => {
            bounded &&= Boolean(init?.signal);
            const { requestId } = JSON.parse(String(init?.body));
            const count = (counts.get(requestId) ?? 0) + 1;
            counts.set(requestId, count);
            return Response.json({ ...validProbe(requestId), ...(count === 1 ? changes[Number(requestId.slice(-1))] : {}) });
        };
        const results = await Promise.all(changes.map((_, i) => probeFreeDungeonServer("Rill", 33, "probe-owner-" + i)));
        assert.equal(bounded, true);
        assert.equal(counts.size, changes.length);
        for (const entry of results) {
            assert.equal(counts.get(entry.requestId), 2);
            assert.equal(entry.character.name, "Rill");
            assert.equal(entry._saveVersion, 21);
        }
    } finally { globalThis.fetch = original; }
});

test("dungeon entry and completion require one confirmed run and the owner's save", { concurrency: false }, async () => {
    const token = 'relicproof01';
    const character = { name: 'Rill', activeDungeonRun: { token, entry: 'key', startedAt: 10 } };
    const cleared = { name: 'Rill', activeDungeonRun: null, redeemedDungeonRuns: [token] };
    const start = { ok: true, token, _saveVersion: 21, character, alreadyApplied: false };
    const finish = { ...start, character: cleared, _saveVersion: 22 };
    const invalid = [
        { action: "start", body: { ...start, character: cleared } },
        { action: "start", body: { ...start, character: { ...character, activeDungeonRun: { token: 'wrongrun' } } } },
        { action: "start", body: { ...start, ok: false } },
        { action: "start", body: { ...start, character: { ...character, name: 'Stone' } } },
        { action: "settle", body: { ...finish, token: 'another' } },
        { action: "settle", body: { ...finish, alreadyApplied: "yes" } },
        { action: "settle", body: { ...finish, _saveVersion: 0 } },
        { action: "settle", body: { ...finish, error: 'not settled' } },
        { action: "settle", body: { ...finish, character } },
        { action: "abandon", body: { ...finish, _saveVersion: undefined } },
        { action: "abandon", body: { ...finish, character } },
    ] as const;
    const original = globalThis.fetch;
    try {
        for (const { action, body } of invalid) {
            globalThis.fetch = async () => Response.json(body);
            await assert.rejects(mutateDungeonRunServer('Rill', action, action === "start" ? "" : token),
                /verified|not settled/, JSON.stringify(body));
        }
        globalThis.fetch = async (_url, init) => {
            assert.ok(init?.signal);
            return Response.json({ ...finish, alreadyApplied: true });
        };
        const result = await mutateDungeonRunServer("Rill", "settle", token);
        assert.equal(result.alreadyApplied, true);
        assert.equal(result._saveVersion, 22);
        assert.equal(result.token, token);
    } finally {
        globalThis.fetch = original;
    }
});

test("retrying an active run cannot replace its party with a different invitation", { concurrency: false }, async () => {
    const real = globalThis.fetch;
    const before = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const rooms = new Map<string, string>();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
        setItem(key: string, value: string) { rooms.set(key, value); },
        removeItem(key: string) { rooms.delete(key); },
    } });
    try {
        let alreadyApplied = false;
        const token = 'partydungeon123';
        globalThis.fetch = async () => Response.json({
            ok: true, token, _saveVersion: 7, alreadyApplied,
            character: { name: "Rill", activeDungeonRun: { token, entry: "key" } },
        });
        await mutateDungeonRunServer('Rill', 'start', '', 'relic-dungeon-water', 'openroom123');
        assert.deepEqual([...rooms.values()], ['openroom123']);
        alreadyApplied = true;
        await mutateDungeonRunServer('Rill', 'start', '', 'relic-dungeon-water', 'unseated123');
        assert.deepEqual([...rooms.values()], ['openroom123']);
    } finally {
        globalThis.fetch = real;
        if (before) Object.defineProperty(globalThis, 'sessionStorage', before);
        else Reflect.deleteProperty(globalThis, 'sessionStorage');
    }
});
