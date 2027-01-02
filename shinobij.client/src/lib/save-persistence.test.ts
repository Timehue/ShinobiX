import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { saveAcademySparStep } from "./academy-spar-save";
import { createSaveConflictRevision, saveConflictAccountKey, type SaveConflictDraft } from "./save-conflict";
import { SAVE_FAILURE_BANNER_THRESHOLD, createSaveFlightCoordinator, type SaveFlightCoordinator } from "./save-flight";
import {
    AUTOSAVE_RETRY, createSavePersistence, SAVE_REFRESH_REQUIRED, SAVE_REFRESH_REQUIRED_MESSAGE, SaveConflictError, SaveRateLimitError,
    type SaveBlockedState,
} from "./save-persistence";

type Payload = {
    character: { name: string; level: number; ryo?: number };
    currentBiome?: string;
    _saveVersion?: number;
};

function deferred<T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function jsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

function harness(options?: {
    useDefaultClock?: boolean;
    flight?: SaveFlightCoordinator;
    latestVersion?: number;
    payloadRevision?: number;
    dirty?: boolean;
    failureCount?: number;
}) {
    const latestVersion = { current: options?.latestVersion ?? 5 };
    const latestPayloadRevision = { current: options?.payloadRevision ?? 1 };
    const dirty = { current: options?.dirty ?? false };
    const failureCount = { current: options?.failureCount ?? 0 };
    const state = {
        accountKey: saveConflictAccountKey("Kaya"),
        epoch: 1,
    };
    const events: string[] = [];
    const captured: Array<{ accountName: string; payload: unknown }> = [];
    const applied: Payload[] = [];
    const previews: Array<{ accountName: string; payload: unknown }> = [];
    const blocked: SaveBlockedState[] = [];
    const ryoAdoptions: Array<{ accountName: string; ryo: number }> = [];
    const shardAdoptions: Array<{ accountName: string; fateShards: number }> = [];
    const acknowledgedSnapshots: Payload[] = [];
    let allowApply = true;
    // Pacing sleeps advance a fake clock instantly and are recorded.
    const clock = { now: 1_000_000, sleeps: [] as number[], onSleep: null as null | (() => void) };

    const persistence = createSavePersistence<Payload>({
        flight: options?.flight ?? createSaveFlightCoordinator(),
        latestVersion,
        latestPayloadRevision,
        dirty,
        failureCount,
        isCurrentSession: (accountKey, epoch) => accountKey === state.accountKey && epoch === state.epoch,
        currentSessionEpoch: () => state.epoch,
        captureConflict: (accountName, payload): SaveConflictDraft => {
            events.push("capture");
            captured.push({ accountName, payload });
            const revision = createSaveConflictRevision({ id: `revision-${captured.length}`, accountName, payload });
            return { accountName, accountKey: revision.accountKey, revisions: [revision] };
        },
        currentSnapshot: () => options?.payloadRevision === undefined ? null : {
            name: "Kaya",
            payload: { character: { name: "Kaya", level: 41 }, currentBiome: "coast" },
            revision: latestPayloadRevision.current,
        },
        installSnapshot: () => undefined,
        onConflictSnapshot: (snapshot, submittedRevision) => {
            events.push("apply");
            if (latestPayloadRevision.current <= submittedRevision) applied.push(snapshot);
            else dirty.current = true;
            return allowApply;
        },
        writePreview: (accountName, payload) => previews.push({ accountName, payload }),
        setBlocked: (value) => blocked.push(value),
        onAuthoritativeRyo: (accountName, ryo) => ryoAdoptions.push({ accountName, ryo }),
        onAuthoritativeFateShards: (accountName, fateShards) => shardAdoptions.push({ accountName, fateShards }),
        onAcknowledgedSnapshot: snapshot => acknowledgedSnapshots.push(snapshot.payload),
        pacingClock: options?.useDefaultClock ? undefined : {
            now: () => clock.now,
            sleep: async (ms) => { clock.sleeps.push(ms); clock.now += ms; clock.onSleep?.(); },
        },
    });

    return {
        persistence,
        clock,
        latestVersion,
        latestPayloadRevision,
        dirty,
        failureCount,
        state,
        events,
        captured,
        applied,
        previews,
        blocked,
        ryoAdoptions,
        shardAdoptions,
        acknowledgedSnapshots,
        rejectSnapshots: () => { allowApply = false; },
    };
}

const snapshot = (revision = 1) => ({
    name: "Kaya",
    payload: { character: { name: "Kaya", level: 8 }, currentBiome: "central" } satisfies Payload,
    revision,
});

const requiredSave = (overrides?: Partial<{
    payload: Payload;
    revision: number;
    echoVersion: boolean;
    isStillCurrent: () => boolean;
    onCommitted: () => void;
}>) => ({
    name: "Kaya",
    payload: overrides?.payload ?? ({ character: { name: "Kaya", level: 8 }, currentBiome: "central" } satisfies Payload),
    revision: overrides?.revision ?? 1,
    echoVersion: overrides?.echoVersion ?? true,
    isStillCurrent: overrides?.isStillCurrent ?? (() => true),
    onCommitted: overrides?.onCommitted ?? (() => undefined),
});

