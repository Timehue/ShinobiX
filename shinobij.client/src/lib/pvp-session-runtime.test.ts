import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { PvpSessionState } from "../types/pvp-ui";
import {
    abortableDelay,
    createPvpContinuationFence,
    decidePvpSessionRevision,
    fetchInitialPvpProjection,
    parsePvpSessionProjection,
    pvpMoveIntent,
    pvpRuntimeScopeKey,
    splitPvpMoveResponse,
} from "./pvp-session-runtime";
import { bindPvpSessionCreateIntent, clearPvpSessionCreateIntent } from "./pvp-session-intent";
import { markPvpSectorReturn, pvpBattleIdForPresence, pvpResultReturn } from "./pvp-session";
import { clearSectorReopen, peekSectorReopen, takeSectorReopen } from "./sector-return";

function fighter(name: string, pos: number) {
    return {
        name,
        hp: 100,
        maxHp: 100,
        chakra: 80,
        maxChakra: 80,
        stamina: 60,
        maxStamina: 60,
        shield: 0,
        statuses: [],
        character: { name, jutsu: [] },
        pos,
    };
}

function projection(stateRevision: number, patch: Partial<PvpSessionState> = {}): PvpSessionState {
    return {
        battleId: "battle-1",
        stateRevision,
        p1: fighter("Kaya", 0),
        p2: fighter("Ren", 1),
        round: 1,
        activePlayer: "p1",
        ap: { p1: 100, p2: 100 },
        actionsThisTurn: 0,
        cooldowns: { p1: {}, p2: {} },
        log: ["Battle begins."],
        status: "active",
        winner: null,
        ...patch,
    };
}

it("reuses a PvP token only for the same move on the same server revision", () => {
    let issued = 0;
    const createToken = () => `token-${++issued}`;
    const attack = { battleId: "battle-1", role: "p1", action: "basicAttack" };
    const first = pvpMoveIntent(null, 4, attack, createToken);
    const retry = pvpMoveIntent(first, 4, { ...attack }, createToken);
    assert.equal(retry.token, first.token);
    assert.equal(issued, 1);
    assert.notEqual(pvpMoveIntent(retry, 4, { ...attack, action: "wait" }, createToken).token, first.token);
    assert.notEqual(pvpMoveIntent(retry, 5, attack, createToken).token, first.token);
});

it("returns a finished PvP player to the exact battlefield origin", () => {
    assert.deepEqual(pvpResultReturn({ sectorAttack: true, sector: 44 }, 1), { returnTarget: "worldMap", returnLabel: "Return to Sector 44" });
    const road={firstPactRoad:true,sectorAttack:true};
    assert.deepEqual(pvpResultReturn(road,44),{returnTarget:'firstPact',returnLabel:'Return to the road'});
    assert.deepEqual(pvpResultReturn(road,44,true),{returnTarget:'hospital',returnLabel:'Go to Hospital'});
    assert.deepEqual(pvpResultReturn({ mode: "clanWar1v1" }, 1), { returnTarget: "clan", returnLabel: "Return to Clan War" });
    assert.deepEqual(pvpResultReturn({ mode: "standard" }, 1), { returnTarget: "battleArena", returnLabel: "Return to Arena" });
});