describe("server-owned ryo on save acknowledgements", () => {
    for (const status of [409, 429, 426]) for (const required of [false, true]) {
        if (!required && status === 426) continue; // This branch never awaits a body.
        it(`discards delayed ${status} from a previous session during ${required ? "required save" : "autosave"}`, async () => {
            const h = harness();
            let requests = 0;
            globalThis.fetch = async () => {
                if (++requests > 1) return jsonResponse(500, {});
                const response = jsonResponse(status, {});
                response.json = async () => {
                    h.state.epoch++; // Sign back into the same character while reading the error.
                    return { error: "conflict", retryAfterMs: 500 };
                };
                return response;
            };
            if (required) await assert.rejects(h.persistence.persistRequired(() => requiredSave()), /account changed/);
            else await h.persistence.persistAutosave(snapshot());
            assert.equal(requests, 1);
            assert.deepEqual(h.captured, []);
            assert.deepEqual(h.blocked, []);
            assert.equal(h.dirty.current, false);
            assert.equal(h.failureCount.current, 0);
        });
    }

    it('keeps a pending save and its balances until a complete success acknowledgement arrives', async () => {
        for (const required of [false, true]) for (const body of [{ _saveVersion: 6 }, { ok: false, _saveVersion: 6 },
            { ok: true, _saveVersion: 6, ryo: '100' }, { ok: true, _saveVersion: 6, savedBloodlineIds: [1] }]) {
            const h = harness({ latestVersion: 5, dirty: true });
            globalThis.fetch = async () => jsonResponse(200, body);
            if (required) await assert.rejects(h.persistence.persistRequired(() => requiredSave()), /could not be confirmed/);
            else await h.persistence.persistAutosave(snapshot());
            assert.equal(h.latestVersion.current, 5);
            assert.equal(h.dirty.current, true);
            assert.ok(h.persistence.getUnresolvedPost());
            assert.deepEqual(h.ryoAdoptions, []);
            assert.deepEqual(h.acknowledgedSnapshots, []);
        }
    });

    it('refuses an authoritative GET for another account during conflict recovery', async () => {
        const h = harness({ latestVersion: 5 });
        globalThis.fetch = async (_url, init) => init?.method === 'POST'
            ? jsonResponse(409, { error: 'Save conflict', currentVersion: 6 })
            : jsonResponse(200, { character: { name: 'Other', level: 99 }, _saveVersion: 6 });
        await h.persistence.persistAutosave(snapshot());
        assert.equal(h.latestVersion.current, 5);
        assert.deepEqual(h.applied, []);
        assert.ok(h.persistence.getUnresolvedPost());
        assert.equal(h.captured.length, 1);
    });
    it("adopts valid stored shards for autosave and required save without requiring a Ryo field", async () => {
        for (const required of [false, true]) {
            const h = harness({ latestVersion: 5 });
            globalThis.fetch = async () => jsonResponse(200, { ok: true, _saveVersion: 6, fateShards: 25 });
            if (required) await h.persistence.persistRequired(() => requiredSave());
            else await h.persistence.persistAutosave(snapshot());
            assert.deepEqual(h.shardAdoptions, [{ accountName: "Kaya", fateShards: 25 }]);
            assert.equal(h.acknowledgedSnapshots.length, 1);
            assert.deepEqual(h.captured, [], 'a wallet correction needs no conflict banner');
        }
    });

    it("ignores malformed shard acknowledgements and legacy responses without shards", async () => {
        for (const fateShards of [undefined, null, -1, 2.5, "25"]) {
            const h = harness({ latestVersion: 5 });
            globalThis.fetch = async () => jsonResponse(200, { ok: true, _saveVersion: 6, fateShards });
            await h.persistence.persistAutosave(snapshot());
            assert.deepEqual(h.shardAdoptions, []);
        }
    });
    it("adopts the stored ryo an autosave acknowledgement carries", async () => {
        const h = harness({ latestVersion: 5 });
        globalThis.fetch = (async () => jsonResponse(200, { ok: true, _saveVersion: 6, ryo: 4_800 })) as typeof fetch;
        await h.persistence.persistAutosave(snapshot());
        assert.equal(h.latestVersion.current, 6);
        assert.deepEqual(h.ryoAdoptions, [{ accountName: "Kaya", ryo: 4_800 }]);
    });

    it("adopts the stored ryo a required-save acknowledgement carries", async () => {
        const h = harness({ latestVersion: 5 });
        globalThis.fetch = (async () => jsonResponse(200, { ok: true, _saveVersion: 6, ryo: 250 })) as typeof fetch;
        await h.persistence.persistRequired(() => requiredSave());
        assert.deepEqual(h.ryoAdoptions, [{ accountName: "Kaya", ryo: 250 }]);
    });

    it("ignores an acknowledgement that a newer versioned write already superseded", async () => {
        const h = harness({ latestVersion: 5 });
        const gate = deferred<Response>();
        globalThis.fetch = (async () => gate.promise) as typeof fetch;
        const write = h.persistence.persistAutosave(snapshot());
        // A server mutation (a mission claim, say) installs version 9 while the
        // autosave is in flight. Its version-6 wallet is older than that write's.
        h.latestVersion.current = 9;
        gate.resolve(jsonResponse(200, { ok: true, _saveVersion: 6, ryo: 100, fateShards: 20 }));
        await write;
        assert.equal(h.latestVersion.current, 9);
        assert.deepEqual(h.ryoAdoptions, [], "an older wallet must never roll back a newer one");
        assert.deepEqual(h.shardAdoptions, []);
        assert.deepEqual(h.acknowledgedSnapshots, [], "an older acknowledgement cannot replace the pending-edit baseline");
    });

    it("does nothing when the acknowledgement carries no usable ryo", async () => {
        for (const ack of [{ ok: true, _saveVersion: 6 }, { ok: true, _saveVersion: 6, ryo: -1 }, { ok: true, _saveVersion: 6, ryo: "5" }]) {
            const h = harness({ latestVersion: 5 });
            globalThis.fetch = (async () => jsonResponse(200, ack)) as typeof fetch;
            await h.persistence.persistAutosave(snapshot());
            assert.deepEqual(h.ryoAdoptions, [], JSON.stringify(ack));
        }
    });
});

describe("Academy trial save before the first spar", () => {
    const player = { name: "Kaya", level: 1, hp: 80, onboardingStep: "academySpar" as const };

    it("recovers one tap 2ms before the next save window after a reload", async () => {
        const h = harness({ dirty: true });
        const sentAt: number[] = [];
        let live = player;
        globalThis.fetch = async (_url, init) => {
            const body = JSON.parse(String(init?.body));
            assert.deepEqual(body, { character: live, _baseSaveVersion: 5 });
            sentAt.push(h.clock.now);
            if (sentAt.length === 1) {
                live = { ...player, hp: 81 };
                return jsonResponse(429, { error: "Wait for the next window.", code: "RATE_LIMITED", retryAfterMs: 2 });
            }
            return jsonResponse(200, { ok: true, _saveVersion: 6 });
        };
        const result = await saveAcademySparStep(() => live, async character => {
            await h.persistence.persistRequired(() => requiredSave({ payload: { character } }));
        });
        assert.equal(result, "ready");
        assert.deepEqual(h.clock.sleeps, [2]);
        assert.deepEqual(sentAt, [1_000_000, 1_000_002]);
        assert.equal(h.latestVersion.current, 6);
        assert.equal(h.dirty.current, false);
        assert.equal(h.persistence.getUnresolvedPost(), null);
    });

    it("only replays a short, explicitly throttled write once", async () => {
        for (const [error, expected] of [
            [new SaveRateLimitError(1200), 2],
            [new SaveRateLimitError(45_000), 1],
            [new SaveRateLimitError(), 1],
            [new SaveConflictError(), 1],
            [new Error("Missing acknowledgement"), 1],
        ] as const) {
            let writes = 0;
            const result = await saveAcademySparStep(() => player, async () => {
                writes++;
                throw error;
            });
            assert.equal(result, "failed");
            assert.equal(writes, expected);
        }
    });

    it("cancels a retry or a late launch if the player leaves the trial", async () => {
        for (const throttled of [true, false]) {
            for (const next of [null, { ...player, hp: 0 }, { ...player, hospitalized: true },
                { ...player, onboardingStep: "done" as const }]) {
                let writes = 0;
                const result = await saveAcademySparStep(() => writes ? next : player, async () => {
                    writes++;
                    if (throttled) throw new SaveRateLimitError(2);
                });
                assert.equal(result, "cancelled");
                assert.equal(writes, 1);
            }
        }
    });
});