describe("returning from a sector raid", () => {
    it("reopens the sector BOARD, not the world overview", () => {
        clearSectorReopen();
        markPvpSectorReturn("worldMap", { sectorAttack: true, sector: 44 }, 1);
        assert.equal(takeSectorReopen(), 44, "the winner walks back to the spot they attacked from");
    });

    it("marks nothing for an admitted loser routed to the Hospital", () => {
        // Belt to the Hospital's own braces: it clears the marker on mount, so
        // a KO'd player can never be bounced back into the sector they fell in.
        clearSectorReopen();
        markPvpSectorReturn("hospital", { sectorAttack: true, sector: 44 }, 1);
        assert.equal(takeSectorReopen(), null);
    });

    it("marks nothing for a spar or a clan-war duel", () => {
        clearSectorReopen();
        markPvpSectorReturn("battleArena", { mode: "standard" }, 7);
        assert.equal(takeSectorReopen(), null);
        markPvpSectorReturn("worldMap", { mode: "standard" }, 7);
        assert.equal(takeSectorReopen(), null, "only a sector raid reopens a board");
    });

    it("sends a plain duel taken in the field back to that sector spot, and keeps every hub", () => {
        // Owner, 2026-10-09: "after pvp they go back to the same sector spot".
        assert.deepEqual(pvpResultReturn({ mode: "standard", sector: 21, fromField: true }, 21), { returnTarget: "worldMap", returnLabel: "Return to Sector 21" });
        assert.deepEqual(pvpResultReturn({ sector: 21, fromField: true }, 21), { returnTarget: "worldMap", returnLabel: "Return to Sector 21" });
        clearSectorReopen();
        markPvpSectorReturn("worldMap", { mode: "standard", sector: 21, fromField: true }, 21);
        assert.equal(takeSectorReopen(), 21);
        // Taken in town, or in a mode with its own hub: unchanged.
        assert.equal(pvpResultReturn({ mode: "standard", sector: 0, fromField: true }, 0).returnTarget, "battleArena");
        assert.equal(pvpResultReturn({ mode: "ranked", sector: 21, fromField: true }, 21).returnTarget, "arenaDistrict");
        assert.equal(pvpResultReturn({ mode: "clanWar1v1", sector: 21, fromField: true }, 21).returnTarget, "clan");
        assert.equal(pvpResultReturn({ mode: "standard", sector: 21, fromField: true, kageChallengeId: "k1" }, 21).returnTarget, "townHall");
        assert.equal(pvpResultReturn({ mode: "standard", sector: 21, fromField: true }, 21, true).returnTarget, "hospital", "a knocked-out loser still goes to the Hospital");
        // A challenge taken in the Arena still records where the player stands;
        // that alone must not send the result out to the field.
        assert.deepEqual(pvpResultReturn({ mode: "standard", sector: 21 }, 21), { returnTarget: "battleArena", returnLabel: "Return to Arena" });
        clearSectorReopen();
        markPvpSectorReturn("worldMap", { mode: "standard", sector: 21 }, 21);
        assert.equal(takeSectorReopen(), null);
    });

    it("marks nothing for a village or outskirts fight, which is a different view", () => {
        clearSectorReopen();
        markPvpSectorReturn("worldMap", { sectorAttack: true, sector: 0 }, 0);
        assert.equal(takeSectorReopen(), null);
    });

    it("falls back to the player's current sector when the context carries none", () => {
        clearSectorReopen();
        markPvpSectorReturn("worldMap", { sectorAttack: true }, 12);
        assert.equal(takeSectorReopen(), 12);
    });

    it("lets the tile decision peek without stealing the latch from the reopen", () => {
        // WorldMap's sectorPlayerPos initializer runs during render and peeks to
        // decide whether to restore the remembered tile; the mount effect then
        // TAKES the latch to reopen the board. If the peek consumed it, the
        // player would land on the world overview again.
        clearSectorReopen();
        markPvpSectorReturn("worldMap", { sectorAttack: true, sector: 31 }, 1);
        assert.equal(peekSectorReopen(), 31);
        assert.equal(peekSectorReopen(), 31, "peeking is repeatable");
        assert.equal(takeSectorReopen(), 31, "and the reopen still gets its value");
        assert.equal(peekSectorReopen(), null, "consumed exactly once");
    });
});

it("sends an admitted loser to the Hospital instead of promising a sector return", () => {
    // shouldRedirectToHospital() would bounce them there regardless; the point
    // is that the button must not promise a destination the guard overrides.
    assert.deepEqual(pvpResultReturn({ sectorAttack: true, sector: 44 }, 1, true), { returnTarget: "hospital", returnLabel: "Go to Hospital" });
    assert.deepEqual(pvpResultReturn({ mode: "standard" }, 1, true), { returnTarget: "hospital", returnLabel: "Go to Hospital" });
    // A fighter who FLED is not admitted, so they still walk back to their spot.
    assert.deepEqual(pvpResultReturn({ sectorAttack: true, sector: 44 }, 1, false), { returnTarget: "worldMap", returnLabel: "Return to Sector 44" });
});

describe("PvP live-session projection authority", () => {
    it("accepts only a structurally valid, exactly bound, revisioned session", () => {
        const parsed = parsePvpSessionProjection(projection(4), "battle-1");
        assert.equal(parsed.kind, "session");
        if (parsed.kind === "session") assert.equal(parsed.session.stateRevision, 4);

        assert.equal(parsePvpSessionProjection(projection(4), "battle-2").kind, "invalid");
        assert.equal(parsePvpSessionProjection({ ...projection(4), stateRevision: 0 }, "battle-1").kind, "invalid");
        const { stateRevision: _removed, ...legacy } = projection(4);
        const legacyParsed = parsePvpSessionProjection(legacy, "battle-1");
        assert.equal(legacyParsed.kind, "session");
        if (legacyParsed.kind === "session") assert.equal(legacyParsed.session.stateRevision, 0);
        assert.equal(parsePvpSessionProjection({ ...projection(4), p1: { name: "Kaya" } }, "battle-1").kind, "invalid");
        assert.equal(parsePvpSessionProjection({ error: "not a session" }, "battle-1").kind, "invalid");
    });

    it("classifies ranked close records as terminal control data, never renderable combat", () => {
        for (const version of [
            "player-ranked-session-close-tombstone-v1",
            "player-ranked-session-orphan-tombstone-v1",
        ]) {
            const parsed = parsePvpSessionProjection({ version, battleId: "battle-1" }, "battle-1");
            assert.deepEqual(parsed, {
                kind: "terminal",
                message: "This ranked battle ended as a no-contest.",
            });
        }
        const fenced = parsePvpSessionProjection({
            ...projection(9),
            ranked: false,
            rankedKind: "player",
            playerRankedAuthorityVersion: 2,
            rankedMatchId: "player-ranked-fenced",
            rankedSeasonId: 4,
            rankedSeasonEpoch: 6,
            rewardAuthority: "ranked",
            baseRewards: false,
            rankedCloseFence: {
                version: "player-ranked-session-close-fence-v1",
                matchId: "player-ranked-fenced",
                seasonId: 4,
                seasonEpoch: 6,
                transitionId: "ranked-season-4-5",
                fencedAt: 100,
            },
        }, "battle-1");
        assert.equal(fenced.kind, "terminal", "a close fence is already no-contest authority before tombstone cleanup");
    });

    it("rejects late, duplicate, and foreign transport frames", () => {
        const current = projection(8);
        assert.equal(decidePvpSessionRevision(current, projection(9)), "accept");
        assert.equal(decidePvpSessionRevision(current, projection(8)), "duplicate");
        assert.equal(decidePvpSessionRevision(current, projection(7)), "stale");
        assert.equal(decidePvpSessionRevision(current, projection(9, { battleId: "battle-2" })), "foreign");
        assert.equal(decidePvpSessionRevision(null, projection(1)), "accept");
        assert.equal(decidePvpSessionRevision(current, projection(8, { round: 2 })), "conflict");
        // The mover's own move response (server insertion order) and the
        // Realtime/SSE copy of the SAME revision (Postgres jsonb key order) are
        // one row. Treating them as a conflict restarted the live transport
        // after every move.
        const reordered = JSON.parse(JSON.stringify(
            Object.fromEntries(Object.entries(current).reverse()),
        )) as typeof current;
        assert.notEqual(JSON.stringify(reordered), JSON.stringify(current), "precondition: key order differs");
        assert.equal(decidePvpSessionRevision(current, reordered), "duplicate");
        assert.equal(decidePvpSessionRevision(
            projection(0),
            projection(0, { status: "done", winner: "p1" }),
        ), "accept", "a legacy equal-revision terminal must replace its active predecessor");
    });

    it("compares a same-revision soft rejection without response-only envelope metadata", () => {
        const current = projection(8);
        const envelope = splitPvpMoveResponse({
            ...current,
            rejected: { applied: false, reason: "Target is out of range.", serverRound: 1, activePlayer: "p1" },
        });
        const parsed = parsePvpSessionProjection(envelope.projection, current.battleId);
        assert.equal(parsed.kind, "session");
        if (parsed.kind === "session") assert.equal(decidePvpSessionRevision(current, parsed.session), "duplicate");
        assert.equal(envelope.rejected?.reason, "Target is out of range.");
    });

    it("bounded-retries an initial 404 until the authoritative session is observed", async () => {
        const statuses = [404, 404, 200];
        const waits: number[] = [];
        let calls = 0;
        const result = await fetchInitialPvpProjection({
            battleId: "battle-1",
            attempts: 5,
            wait: async (ms) => { waits.push(ms); },
            fetchSession: async () => {
                const status = statuses[calls++] ?? 500;
                return {
                    ok: status === 200,
                    status,
                    async json() { return projection(3); },
                };
            },
        });

        assert.equal(calls, 3);
        assert.deepEqual(waits, [350, 700]);
        assert.equal(result.kind, "session");
        if (result.kind === "session") assert.equal(result.session.stateRevision, 3);
    });

    it("treats 409 as immediate terminal authority but only accepts 404 after the retry bound", async () => {
        let conflictCalls = 0;
        const conflict = await fetchInitialPvpProjection({
            battleId: "battle-1",
            attempts: 5,
            wait: async () => undefined,
            fetchSession: async () => {
                conflictCalls += 1;
                return { ok: false, status: 409, async json() { return {}; } };
            },
        });
        assert.equal(conflictCalls, 1);
        assert.equal(conflict.kind, "terminal");

        let missingCalls = 0;
        const missing = await fetchInitialPvpProjection({
            battleId: "battle-1",
            attempts: 4,
            wait: async () => undefined,
            fetchSession: async () => {
                missingCalls += 1;
                return { ok: false, status: 404, async json() { return {}; } };
            },
        });
        assert.equal(missingCalls, 4);
        assert.equal(missing.kind, "missing");
    });

    it("keeps a temporarily unavailable terminal settlement retryable instead of calling it expired", async () => {
        let calls = 0;
        const settling = await fetchInitialPvpProjection({
            battleId: "battle-1",
            attempts: 3,
            wait: async () => undefined,
            fetchSession: async () => {
                calls += 1;
                return { ok: false, status: 503, async json() { return {}; } };
            },
        });
        assert.equal(calls, 3);
        assert.equal(settling.kind, "unavailable");
        if (settling.kind === "unavailable") {
            assert.match(settling.message, /result is still being recorded/i);
            assert.equal(settling.seedMayRemainVisible, true);
        }
    });
});