describe("extracted save persistence", () => {
    it("keeps a throttled required save unresolved until a later acknowledged retry of the latest revision", async () => {
        const h = harness({ latestVersion: 5 });
        h.dirty.current = true;
        const bodies: unknown[] = [];
        let commits = 0;
        globalThis.fetch = (async (_input, init) => {
            bodies.push(JSON.parse(String(init?.body)));
            return bodies.length === 1
                ? jsonResponse(429, { error: "Rate limit exceeded.", retryAfterMs: 2501 })
                : jsonResponse(200, { ok: true, _saveVersion: 6 });
        }) as typeof fetch;

        await assert.rejects(h.persistence.persistRequired(() => requiredSave({ onCommitted: () => { commits += 1; } })),
            (error: unknown) => error instanceof SaveRateLimitError && error.retryAfterMs === 2501);
        assert.equal(bodies.length, 1, "throttling must not start an automatic required-save retry loop");
        assert.equal(h.latestVersion.current, 5);
        assert.equal(h.dirty.current, true);
        assert.equal(commits, 0);
        assert.deepEqual(h.persistence.getUnresolvedPost()?.body, bodies[0], "retain the rejected body for unload protection");
        assert.deepEqual(h.captured, [], "a rate limit must not start conflict recovery");
        assert.deepEqual(h.applied, []);

        h.latestPayloadRevision.current = 2;
        await h.persistence.persistRequired(() => requiredSave({
            revision: 2,
            payload: { character: { name: "Kaya", level: 9 }, currentBiome: "coast" },
            onCommitted: () => { commits += 1; },
        }));
        assert.deepEqual(bodies[1], { character: { name: "Kaya", level: 9 }, currentBiome: "coast", _baseSaveVersion: 5 });
        assert.equal(h.latestVersion.current, 6);
        assert.equal(h.dirty.current, false);
        assert.equal(commits, 1);
        assert.equal(h.persistence.getUnresolvedPost(), null);
    });

    it("keeps malformed or missing rate-limit hints retryable without inventing a duration", async () => {
        for (const body of [null, {}, { retryAfterMs: -1 }, { retryAfterMs: "3000" }, { retryAfterMs: 1e30 }]) {
            const h = harness();
            globalThis.fetch = (async () => jsonResponse(429, body)) as typeof fetch;
            await assert.rejects(h.persistence.persistRequired(() => requiredSave()),
                (error: unknown) => error instanceof SaveRateLimitError && error.retryAfterMs === null);
            assert.ok(h.persistence.getUnresolvedPost());
        }
        const h = harness();
        globalThis.fetch = (async () => new Response("Too many requests", { status: 429 })) as typeof fetch;
        await assert.rejects(h.persistence.persistRequired(() => requiredSave()), SaveRateLimitError);
    });

    it("captures a 409 body before coalesced authoritative recovery", async () => {
        const h = harness({ latestVersion: 5, payloadRevision: 7 });
        let postedBody: Record<string, unknown> | null = null;
        globalThis.fetch = (async (_input, init) => {
            if (init?.method === "POST") {
                h.events.push("post");
                postedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
                return jsonResponse(409, { error: "save-version-conflict" });
            }
            h.events.push("get");
            return jsonResponse(200, { character: { name: "Kaya", level: 9 }, currentBiome: "coast", _saveVersion: 6 });
        }) as typeof fetch;

        const result = await h.persistence.persistAutosave(snapshot(7));
        assert.deepEqual(result, { status: "completed", value: undefined });
        assert.deepEqual(h.events, ["post", "capture", "get", "apply"]);
        assert.equal(postedBody?._baseSaveVersion, 5);
        assert.deepEqual(h.captured[0].payload, postedBody, "the protected draft is the exact rejected POST body");
        assert.equal(h.latestVersion.current, 6);
        assert.equal(h.applied[0]._saveVersion, 6);
    });

    it("does not protect a draft for a server-authoritative currency rejection", async () => {
        // A RYO_SERVER_AUTHORITY 409 is not a two-writer conflict: the local
        // balance is simply wrong and the refetch repairs it. Capturing a draft
        // for it produced a recovery banner the player could not resolve, on a
        // loop, because every retry re-raised the same balance.
        const h = harness({ latestVersion: 5, payloadRevision: 7 });
        const ryoOnly = {
            name: "Kaya",
            payload: { character: { name: "Kaya", level: 8, ryo: 999 }, currentBiome: "central" } satisfies Payload,
            revision: 7,
        };
        globalThis.fetch = (async (_input, init) => {
            if (init?.method === "POST") {
                h.events.push("post");
                return jsonResponse(409, { error: "Ryo is server-authoritative.", code: "RYO_SERVER_AUTHORITY", authoritativeRyo: 120, _saveVersion: 6 });
            }
            h.events.push("get");
            return jsonResponse(200, { character: { name: "Kaya", level: 8, ryo: 120 }, currentBiome: "central", _saveVersion: 6 });
        }) as typeof fetch;

        const result = await h.persistence.persistAutosave(ryoOnly);
        assert.deepEqual(result, { status: "completed", value: undefined });
        assert.deepEqual(h.events, ["post", "get", "apply"], "no draft is captured, but authority is still repaired");
        assert.equal(h.captured.length, 0);
        assert.equal(h.latestVersion.current, 6);
        assert.equal(h.applied[0]._saveVersion, 6);
    });

    it("protects co-batched client-owned autosave edits while suppressing only rejected Ryo", async () => {
        const h = harness({ latestVersion: 5, payloadRevision: 7 });
        const mixed = {
            name: "Kaya",
            payload: { character: { name: "Kaya", level: 8, ryo: 999 }, currentBiome: "central" } satisfies Payload,
            revision: 7,
        };
        globalThis.fetch = (async (_input, init) => {
            if (init?.method === "POST") {
                h.events.push("post");
                return jsonResponse(409, { error: "Ryo is server-authoritative.", code: "RYO_SERVER_AUTHORITY", authoritativeRyo: 120, _saveVersion: 5 });
            }
            h.events.push("get");
            return jsonResponse(200, {
                character: { name: "Kaya", level: 8, ryo: 120 },
                currentBiome: "coast",
                _saveVersion: 5,
            });
        }) as typeof fetch;

        await h.persistence.persistAutosave(mixed);

        assert.deepEqual(h.events, ["post", "get", "capture", "apply"]);
        assert.equal(h.captured.length, 1, "the rejected atomic save still contains recoverable travel state");
        assert.deepEqual(h.captured[0].payload, {
            character: { name: "Kaya", level: 8, ryo: 120 },
            currentBiome: "central",
            _baseSaveVersion: 5,
        }, "the protected draft repairs only Ryo and retains the co-batched client-owned edit");
    });

    it("treats malformed Ryo authority responses as ordinary conflicts", async () => {
        for (const authoritativeRyo of [null, "120"]) {
            const h = harness({ latestVersion: 5, payloadRevision: 7 });
            const rejected = {
                name: "Kaya",
                payload: { character: { name: "Kaya", level: 8, ryo: 999 }, currentBiome: "central" } satisfies Payload,
                revision: 7,
            };
            globalThis.fetch = (async (_input, init) => init?.method === "POST"
                ? jsonResponse(409, { error: "Ryo is server-authoritative.", code: "RYO_SERVER_AUTHORITY", authoritativeRyo })
                : jsonResponse(200, {
                    character: { name: "Kaya", level: 8, ryo: 120 },
                    currentBiome: "central",
                    _saveVersion: 6,
                })) as typeof fetch;

            await h.persistence.persistAutosave(rejected);

            assert.equal(h.captured.length, 1);
            assert.equal(
                ((h.captured[0].payload as Payload).character.ryo),
                999,
                "an invalid repair value cannot erase the exact rejected payload",
            );
        }
    });

    it("still protects a draft for an ordinary version 409", async () => {
        const h = harness({ latestVersion: 5, payloadRevision: 7 });
        globalThis.fetch = (async (_input, init) => {
            if (init?.method === "POST") return jsonResponse(409, { error: "Save conflict: another tab or device wrote first.", currentVersion: 6 });
            return jsonResponse(200, { character: { name: "Kaya", level: 9 }, currentBiome: "coast", _saveVersion: 6 });
        }) as typeof fetch;

        await h.persistence.persistAutosave(snapshot(7));
        assert.equal(h.captured.length, 1, "a real conflict must still protect the rejected payload");
    });

    it("does not repaint or clear a newer local revision when an older autosave gets a 409", async () => {
        const h = harness({
            latestVersion: 5,
            payloadRevision: 40,
            dirty: false,
        });
        const postStarted = deferred<void>();
        const postResponse = deferred<Response>();
        globalThis.fetch = (async (_input, init) => {
            if (init?.method === "POST") {
                postStarted.resolve();
                return postResponse.promise;
            }
            return jsonResponse(200, {
                character: { name: "Kaya", level: 8 },
                currentBiome: "central",
                _saveVersion: 6,
            });
        }) as typeof fetch;

        const olderWrite = h.persistence.persistAutosave(snapshot(40));
        await postStarted.promise;

        // The player changes another full-payload field while revision 40 is in
        // flight. App has already optimistically cleared dirty for that request;
        // the edit re-arms it and advances the canonical payload revision.
        h.latestPayloadRevision.current = 41;
        h.dirty.current = true;
        postResponse.resolve(jsonResponse(409, { error: "save-version-conflict" }));

        await olderWrite;
        assert.equal(h.latestVersion.current, 6, "the retry still needs the newly authoritative base version");
        assert.equal(h.applied.length, 0, "revision 40 recovery must not repaint over live revision 41");
        assert.equal(h.dirty.current, true, "the newer local revision must remain scheduled for persistence");
        assert.equal(
            ((h.captured[0]?.payload as { character?: { level?: number } }).character?.level),
            8,
            "the exact rejected revision remains protected separately",
        );
        assert.ok(h.captured.length >= 2, "the newer local branch is captured again at install time");
        assert.ok(h.captured.slice(1).some(({ payload }) => ((payload as { character?: { level?: number } }).character?.level) === 41));
    });

    it("single-flights concurrent conflict GETs and lets waiters join", async () => {
        const h = harness();
        const responseGate = deferred<Response>();
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            if (calls === 1) return responseGate.promise;
            return jsonResponse(200, { character: { name: "Kaya", level: 10 }, _saveVersion: 7 });
        }) as typeof fetch;

        const first = h.persistence.refetchAfterConflict("Kaya");
        const second = h.persistence.refetchAfterConflict("KAYA");
        let waiterSettled = false;
        const waiter = h.persistence.waitForConflict(saveConflictAccountKey("Kaya"))
            .finally(() => { waiterSettled = true; });
        await Promise.resolve();
        assert.equal(calls, 1);
        assert.equal(waiterSettled, false);

        responseGate.resolve(jsonResponse(200, { character: { name: "Kaya", level: 9 }, _saveVersion: 6 }));
        assert.deepEqual(await Promise.all([first, second]), [true, true]);
        await waiter;
        assert.equal(waiterSettled, true);
        assert.equal(h.applied.length, 1, "joined callers must not paint the snapshot twice");

        assert.equal(await h.persistence.refetchAfterConflict("Kaya"), true);
        assert.equal(calls, 2, "the completed flight is removed so a later conflict can refresh again");
    });

    it("rejects stale authoritative conflict snapshots without repainting", async () => {
        const h = harness({ latestVersion: 9 });
        globalThis.fetch = (async () => jsonResponse(200, {
            character: { name: "Kaya", level: 2 },
            _saveVersion: 8,
        })) as typeof fetch;

        assert.equal(await h.persistence.refetchAfterConflict("Kaya"), false);
        assert.equal(h.latestVersion.current, 9);
        assert.equal(h.applied.length, 0);
    });

    it("reads once more when a newer version was adopted while the conflict GET was in flight", async () => {
        // The travel-arrival push (or any mutation response) can land version 9
        // while a recovery GET that started earlier is still returning 8. The
        // server already holds 9, so one re-read recovers instead of counting a
        // failed recovery toward the red save banner.
        const h = harness({ latestVersion: 9 });
        const versions = [8, 9];
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return jsonResponse(200, { character: { name: "Kaya", level: 3 }, _saveVersion: versions.shift() });
        }) as typeof fetch;

        assert.equal(await h.persistence.refetchAfterConflict("Kaya"), true);
        assert.equal(calls, 2);
        assert.equal(h.latestVersion.current, 9);
        assert.equal(h.applied.length, 1);
        assert.equal(h.applied[0]._saveVersion, 9, "only the fresh snapshot is painted, never the stale one");
    });

    it("re-reads a stale conflict snapshot at most once", async () => {
        const h = harness({ latestVersion: 9 });
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return jsonResponse(200, { character: { name: "Kaya", level: 2 }, _saveVersion: 8 });
        }) as typeof fetch;

        assert.equal(await h.persistence.refetchAfterConflict("Kaya"), false);
        assert.equal(calls, 2, "one retry, not a loop against a server that keeps answering stale");
        assert.equal(h.applied.length, 0);
    });

    it("does not adopt or paint a conflict response after the account epoch changes", async () => {
        const h = harness({ latestVersion: 5 });
        const jsonGate = deferred<Payload>();
        globalThis.fetch = (async () => ({
            ok: true,
            status: 200,
            json: () => jsonGate.promise,
        } as Response)) as typeof fetch;

        const recovery = h.persistence.refetchAfterConflict("Kaya");
        await Promise.resolve();
        h.state.accountKey = saveConflictAccountKey("Ren");
        h.state.epoch += 1;
        h.rejectSnapshots();
        jsonGate.resolve({ character: { name: "Kaya", level: 99 }, _saveVersion: 50 });

        assert.equal(await recovery, false);
        assert.equal(h.latestVersion.current, 5, "a former account must not advance the new account's version ref");
        assert.equal(h.applied.length, 0, "a former account must never reach the snapshot painter");
    });

    it("does not adopt an autosave acknowledgement after the account epoch changes during JSON", async () => {
        const h = harness({ latestVersion: 5 });
        const jsonGate = deferred<{ ok: true; persisted: true; _saveVersion: number }>();
        globalThis.fetch = (async () => ({
            ok: true,
            status: 200,
            json: () => jsonGate.promise,
        } as Response)) as typeof fetch;

        const write = h.persistence.persistAutosave(snapshot());
        await Promise.resolve();
        h.state.accountKey = saveConflictAccountKey("Ren");
        h.state.epoch += 1;
        jsonGate.resolve({ ok: true, persisted: true, _saveVersion: 50 });

        assert.deepEqual(await write, { status: "completed", value: undefined });
        assert.equal(h.latestVersion.current, 5);
        assert.equal(h.previews.length, 0);
        assert.equal(h.failureCount.current, 0, "a retired session must not poison the new account's failure streak");
    });

    it("does not adopt a required-save acknowledgement after the account epoch changes during JSON", async () => {
        const h = harness({ latestVersion: 5 });
        const jsonGate = deferred<{ ok: true; persisted: true; _saveVersion: number }>();
        let committed = 0;
        globalThis.fetch = (async () => ({
            ok: true,
            status: 200,
            json: () => jsonGate.promise,
        } as Response)) as typeof fetch;

        const write = h.persistence.persistRequired(() => requiredSave({ onCommitted: () => { committed += 1; } }));
        await Promise.resolve();
        h.state.accountKey = saveConflictAccountKey("Ren");
        h.state.epoch += 1;
        jsonGate.resolve({ ok: true, persisted: true, _saveVersion: 50 });

        await assert.rejects(write, /active save account changed/i);
        assert.equal(h.latestVersion.current, 5);
        assert.equal(committed, 0);
        assert.equal(h.dirty.current, false, "a former account cannot mutate the new account's dirty state");
    });

    it("protects a required-save 409 and does not report durable success", async () => {
        const h = harness({ latestVersion: 5 });
        let postedBody: Record<string, unknown> | null = null;
        globalThis.fetch = (async (_input, init) => {
            if (init?.method === "POST") {
                h.events.push("post");
                postedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
                return jsonResponse(409, { error: "save-version-conflict" });
            }
            h.events.push("get");
            return jsonResponse(200, { character: { name: "Kaya", level: 9 }, _saveVersion: 6 });
        }) as typeof fetch;

        let failure: unknown = null;
        try {
            await h.persistence.persistRequired(() => requiredSave());
        } catch (error) {
            failure = error;
        }
        assert.deepEqual(h.events, ["post", "capture", "get", "apply"]);
        assert.equal(postedBody?._baseSaveVersion, 5);
        assert.deepEqual(h.captured[0].payload, postedBody);
        assert.equal(h.latestVersion.current, 6);
        assert.ok(failure instanceof Error, "a conflicted required save must reject instead of resolving as completed");
    });

    it("protects co-batched client-owned immediate-save edits after a Ryo authority rejection", async () => {
        const h = harness({ latestVersion: 5, payloadRevision: 1 });
        let committed = 0;
        globalThis.fetch = (async (_input, init) => {
            if (init?.method === "POST") {
                h.events.push("post");
                return jsonResponse(409, { error: "Ryo is server-authoritative.", code: "RYO_SERVER_AUTHORITY", authoritativeRyo: 120, _saveVersion: 5 });
            }
            h.events.push("get");
            return jsonResponse(200, {
                character: { name: "Kaya", level: 8, ryo: 120 },
                currentBiome: "coast",
                _saveVersion: 5,
            });
        }) as typeof fetch;

        await assert.rejects(
            h.persistence.persistRequired(() => requiredSave({
                payload: { character: { name: "Kaya", level: 8, ryo: 999 }, currentBiome: "central" },
                onCommitted: () => { committed += 1; },
            })),
            SaveConflictError,
        );

        assert.deepEqual(h.events, ["post", "get", "capture", "apply"]);
        assert.deepEqual(h.captured.map(({ payload }) => payload), [{
            character: { name: "Kaya", level: 8, ryo: 120 },
            currentBiome: "central",
            _baseSaveVersion: 5,
        }]);
        assert.equal(committed, 0, "an atomically rejected immediate save cannot report durable success");
    });

    it("required saves clear dirty only when the committed full payload is still current", async () => {
        const h = harness({ latestVersion: 10, payloadRevision: 4, dirty: true });
        const acknowledgements = [8, 11, 12];
        globalThis.fetch = (async () => jsonResponse(200, {
            ok: true, persisted: true,
            _saveVersion: acknowledgements.shift(),
        })) as typeof fetch;
        let committed = 0;

        await h.persistence.persistRequired(() => requiredSave({
            revision: 4,
            onCommitted: () => { committed += 1; },
        }));
        assert.equal(h.latestVersion.current, 10, "an older acknowledgement cannot move authority backwards");
        assert.equal(h.dirty.current, false);
        assert.equal(committed, 1);

        h.dirty.current = true;
        h.latestPayloadRevision.current = 5;
        await h.persistence.persistRequired(() => requiredSave({
            revision: 4,
            onCommitted: () => { committed += 1; },
        }));
        assert.equal(h.latestVersion.current, 11);
        assert.equal(h.dirty.current, true, "a newer local payload must remain scheduled");
        assert.equal(committed, 1);

        await h.persistence.persistRequired(() => requiredSave({
            revision: 5,
            isStillCurrent: () => false,
            onCommitted: () => { committed += 1; },
        }));
        assert.equal(h.latestVersion.current, 12);
        assert.equal(h.dirty.current, true, "a replaced character object must remain scheduled even at the same revision");
        assert.equal(committed, 1);
    });

    it("prepares a queued required save only when its FIFO turn begins", async () => {
        const flight = createSaveFlightCoordinator();
        const h = harness({ flight, latestVersion: 3 });
        const firstGate = deferred<void>();
        let postedLevel = 0;
        let liveLevel = 4;
        globalThis.fetch = (async (_input, init) => {
            const body = JSON.parse(String(init?.body)) as { character?: { level?: number } };
            postedLevel = Number(body.character?.level ?? 0);
            return jsonResponse(200, { ok: true, persisted: true, _saveVersion: 4 });
        }) as typeof fetch;

        const first = flight.runRequired(async () => firstGate.promise);
        const queued = h.persistence.persistRequired(() => requiredSave({
            payload: { character: { name: "Kaya", level: liveLevel } },
        }));
        liveLevel = 9;
        firstGate.resolve();

        await first;
        await queued;
        assert.equal(postedLevel, 9, "queued durability boundaries must persist the newest execution-time snapshot");
    });

    it("rejects a queued required save if its account retires before the FIFO turn", async () => {
        const flight = createSaveFlightCoordinator();
        const h = harness({ flight });
        const release = deferred<void>();
        let fetchCalls = 0;
        globalThis.fetch = (async () => {
            fetchCalls += 1;
            return jsonResponse(200, { ok: true, persisted: true, _saveVersion: 6 });
        }) as typeof fetch;

        const blocker = flight.runRequired(async () => release.promise);
        const queued = h.persistence.persistRequired(() => requiredSave());
        h.state.accountKey = saveConflictAccountKey("Ren");
        h.state.epoch += 1;
        release.resolve();

        await blocker;
        await assert.rejects(queued, /active save account changed/i);
        assert.equal(fetchCalls, 0, "retired-account work must be rejected after queue wait and before POST");
    });

    it("retires queued required work after signing back into the same character", async () => {
        const flight = createSaveFlightCoordinator();
        const h = harness({ flight });
        const release = deferred<void>();
        const blocker = flight.runRequired(async () => release.promise);
        const queued = h.persistence.persistRequired(() => assert.fail("retired work must not prepare a new snapshot"));
        h.state.epoch++;
        release.resolve();
        await blocker;
        await assert.rejects(queued, /active save account changed/i);
    });

    it("a retired draft restore cannot displace the next login's queued save", async () => {
        const flight = createSaveFlightCoordinator();
        const h = harness({ flight });
        const release = deferred<void>();
        const blocker = flight.runRequired(() => release.promise);
        let started = false;
        const restore = h.persistence.runExclusive(async () => { started = true; });
        const rejected = assert.rejects(restore, /account changed/);
        h.state.epoch++;
        globalThis.fetch = async () => jsonResponse(200, { ok: true, persisted: true, _saveVersion: 6 });
        const save = h.persistence.persistRequired(() => requiredSave());
        release.resolve();
        await Promise.all([blocker, rejected, save]);
        assert.equal(started, false);
        assert.equal(h.latestVersion.current, 6);
    });

    it("a restore finishing after logout cannot retire work queued by the next login", async () => {
        const h = harness();
        const started = deferred<void>();
        const release = deferred<void>();
        const restore = h.persistence.runExclusive(async () => {
            started.resolve();
            await release.promise;
            throw new Error("The active account changed.");
        });
        await started.promise;
        h.state.epoch++;
        globalThis.fetch = async () => jsonResponse(200, { ok: true, persisted: true, _saveVersion: 6 });
        const save = h.persistence.persistRequired(() => requiredSave());
        release.resolve();
        await Promise.all([assert.rejects(restore, /account changed/), save]);
        assert.equal(h.latestVersion.current, 6);
    });

    it("the default pacing clock delays a restore until the previous write's save window closes", async t => {
        t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000_000 });
        const h = harness({ useDefaultClock: true });
        globalThis.fetch = async () => jsonResponse(200, { ok: true, persisted: true, _saveVersion: 6, nextSaveInMs: 500 });
        await h.persistence.persistRequired(() => requiredSave());
        let started = false;
        const restore = h.persistence.runExclusive(async () => { started = true; });
        t.mock.timers.tick(499);
        await Promise.resolve();
        assert.equal(started, false);
        t.mock.timers.tick(1000);
        await restore;
        assert.equal(started, true);
    });

    it("retires a queued required payload after a 409 changes authority generation", async () => {
        const flight = createSaveFlightCoordinator();
        const h = harness({ flight, latestVersion: 5, payloadRevision: 1 });
        const firstPostStarted = deferred<void>();
        const firstPostResponse = deferred<Response>();
        const postedBodies: Array<{ character?: { level?: number }; _baseSaveVersion?: number }> = [];
        let liveLevel = 8;
        let prepareCalls = 0;

        globalThis.fetch = (async (_input, init) => {
            if (init?.method === "POST") {
                postedBodies.push(JSON.parse(String(init.body)) as typeof postedBodies[number]);
                if (postedBodies.length === 1) {
                    firstPostStarted.resolve();
                    return firstPostResponse.promise;
                }
                return jsonResponse(200, { ok: true, persisted: true, _saveVersion: 7 });
            }
            return jsonResponse(200, {
                character: { name: "Kaya", level: 9 },
                currentBiome: "central",
                _saveVersion: 6,
            });
        }) as typeof fetch;

        const conflictedAutosave = h.persistence.persistAutosave(snapshot(1));
        await firstPostStarted.promise;
        const queuedRequired = h.persistence.persistRequired(() => {
            prepareCalls += 1;
            return requiredSave({
                payload: { character: { name: "Kaya", level: liveLevel }, currentBiome: "coast" },
            });
        });
        assert.equal(prepareCalls, 0, "a queued required save must not snapshot before its FIFO turn");

        liveLevel = 12;
        firstPostResponse.resolve(jsonResponse(409, { error: "save-version-conflict" }));
        await conflictedAutosave;
        await assert.rejects(queuedRequired, SaveConflictError);

        assert.equal(prepareCalls, 0, "invalidated work must be rejected before it can snapshot or POST");
        assert.deepEqual(postedBodies.map((body) => ({
            level: body.character?.level,
            base: body._baseSaveVersion,
        })), [
            { level: 8, base: 5 },
        ], "pre-conflict queued work must never be silently rebased over newly authoritative progress");
        assert.equal(h.latestVersion.current, 6);
    });

    it("retires required work queued while conflict authority is being fetched", async () => {
        const flight = createSaveFlightCoordinator();
        const h = harness({ flight, latestVersion: 5 });
        const getStarted = deferred<void>();
        const getResponse = deferred<Response>();
        let postCalls = 0;
        globalThis.fetch = (async (_input, init) => {
            if (init?.method === "POST") {
                postCalls += 1;
                return jsonResponse(409, { error: "save-version-conflict" });
            }
            getStarted.resolve();
            return getResponse.promise;
        }) as typeof fetch;

        const conflicted = h.persistence.persistAutosave(snapshot());
        await getStarted.promise;
        const queuedDuringRecovery = h.persistence.persistRequired(() => requiredSave());
        getResponse.resolve(jsonResponse(200, { character: { name: "Kaya", level: 9 }, _saveVersion: 6 }));

        await conflicted;
        await assert.rejects(queuedDuringRecovery, SaveConflictError);
        assert.equal(postCalls, 1, "work admitted during conflict recovery must be fenced before it can overwrite authority");
    });

    it("retires captured required work when an external authoritative snapshot lands", async () => {
        const flight = createSaveFlightCoordinator();
        const h = harness({ flight });
        const release = deferred<void>();
        let posts = 0;
        globalThis.fetch = (async () => { posts += 1; return jsonResponse(200, { ok: true, persisted: true, _saveVersion: 6 }); }) as typeof fetch;
        const blocker = flight.runRequired(async () => release.promise);
        const queued = h.persistence.persistRequired(() => requiredSave());
        h.persistence.invalidateAuthority();
        release.resolve();
        await blocker;
        await assert.rejects(queued, SaveConflictError);
        assert.equal(posts, 0);
    });

    it("re-arms dirty when a disposable autosave is deferred", async () => {
        const flight = createSaveFlightCoordinator();
        const release = deferred<void>();
        const required = flight.runRequired(async () => { await release.promise; });
        const h = harness({ flight });
        let fetchCalls = 0;
        globalThis.fetch = (async () => {
            fetchCalls += 1;
            return jsonResponse(200, { _saveVersion: 6 });
        }) as typeof fetch;

        assert.deepEqual(await h.persistence.persistAutosave(snapshot()), { status: "deferred" });
        assert.equal(fetchCalls, 0, "a stale deferred body must never be posted later");
        assert.equal(h.dirty.current, true, "the next autosave tick must capture current state");
        release.resolve();
        await required;
    });

    it("adopts acknowledgements monotonically and previews only the current payload revision", async () => {
        const h = harness({ latestVersion: 10, payloadRevision: 4, failureCount: 1 });
        const acknowledgements = [8, 11];
        globalThis.fetch = (async () => jsonResponse(200, {
            ok: true, persisted: true,
            _saveVersion: acknowledgements.shift(),
        })) as typeof fetch;

        await h.persistence.persistAutosave(snapshot(4));
        assert.equal(h.latestVersion.current, 10, "an older acknowledgement cannot move authority backwards");
        assert.equal(h.previews.length, 1);
        assert.equal((h.previews[0].payload as Payload)._saveVersion, 10);
        assert.equal(h.failureCount.current, 0);
        assert.deepEqual(h.blocked, [false]);

        h.latestPayloadRevision.current = 5;
        await h.persistence.persistAutosave(snapshot(4));
        assert.equal(h.latestVersion.current, 11);
        assert.equal(h.previews.length, 1, "a newer local payload must not be replaced in preview by an older in-flight body");
    });

    it("uses the same failure threshold for HTTP and network rejection", async () => {
        const http = harness();
        globalThis.fetch = (async () => jsonResponse(500, { error: "deploying" })) as typeof fetch;
        for (let attempt = 0; attempt < SAVE_FAILURE_BANNER_THRESHOLD; attempt += 1) {
            await http.persistence.persistAutosave(snapshot());
        }
        assert.equal(http.failureCount.current, SAVE_FAILURE_BANNER_THRESHOLD);
        assert.equal(http.dirty.current, true);
        assert.equal(http.blocked.at(-1), true);

        const network = harness();
        globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
        for (let attempt = 0; attempt < SAVE_FAILURE_BANNER_THRESHOLD; attempt += 1) {
            await network.persistence.persistAutosave(snapshot());
        }
        assert.equal(network.failureCount.current, SAVE_FAILURE_BANNER_THRESHOLD);
        assert.equal(network.dirty.current, true);
        assert.equal(network.blocked.at(-1), true);
    });

    it("stops autosaving after a 426 and switches the banner to refresh mode", async () => {
        const h = harness({ latestVersion: 4 });
        let posts = 0;
        globalThis.fetch = (async () => {
            posts += 1;
            return jsonResponse(426, { error: SAVE_REFRESH_REQUIRED_MESSAGE, code: "CLIENT_REFRESH_REQUIRED" });
        }) as typeof fetch;

        await h.persistence.persistAutosave(snapshot());
        assert.equal(posts, 1);
        assert.deepEqual(h.blocked, [SAVE_REFRESH_REQUIRED], "one 426 is enough: retrying can never land");
        assert.equal(h.failureCount.current, 0, "a 426 is not a transient failure streak");
        assert.equal(h.dirty.current, true, "the unsaved state stays dirty so the unload guard still protects it");
        assert.ok(h.persistence.getUnresolvedPost(), "the rejected body stays available to the unload guard");

        // Later ticks do not POST again, even though the state is still dirty.
        for (let tick = 0; tick < SAVE_FAILURE_BANNER_THRESHOLD + 2; tick += 1) {
            const result = await h.persistence.persistAutosave(snapshot(tick + 2));
            assert.equal(result.status, "completed");
        }
        assert.equal(posts, 1);
        assert.equal(h.dirty.current, true);
        assert.deepEqual(h.blocked, [SAVE_REFRESH_REQUIRED]);
    });

    it("throws the refresh message for a required save that gets a 426", async () => {
        for (const body of [{ error: "Your game client is out of date. Please refresh the page to keep saving.", code: "CLIENT_REFRESH_REQUIRED" }, null]) {
            const h = harness({ latestVersion: 4 });
            globalThis.fetch = (async () => body ? jsonResponse(426, body) : new Response("", { status: 426 })) as typeof fetch;
            await assert.rejects(h.persistence.persistRequired(() => requiredSave()), (error: Error) => {
                assert.equal(error.message, SAVE_REFRESH_REQUIRED_MESSAGE, "never the raw 'Server returned 426'");
                return true;
            });
            assert.deepEqual(h.blocked, [SAVE_REFRESH_REQUIRED]);
            let posted = false;
            globalThis.fetch = (async () => { posted = true; return jsonResponse(200, { ok: true, _saveVersion: 5 }); }) as typeof fetch;
            await h.persistence.persistAutosave(snapshot());
            assert.equal(posted, false, "a required-save 426 also stops the autosave loop");
        }
    });

    it("keeps 413 and 5xx on the retrying failure path", async () => {
        for (const status of [413, 500, 503]) {
            const h = harness();
            let posts = 0;
            globalThis.fetch = (async () => { posts += 1; return jsonResponse(status, { error: "nope" }); }) as typeof fetch;
            for (let attempt = 0; attempt < SAVE_FAILURE_BANNER_THRESHOLD + 1; attempt += 1) {
                await h.persistence.persistAutosave(snapshot());
            }
            assert.equal(posts, SAVE_FAILURE_BANNER_THRESHOLD + 1, `${status} keeps retrying`);
            assert.equal(h.blocked.at(-1), true, `${status} shows the keep-the-tab-open banner`);
            assert.equal(h.blocked.includes(SAVE_REFRESH_REQUIRED), false);
        }
    });

    it("treats a 200 persisted:false acknowledgement as a retryable failure", async () => {
        const h = harness({ latestVersion: 4 });
        globalThis.fetch = (async () => jsonResponse(200, {
            persisted: false,
            reason: "reset-lock",
            _saveVersion: 99,
        })) as typeof fetch;

        await h.persistence.persistAutosave(snapshot());
        assert.equal(h.dirty.current, true);
        assert.equal(h.failureCount.current, 1);
        assert.equal(h.latestVersion.current, 4, "a non-persisted response cannot advance the base version");
        assert.equal(h.previews.length, 0);
    });

    it("retains the unresolved journal and retries when a 200 acknowledgement has no valid version", async () => {
        const h = harness({ latestVersion: 4, dirty: false });
        globalThis.fetch = (async () => new Response("", { status: 200 })) as typeof fetch;
        await h.persistence.persistAutosave(snapshot());
        assert.equal(h.dirty.current, true);
        assert.ok(h.persistence.getUnresolvedPost(), "an unverifiable 200 cannot retire the exact pending body");
        await assert.rejects(h.persistence.persistRequired(() => requiredSave()), /could not be confirmed/i);
        assert.ok(h.persistence.getUnresolvedPost());
        assert.equal(h.latestVersion.current, 4);
    });
});

describe("save pacing against the server's one-save-per-3s window", () => {
    function acceptingServer(h: ReturnType<typeof harness>) {
        const sentAt: number[] = [];
        let version = h.latestVersion.current;
        globalThis.fetch = (async () => {
            sentAt.push(h.clock.now);
            version += 1;
            // Mirrors api/save/[name].ts: the rest of the aligned window just used.
            return jsonResponse(200, { ok: true, _saveVersion: version, nextSaveInMs: WINDOW - (h.clock.now % WINDOW) });
        }) as typeof fetch;
        return sentAt;
    }
    const WINDOW = 3_000;
    const windowOf = (at: number) => Math.floor(at / WINDOW);

    it("never lands two back-to-back autosave, required and logout saves in one server window", async () => {
        for (const start of [1_000_000, 1_000_001, 1_002_999, 1_001_500]) {
            const h = harness();
            h.clock.now = start;
            const sentAt = acceptingServer(h);
            await h.persistence.persistAutosave(snapshot());
            await h.persistence.persistRequired(() => requiredSave());
            await h.persistence.persistRequired(() => requiredSave());
            assert.equal(sentAt.length, 3);
            for (let i = 1; i < sentAt.length; i += 1) {
                assert.notEqual(windowOf(sentAt[i]), windowOf(sentAt[i - 1]), `start ${start}: send ${i} shared a window`);
                assert.ok(sentAt[i] - sentAt[i - 1] <= WINDOW + 50, `start ${start}: waited only until the next window`);
            }
        }
    });

    it("does not wait when the server's window has already rolled over", async () => {
        const h = harness();
        acceptingServer(h);
        await h.persistence.persistAutosave(snapshot());
        h.clock.now += WINDOW;
        await h.persistence.persistAutosave(snapshot());
        assert.deepEqual(h.clock.sleeps, []);
    });

    it("drops a waiting autosave whose snapshot was overtaken by a server write during the wait", async () => {
        const h = harness();
        const posted: Array<Record<string, unknown>> = [];
        let version = h.latestVersion.current;
        globalThis.fetch = (async (_input, init) => {
            posted.push(JSON.parse(String(init?.body)));
            version += 1;
            return jsonResponse(200, { ok: true, _saveVersion: version, nextSaveInMs: 2_000 });
        }) as typeof fetch;
        await h.persistence.persistAutosave(snapshot(1));
        // While the next autosave waits for its slot, a server mutation (a war
        // claim, a lesson settling) installs a newer version.
        h.clock.onSleep = () => { h.latestVersion.current += 5; };
        h.dirty.current = false;
        const outcome = await h.persistence.persistAutosave(snapshot(2));
        assert.equal(posted.length, 1, "the pre-wait snapshot is never stamped with the newer version and sent");
        assert.equal(h.dirty.current, true, "the next tick sends current state instead");
        assert.deepEqual(outcome, { status: "completed", value: AUTOSAVE_RETRY }, "an immediate flush is told to retry soon");
    });

    it("drops a pacing slot left over from a wall clock that jumped backwards", async () => {
        const h = harness();
        const sentAt = acceptingServer(h);
        await h.persistence.persistAutosave(snapshot());
        h.clock.now -= 60 * 60_000;
        await h.persistence.persistAutosave(snapshot());
        assert.equal(sentAt.length, 2, "the second save still goes out");
        assert.deepEqual(h.clock.sleeps, [], "without waiting an hour for real time to catch up");
    });

    it("still raises the save-error banner when hinted 429s never stop", async () => {
        const h = harness();
        globalThis.fetch = (async () => jsonResponse(429, { error: "Rate limit exceeded.", retryAfterMs: 1_000 })) as typeof fetch;
        for (let attempt = 0; attempt < 8; attempt += 1) await h.persistence.persistAutosave(snapshot());
        assert.equal(h.blocked.at(-1), true);

        const long = harness();
        globalThis.fetch = (async () => jsonResponse(429, { error: "Rate limit exceeded.", retryAfterMs: 45_000 })) as typeof fetch;
        await long.persistence.persistAutosave(snapshot());
        assert.equal(long.failureCount.current, 1, "a long hint counts at once");
    });

    it("does not pace against a server that sends no window hint", async () => {
        const h = harness();
        let version = 5;
        globalThis.fetch = (async () => jsonResponse(200, { ok: true, _saveVersion: ++version })) as typeof fetch;
        await h.persistence.persistAutosave(snapshot());
        await h.persistence.persistRequired(() => requiredSave());
        await h.persistence.persistAutosave(snapshot());
        assert.deepEqual(h.clock.sleeps, []);
    });

    it("does not pace after a conflict, which the server never charges", async () => {
        const h = harness({ latestVersion: 5, payloadRevision: 1 });
        globalThis.fetch = (async (_input, init) => init?.method === "POST"
            ? jsonResponse(409, { error: "conflict" })
            : jsonResponse(200, { character: { name: "Kaya", level: 9 }, _saveVersion: 7 })) as typeof fetch;
        await h.persistence.persistAutosave(snapshot());
        acceptingServer(h);
        await h.persistence.persistAutosave(snapshot());
        assert.deepEqual(h.clock.sleeps, []);
    });

    it("tells an immediate flush to retry after a short hinted 429 (the save lock) instead of waiting for the interval", async () => {
        const h = harness();
        globalThis.fetch = (async () => jsonResponse(429, { error: "Another change is saving.", retryAfterMs: 1_000 })) as typeof fetch;
        const outcome = await h.persistence.persistAutosave(snapshot());
        assert.deepEqual(outcome, { status: "completed", value: AUTOSAVE_RETRY });
        assert.equal(h.dirty.current, true);
        assert.equal(h.failureCount.current, 0);
    });

    it("keeps a hinted autosave 429 dirty without counting toward the save-error banner, then honours the hint", async () => {
        const h = harness();
        globalThis.fetch = (async () => jsonResponse(429, { error: "Rate limit exceeded.", retryAfterMs: 2_000 })) as typeof fetch;
        for (let attempt = 0; attempt < SAVE_FAILURE_BANNER_THRESHOLD + 1; attempt += 1) {
            await h.persistence.persistAutosave(snapshot());
        }
        assert.equal(h.dirty.current, true);
        assert.equal(h.failureCount.current, 0);
        assert.deepEqual(h.blocked, []);

        const sentAt = acceptingServer(h);
        const throttledAt = h.clock.now;
        await h.persistence.persistAutosave(snapshot());
        assert.equal(sentAt.length, 1);
        assert.ok(sentAt[0] - throttledAt >= 2_000, "waited out the server hint");
        assert.equal(h.failureCount.current, 0);
    });

    it("still counts an unhinted autosave 429 (a per-minute gain cap) toward the banner", async () => {
        const h = harness();
        globalThis.fetch = (async () => jsonResponse(429, { error: "XP gain rate-limited (over 1000000 / 60s)." })) as typeof fetch;
        for (let attempt = 0; attempt < SAVE_FAILURE_BANNER_THRESHOLD; attempt += 1) {
            await h.persistence.persistAutosave(snapshot());
        }
        assert.equal(h.failureCount.current, SAVE_FAILURE_BANNER_THRESHOLD);
        assert.equal(h.blocked.at(-1), true);
    });

    it("never stalls a player's action on a long server hint", async () => {
        const h = harness();
        globalThis.fetch = (async () => jsonResponse(429, { error: "Rate limit exceeded.", retryAfterMs: 45_000 })) as typeof fetch;
        await assert.rejects(h.persistence.persistRequired(() => requiredSave()), SaveRateLimitError);
        const sentAt = acceptingServer(h);
        await h.persistence.persistRequired(() => requiredSave());
        assert.equal(sentAt.length, 1, "a required save sends rather than waiting 45s");
        assert.deepEqual(h.clock.sleeps, []);

        const later = harness();
        globalThis.fetch = (async () => jsonResponse(429, { error: "Rate limit exceeded.", retryAfterMs: 45_000 })) as typeof fetch;
        await later.persistence.persistAutosave(snapshot());
        let posts = 0;
        globalThis.fetch = (async () => { posts += 1; return jsonResponse(200, { _saveVersion: 9 }); }) as typeof fetch;
        await later.persistence.persistAutosave(snapshot());
        assert.equal(posts, 0, "an autosave defers to a later tick instead of holding the flight");
        assert.equal(later.dirty.current, true);
    });
});