describe("PvP create retry authority", () => {
    it("reuses one unguessable battle capability for an ambiguous create response", () => {
        clearPvpSessionCreateIntent();
        const payload = { p1Character: { name: "Kaya" }, p2Character: { name: "Ren" } };
        const first = bindPvpSessionCreateIntent(payload) as Record<string, unknown>;
        const retry = bindPvpSessionCreateIntent({ ...payload }) as Record<string, unknown>;
        assert.match(String(first.battleId), /^pvp-[0-9a-f-]{36}$/);
        assert.equal(retry.battleId, first.battleId);

        const different = bindPvpSessionCreateIntent({
            p1Character: { name: "Kaya" },
            p2Character: { name: "Mio" },
        }) as Record<string, unknown>;
        assert.notEqual(different.battleId, first.battleId);
        clearPvpSessionCreateIntent();
    });
});

describe("PvP async continuation scope", () => {
    it("fences account replacement, Strict Mode reactivation, and unmount", () => {
        const fence = createPvpContinuationFence();
        const firstScope = pvpRuntimeScopeKey(" Kaya ", 4, "battle-1", "p1");
        fence.activate(firstScope);
        const firstRequest = fence.capture();
        assert.equal(firstRequest(), true);

        fence.activate(firstScope);
        assert.equal(firstRequest(), false, "a discarded Strict Mode setup must stay discarded");
        const strictReplay = fence.capture();
        assert.equal(strictReplay(), true);

        fence.activate(pvpRuntimeScopeKey("Kaya", 5, "battle-1", "p1"));
        assert.equal(strictReplay(), false, "same-account reauthentication must replace the old authority epoch");
        const replacement = fence.capture();
        fence.invalidate();
        assert.equal(replacement(), false, "an unmounted screen cannot resume an async callback");
    });

    it("aborts backoff immediately when its lifecycle scope is retired", async () => {
        const controller = new AbortController();
        const started = Date.now();
        const pending = abortableDelay(5_000, controller.signal);
        controller.abort();
        await assert.rejects(pending, (error: unknown) => error instanceof DOMException && error.name === "AbortError");
        assert.ok(Date.now() - started < 500);
    });
});

describe("PvP reliability source wiring", () => {
    it("threads revision, terminal parsing, and account epoch through every authority boundary", () => {
        const screen = readFileSync(new URL("../screens/PvpBattleScreen.tsx", import.meta.url), "utf8");
        const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
        const serverSession = readFileSync(new URL("../../../api/pvp/session.ts", import.meta.url), "utf8");
        const serverMove = readFileSync(new URL("../../../api/pvp/move.ts", import.meta.url), "utf8");
        const mutation = readFileSync(new URL("../../../api/pvp/_session-mutation.ts", import.meta.url), "utf8");
        const terminalEffects = readFileSync(new URL("../../../api/pvp/_committed-terminal-effects.ts", import.meta.url), "utf8");
        const stream = readFileSync(new URL("../../../api/pvp/stream.ts", import.meta.url), "utf8");

        assert.match(serverSession, /stateRevision: INITIAL_PVP_STATE_REVISION/);
        assert.match(serverSession, /pvpSessionHasRankedCloseFence\(sessionRaw\)/,
            "the authoritative GET must expose a close-fenced row as terminal no-contest");
        assert.match(serverSession, /session\.status === 'done'[\s\S]*ensurePvpTerminalRecoveryPublication\(kv, battleId, session\)[\s\S]*status\(503\)/,
            "terminal GET must help-forward mandatory storage-independent recovery before returning success");
        assert.match(serverMove, /withPvpActionReceiptReplay\(session, result,[\s\S]*commitPvpSessionMutation\(kv, key, session, receiptCandidate/);
        assert.match(serverMove, /const persisted = write\.session;[\s\S]*replayCommittedPvpActionReceipt\(kv, persisted\)[\s\S]*helpCommittedTerminal\(persisted\)/,
            "terminal effects must consume only an acknowledged exact-CAS winner");
        assert.match(serverMove, /if \(!isPvpSessionRow\(sessionMaybe, battleId\)\)[\s\S]*let session: PvpSession = sessionMaybe/,
            "tombstones must be rejected before fighter ownership dereferences");
        assert.match(mutation, /JSON\.parse\(JSON\.stringify\(candidate\)\)/,
            "the exact-CAS candidate must match remote JSON readback bytes");
        assert.match(terminalEffects, /buildBattleReceipt\(session, committedTerminalAt\(session\)\)/,
            "terminal receipt replay must use an immutable timestamp");
        assert.match(terminalEffects, /await ensurePvpTerminalRecoveryPublication\(kv, session\.battleId, session[,)]/,
            "terminal move success must wait for the recovery snapshot and player discovery pointers");
        assert.match(terminalEffects, /recordPendingKageSettle\(pointer\.village, session, pointer\.challengeId\)[\s\S]*settleKageDuelFromSession/,
            "an official Kage pointer must be durably settled from the committed terminal row");
        assert.match(terminalEffects, /if \(!settled\.ok\)[\s\S]*throw new Error\(`kage-settlement-unconfirmed/,
            "Kage settlement refusal must keep reward completion retryable");
        assert.ok(!serverMove.includes("async function saveSession("),
            "no move path may retain an unconditional session overwrite helper");

        assert.match(screen, /acceptSession\(JSON\.parse\(\(e as MessageEvent\)\.data\)\)/);
        // One live transport: the battle stream (2026-10-12). Supabase Realtime is
        // no longer subscribed, and the stream starts unconditionally on mount.
        assert.doesNotMatch(screen, /subscribeKvKey|realtimeAvailable|lib\/realtime/);
        assert.match(screen, /void fetchInitial\(\);\s*startStream\(\);/);
        // A planned server cut reopens at once and does not count as a failure.
        assert.match(screen, /es\.addEventListener\("reconnect", \(\) => \{ if \(currentStream\(\)\) reopenStream\(\); \}\);/);
        assert.match(screen, /function reopenStream\(\): void \{[\s\S]*?markStreamReconnecting\(\);[\s\S]*?pvpStreamHandoffDelayMs\(\)\);/);
        assert.match(screen, /pvpStreamRetryDelayMs\(streamFailures, hasLoadedSession\)/);
        // Liveness (2026-10-13 audit): a silent OPEN stream is reopened, the
        // server's ping events count as life, and failures are forgiven only
        // after a stream has stayed up.
        assert.match(screen, /es\.addEventListener\("ping", \(\) => \{ if \(currentStream\(\)\) lastStreamEventAt = Date\.now\(\); \}\);/);
        assert.match(screen, /Date\.now\(\) - lastStreamEventAt > PVP_STREAM_SILENCE_LIMIT_MS\) reopenStream\(\);/);
        assert.match(screen, /window\.clearInterval\(silenceWatch\);/);
        assert.match(screen, /streamFailures = 0;\s*\}, PVP_STREAM_HEALTHY_AFTER_MS\);/);
        assert.doesNotMatch(screen.slice(screen.indexOf("function acceptSession("), screen.indexOf("async function fetchInitial(")),
            /hasLoadedSession = true;\s*streamFailures = 0;/, "an accepted frame alone must not reset the stream backoff");
        // A stream that gave up before any session loaded is restarted by a later successful GET.
        assert.match(screen, /if \(streamGaveUp && active && !es && pollTimer === null && parsed\.session\.status === "active"\)/);
        // The badge waits out the grace window; going offline still shows it at once.
        assert.match(screen, /window\.setTimeout\(\(\) => \{\s*reconnectBadgeTimerRef\.current = null;\s*setConnectionState\("reconnecting"\);\s*\}, PVP_RECONNECT_BADGE_GRACE_MS\)/);
        assert.match(screen, /const offline = \(\) => \{\s*setBrowserOffline\(true\);\s*setConnectionState\("reconnecting"\);/);
        assert.match(screen, /acceptRevision\(current, parsed\.session\)/,
            "every parsed authority frame must pass through the conflict-aware revision fence");
        assert.match(screen, /endSession\("The battle session is unavailable or expired\."\)/);
        assert.match(screen, /function stopLiveTransports\(\): void \{[\s\S]*?transportAbort\.abort\(\)/,
            "terminal and unmount paths must stop stale transport continuations");
        assert.match(stream, /const endStream = \(reason: string\) => \{ ended = true; sendEvent\('end', \{ reason \}\); \};/);
        assert.match(stream, /endStream\('ranked-no-contest'\)/);
        assert.match(stream, /pvpSessionHasRankedCloseFence/,
            "the live stream must not keep rendering a close-fenced active row");
        assert.match(screen, /A seed is first-paint data, not current authority\.[\s\S]*void fetchInitial\(\);/,
            "a seed must never suppress the authoritative mount GET");
        // fetchPendingPvpRecovery gained an abort/timeout options argument, so the
        // call no longer closes immediately after character.name. The ordering
        // this pins — probe first, allow exit only on proof — is unchanged.
        assert.match(screen, /verifyPendingSessionBeforeExit[\s\S]*fetchPendingPvpRecovery\(fetch, character\.name[,)][\s\S]*setSessionExitCheck\("safe"\)/,
            "an unavailable battle may expose destructive exit only after authenticated pending-session proof");
        assert.match(screen, /sessionExitCheck === "safe"[\s\S]*Leave battle/,
            "transient GET failure must keep the same-mount retry/recovery controller alive");
        assert.match(screen, /sessionExitCheck === "safe"[\s\S]*exitBattle\(returnTarget\)[\s\S]*Leave battle/,
            "a proven-safe recovery exit must restore the sealed battle origin, never infer Village or World Map from live sector state");
        // The sector-attack flow moved out of App's JSX into lib/sector-attack.ts,
        // so the whole module IS the slice this used to carve out of App.
        const sectorCreate = readFileSync(new URL("./sector-attack.ts", import.meta.url), "utf8");
        // The reconciliation moved into lib/pvp-session-create.ts: it derives the
        // stable battle id, probes the authenticated pending index when a create
        // is ambiguous, and only reports "created" when the pointer matches. App
        // installs whatever that helper recovered, in the same mount.
        const creator = readFileSync(new URL("./pvp-session-create.ts", import.meta.url), "utf8");
        assert.match(creator, /const stableBattleId = pvpStableBattleIdFromRequestBody\(requestBody\)[\s\S]*fetchPendingPvpRecovery\(fetchFn, playerName[\s\S]*pending\?\.battleId === stableBattleId/,
            "an ambiguous create must reconcile against the authenticated pending pointer");
        assert.match(sectorCreate, /createPvpSessionWithRecovery\([\s\S]*createResult\.kind === "recovered"[\s\S]*installPvpRecovery\(createResult\.pending\)/,
            "the sector create must install the reconciled pointer in the same mount");
        // The post-create three-way branch has one owner: decidePvpCreateRecovery
        // in lib/pvp-pending-session.ts, which the creator calls. When the pending
        // lookup throws — offline — recoveryChecked stays false, so the decision
        // can only be "stable-id": the creator returns ambiguous carrying the
        // stable battle id, and App installs it, which is what keeps bounded GET
        // recovery possible.
        assert.match(creator, /const found = await fetchPendingPvpRecovery\([\s\S]{0,160}throw abortError\(\);\s*pending = found;\s*recoveryChecked = true;\s*\} catch \{/,
            "an unproven pending lookup must commit neither the pointer nor recoveryChecked");
        assert.match(creator, /decidePvpCreateRecovery\(\{[\s\S]{0,200}recoveryChecked,[\s\S]{0,220}decision\.kind === "stable-id"[\s\S]{0,120}return \{ kind: "ambiguous", battleId: decision\.battleId, error: lastError \};/,
            "an offline pending lookup must retain the stable create identity for bounded GET recovery");
        assert.match(sectorCreate, /createResult\.kind === "ambiguous"[\s\S]{0,120}setPvpBattleId\(battleId\)/,
            "the sector create must install that retained identity");
        const notification = sectorCreate.slice(sectorCreate.indexOf("fetch('/api/player/challenge'"));
        assert.ok(!notification.includes("setPvpBattleId('')") && !notification.includes('setScreen("worldMap")'),
            "post-publication defender notification failure must not abandon the live session");

        // The remount key tightened: it now also carries the originating player
        // and role, so a different account or side cannot reuse a mounted battle
        // screen. Strictly narrower than the old battleId:epoch pair.
        assert.match(app, /key=\{`\$\{playerSlug\(pvpOriginatingPlayerName\)\}:\$\{pvpOriginatingSessionEpoch\}:\$\{pvpRole\}:\$\{pvpBattleId\}`\}/);
        assert.match(app, /accountSessionEpoch=\{saveSessionEpochRef\.current\}/);
        assert.match(screen, /postPvpRewardClaim\(fetch,[\s\S]*?\{ signal: claimAbort\.signal \}\)/);
        assert.match(screen, /beginPvpRewardCompletion\(completionStorage, claimRequest\)[\s\S]*claimTimeout/,
            "a bounded reward abort must have durable lost-ack replay intent first");
        assert.match(screen, /completePvpRewardCompletion\(completionStorage, claimRequest\)[\s\S]*postPvpRewardCompletionAck/,
            "server completion is ACKed only after awaited App callbacks finish");
        assert.match(screen, /if \(!isCurrentScope\(\)\) return;/);
    });
});


it("spectators return to their sector without acquiring raid context", () => {
    const context = { spectatingFromSector: 22 };
    assert.deepEqual(pvpResultReturn(context, 1), { returnTarget: "worldMap", returnLabel: "Return to Sector 22" });
    clearSectorReopen();
    markPvpSectorReturn("worldMap", context, 1);
    assert.equal(takeSectorReopen(), 22);
});

it("arena spectators return to the screen where they opened the fight", () => {
    assert.deepEqual(pvpResultReturn({ spectatingFromScreen: "arenaDistrict" }, 40), {
        returnTarget: "arenaDistrict", returnLabel: "Return to Spectator Board",
    });
    assert.deepEqual(pvpResultReturn({ spectatingFromScreen: "battleArena" }, 40), {
        returnTarget: "battleArena", returnLabel: "Return to Arena",
    });
    assert.deepEqual(pvpResultReturn({ spectatingFromScreen: "arenaDistrict" }, 40, true), {
        returnTarget: "arenaDistrict", returnLabel: "Return to Spectator Board",
    });
});

it("spectators do not appear as active fighters in world presence", () => {
    const home = { spectatingFromScreen: "villageHome" } as const;
    assert.equal(pvpBattleIdForPresence("ranked-id", home), null);
    assert.deepEqual(pvpResultReturn(home, 0), { returnTarget: "villageHome", returnLabel: "Return Home" });
    assert.equal(pvpBattleIdForPresence("ranked-id", { spectatingFromScreen: "arenaDistrict" }), null);
    assert.equal(pvpBattleIdForPresence("ranked-id", { spectatingFromSector: 22 }), null);
    assert.equal(pvpBattleIdForPresence("ranked-id", { mode: "ranked" }), "ranked-id");
});

it('ranked and Kage results return to the activities that own them', () => {
    assert.deepEqual(pvpResultReturn({ mode: 'ranked' }, 0), { returnTarget: 'arenaDistrict', returnLabel: 'Return to Ranked Arena' });
    assert.deepEqual(pvpResultReturn({ kageChallengeId: 'challenge', sectorAttack: true }, 0), { returnTarget: 'townHall', returnLabel: 'Return to Town Hall' });
    assert.equal(pvpResultReturn({ kageChallengeId: 'challenge' }, 0, true).returnTarget, 'hospital');
});


it("does not treat a damaged or mismatched refusal as a successful move", () => {
    const board = projection(15);
    const rejected = { applied: false, reason: "Move out of range.", serverRound: board.round, activePlayer: board.activePlayer };
    for (const invalid of [null, {}, { ...rejected, applied: true }, { ...rejected, reason: "  " },
        { ...rejected, serverRound: board.round + 1 }, { ...rejected, activePlayer: "p2" }]) {
        const envelope = splitPvpMoveResponse({ ...board, rejected: invalid });
        assert.equal(parsePvpSessionProjection(envelope.projection, board.battleId).kind, "invalid");
    }
    assert.equal(splitPvpMoveResponse({ ...board, rejected }).rejected?.reason, rejected.reason);
    assert.equal(splitPvpMoveResponse(board).projection, board);
});

it("does not treat an earlier missing session as final after a later network failure", async () => {
    let attempts = 0;
    const answer = await fetchInitialPvpProjection({
        battleId: "battle-1", attempts: 2, wait: async () => {},
        fetchSession: async () => {
            if (++attempts === 1) return { ok: false, status: 404, async json() { return {}; } };
            throw new Error("offline");
        },
    });
    assert.equal(answer.kind, "unavailable");
    if (answer.kind === "unavailable") assert.equal(answer.seedMayRemainVisible, true);
});

it("bounds each battle lookup and rejects late session data after leaving the battle", async () => {
    let deadline = false;
    let current = true;
    const answer = await fetchInitialPvpProjection({
        battleId: "battle-1", attempts: 1, isActive: () => current,
        fetchSession: async (_, init) => {
            deadline = !!init.signal;
            return { ok: true, status: 200, async json() { current = false; return projection(4); } };
        },
    });
    assert.equal(answer.kind, "aborted");
    assert.equal(deadline, true);
});

it("cancels a pending battle lookup even when the handler returns a terminal status", async () => {
    const controller = new AbortController();
    const answer = await fetchInitialPvpProjection({
        battleId: "battle-1", attempts: 1, signal: controller.signal,
        fetchSession: async (_, init) => {
            controller.abort();
            assert.equal(init.signal?.aborted, true);
            return { ok: false, status: 409, async json() { return {}; } };
        },
    });
    assert.equal(answer.kind, "aborted");
});
