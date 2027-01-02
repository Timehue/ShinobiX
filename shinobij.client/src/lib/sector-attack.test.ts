import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Character, PlayerRecord } from "../types/character";
import type { DuelChallenge } from "../types/duel-challenge";
import { pvpStableBattleIdFromRequestBody } from "./pvp-session-create";
import { attackSectorPlayer, routeOpenSectorBattleNotice, type SectorAttackOptions } from "./sector-attack";
import { attackSectorPlayer as openSectorChallenge, challengeTargetsPlayer } from "./sector-attack-entry";
import { openNoticedSectorBattle } from "./sector-war-engagement";

/*
 * Behavioural tests for the open-world sector attack.
 *
 * This is a reward-bearing, server-authoritative PvP path: it gates on
 * settlement, CLAIMS the target (stamping them "engaged"), creates a sealed PvP
 * session, registers the sector battle, and only then routes the attacker. Until
 * it was drained out of App.tsx these guarantees were pinned only by grepping
 * App's JSX for substrings — the flow itself could not be executed, because
 * App.tsx imports a .webp and node:test cannot load it.
 *
 * What these cover are the FENCES: the refusals and the account-change re-checks
 * that decide whether a player gets attacked at all. Every await in the real flow
 * is followed by `createIsCurrent()`, because the signed-in account can change
 * under a slow request and painting a foreign save is the failure being guarded.
 * `capturePvpCreateScope` is a parameter, so a test can make that fence fire on
 * demand — which is the whole reason the extraction was worth doing.
 *
 * The settlement gate itself is NOT exercised here: SERVER_SETTLEMENT_STATUS is a
 * static policy table with no runtime setter, so it always admits. That the gate
 * is the FIRST statement is asserted in lib/server-settlement-gate.test.ts.
 */

type Recorded = { calls: string[]; fetches: string[] };

const realFetch = globalThis.fetch;
const realAlert = (globalThis as { alert?: unknown }).alert;

let alerts: string[] = [];

beforeEach(() => {
    alerts = [];
    (globalThis as { alert?: unknown }).alert = (message?: unknown) => { alerts.push(String(message)); };
});

afterEach(() => {
    globalThis.fetch = realFetch;
    (globalThis as { alert?: unknown }).alert = realAlert;
});

/** Every state setter records itself, so "nothing was touched" is assertable. */
function harness(over: Partial<SectorAttackOptions> = {}) {
    const rec: Recorded = { calls: [], fetches: [] };
    const note = (name: string) => (...args: unknown[]) => {
        rec.calls.push(`${name}(${args.map((a) => JSON.stringify(a)).join(", ")})`);
    };

    const opts: SectorAttackOptions = {
        opponent: { name: "Quarry", character: { name: "Quarry", level: 10 } } as unknown as PlayerRecord,
        character: { name: "Attacker", level: 20, equippedJutsuIds: [] } as unknown as Character,
        isTraveling: false,
        creatorItems: [],
        creatorJutsus: [],
        savedBloodlines: [],
        currentSector: 3,
        currentBiome: "central",
        currentWeather: "clear",
        capturePvpCreateScope: () => ({ signal: new AbortController().signal, isCurrent: () => true }),
        installPvpRecovery: note("installPvpRecovery"),
        setPvpBattleId: note("setPvpBattleId"),
        setPvpRole: note("setPvpRole"),
        setPvpBattleContext: note("setPvpBattleContext"),
        setPvpSeedSession: note("setPvpSeedSession"),
        setRaidBattleKind: note("setRaidBattleKind"),
        setScreen: note("setScreen"),
        ...over,
    } as SectorAttackOptions;

    const stubFetch = (handler: (url: string) => unknown) => {
        globalThis.fetch = (async (input: unknown) => {
            const url = String(input);
            rec.fetches.push(url);
            return handler(url);
        }) as unknown as typeof fetch;
    };

    return { opts, rec, stubFetch };
}

const ok = () => ({ ok: true, json: async () => ({}) });
const refused = (error: string) => ({ ok: false, json: async () => ({ error }) });

describe("refusals that must happen before anything is claimed", () => {
    it("drops the challenge if the account changes while its battle code is loading", async () => {
        let current = true;
        const { opts, rec, stubFetch } = harness({
            capturePvpCreateScope: () => ({signal: new AbortController().signal, isCurrent: () => current}),
        });
        stubFetch(() => ok());
        const loading = openSectorChallenge(opts);
        current = false;
        await loading;
        assert.deepEqual(rec.fetches, []);
        assert.deepEqual(rec.calls, []);
    });
    it("refuses while traveling, and touches nothing", async () => {
        const { opts, rec, stubFetch } = harness({ isTraveling: true });
        stubFetch(() => ok());

        await attackSectorPlayer(opts);

        assert.deepEqual(alerts, ["You cannot attack while traveling."]);
        assert.deepEqual(rec.fetches, [], "a traveling player must not even claim the target");
        assert.deepEqual(rec.calls, [], "no navigation or PvP state may be set");
    });
});

describe("the claim gate", () => {
    it("claims the target before anything else touches the network", async () => {
        const { opts, rec, stubFetch } = harness();
        stubFetch((url) => (url.includes("/api/player/attack") ? refused("Nope.") : ok()));

        await attackSectorPlayer(opts);

        assert.ok(rec.fetches.length > 0, "the flow must reach the network");
        assert.match(rec.fetches[0], /\/api\/player\/attack$/,
            "the admission claim must be the FIRST request — claiming later would gate nothing");
    });

    it("surfaces the server's refusal and starts no battle", async () => {
        const { opts, rec, stubFetch } = harness();
        stubFetch(() => refused("They are already engaged."));

        await attackSectorPlayer(opts);

        assert.deepEqual(alerts, ["They are already engaged."]);
        assert.deepEqual(rec.calls, [], "a refused claim must not create or route a battle");
    });

    it("starts the war's own battle when the server says the sector's war is a Card or Pet war", async () => {
        // The World Map's copy of the contest was missing or stale, so it asked
        // for a shinobi fight. The server refused it and named the war instead.
        const { opts, rec, stubFetch } = harness();
        const engageId = "a".repeat(24);
        stubFetch((url) => url.includes("/api/player/attack")
            ? { ok: false, status: 409, json: async () => ({ error: "This sector's war is fought with card battles.", sectorContest: { kind: "card", sectorWarId: "war-1" } }) }
            : { ok: true, status: 200, json: async () => ({ engageId }) });

        await attackSectorPlayer(opts);

        assert.deepEqual(alerts, [], "the player is taken to the duel, not told about a refusal");
        assert.equal(rec.fetches.length, 2);
        assert.match(rec.fetches[1], /\/api\/village\/sector-card$/, "the war's own battle is started");
        assert.deepEqual(rec.calls, ['setScreen("sectorCard")'], "no shinobi fight is created");
    });

    it("shows the reason when the war's own battle is refused too", async () => {
        const { opts, rec, stubFetch } = harness();
        stubFetch((url) => url.includes("/api/player/attack")
            ? { ok: false, status: 409, json: async () => ({ error: "Nope.", sectorContest: { kind: "pet", sectorWarId: "war-1" } }) }
            : { ok: false, status: 409, json: async () => ({ error: "That shinobi just lost a battle and is recovering." }) });

        await attackSectorPlayer(opts);

        assert.deepEqual(alerts, ["That shinobi just lost a battle and is recovering."]);
        assert.deepEqual(rec.calls, []);
    });

    it("treats an unreachable server as a refusal rather than a crash", async () => {
        const { opts, rec, stubFetch } = harness();
        stubFetch(() => { throw new TypeError("network down"); });

        await assert.doesNotReject(() => attackSectorPlayer(opts));

        assert.equal(alerts.length, 1);
        assert.match(alerts[0], /Could not reach the server/);
        assert.deepEqual(rec.calls, []);
    });
});

describe("the account-change fence", () => {
    it("abandons the attack silently when the account changes under the claim", async () => {
        // isCurrent() flips false while the claim is in flight — the signed-in
        // account is no longer the one that started this. The flow must stop
        // BEFORE reporting anything, because both the refusal alert and the
        // battle state would belong to a save we no longer own.
        let live = true;
        const { opts, rec, stubFetch } = harness({
            capturePvpCreateScope: () => ({
                signal: new AbortController().signal,
                isCurrent: () => live,
            }),
        });
        stubFetch(() => { live = false; return refused("They are already engaged."); });

        await attackSectorPlayer(opts);

        assert.deepEqual(alerts, [], "a stale scope must not alert — the refusal is not ours to report");
        assert.deepEqual(rec.calls, [], "a stale scope must not paint PvP state");
    });

    it("does not publish a PvP id if the player leaves while combat is loading", async () => {
        let current = true;
        const { opts, rec, stubFetch } = harness({
            capturePvpCreateScope: () => ({
                signal: new AbortController().signal,
                isCurrent: () => {
                    // The first check runs after the claim, before the lazy battle import.
                    queueMicrotask(() => { current = false; });
                    return current;
                },
            }),
        });
        stubFetch(() => ok());
        await attackSectorPlayer(opts);
        assert.deepEqual(rec.fetches, [CLAIM]);
        assert.deepEqual(rec.calls, []);
        assert.deepEqual(alerts, []);
    });

    it("scopes the attack to the acting account", async () => {
        const seen: string[] = [];
        const { opts, stubFetch } = harness({
            capturePvpCreateScope: (accountName: string) => {
                seen.push(accountName);
                return { signal: new AbortController().signal, isCurrent: () => true };
            },
        });
        stubFetch(() => refused("stop here"));

        await attackSectorPlayer(opts);

        assert.deepEqual(seen, ["Attacker"],
            "the scope must be captured for the attacker, so a later account switch is detectable");
    });
});

/*
 * Past the claim, the flow forks on what the battle server said. The branch that
 * matters is whether the claim is RELEASED: a claim left behind marks a player
 * "engaged" for a fight that never started, and nothing else clears it.
 *
 * Releasing is correct only when the session provably does not exist. Where the
 * outcome is ambiguous or recovered, the battle may well be live, so releasing
 * would un-engage a player who is genuinely in a fight.
 */

/** Minimal projection that satisfies parsePvpSessionProjection. */
const fighter = (name: string) => ({
    name, hp: 100, maxHp: 100, chakra: 50, maxChakra: 50, stamina: 50, maxStamina: 50,
    shield: 0, pos: 0, character: { name }, statuses: [],
});

const session = (battleId: string) => ({
    battleId, stateRevision: 1, p1: fighter("Attacker"), p2: fighter("Quarry"),
    round: 0, activePlayer: "p1", ap: { p1: 3, p2: 3 }, actionsThisTurn: 0,
    cooldowns: { p1: {}, p2: {} }, log: [], status: "active", winner: null,
});

const CLAIM = "/api/player/attack";
const RELEASE = "/api/player/clear-attack";
const CREATE = "/api/pvp/session";

/** Routes by URL; the create POST can inspect the body to echo the stable id. */
function router(routes: { create: (body: string) => unknown; pending: () => unknown; other?: () => unknown }) {
    return (url: string, init?: { body?: unknown }) => {
        if (url.includes(CLAIM)) return ok();
        if (url.includes(RELEASE)) return ok();
        if (url.startsWith("/api/save/")) return { ok: false, status: 404, json: async () => null };
        if (url.includes("pending=1")) return routes.pending();
        if (url.includes(CREATE)) return routes.create(String(init?.body ?? ""));
        return routes.other?.() ?? { ok: false, status: 500, json: async () => ({ error: "unmatched" }) };
    };
}

const noPending = () => ({ status: 204, ok: true, json: async () => null });

describe("what happens to the claim after the battle server answers", () => {
    it("RELEASES the claim when the create is conclusively rejected", async () => {
        const { opts, rec } = harness();
        globalThis.fetch = (async (input: unknown, init?: unknown) => {
            const url = String(input);
            rec.fetches.push(url);
            return router({
                create: () => ({ ok: false, status: 400, json: async () => ({ error: "Refused by the arbiter." }) }),
                pending: noPending,
            })(url, init as { body?: unknown });
        }) as unknown as typeof fetch;

        await attackSectorPlayer(opts);

        assert.ok(!rec.fetches.some((url) => url.startsWith("/api/save/")),
            "sector attacks must not wait for a duplicate opponent-save GET before session publication");
        assert.ok(rec.fetches.some((u) => u.includes(RELEASE)),
            "a refused session must release the claim — otherwise the target stays engaged for a fight that never began");
        assert.deepEqual(alerts, ["Refused by the arbiter."]);
        assert.ok(rec.calls.includes('setScreen("worldMap")'), "the attacker must be routed back out");
        assert.ok(rec.calls.includes('setPvpBattleId("")'));
        assert.ok(rec.calls.includes("setPvpSeedSession(null)"));
        assert.ok(rec.calls.includes('setRaidBattleKind("none")'));
    });

    it("KEEPS the claim when the create is ambiguous, and routes into the battle", async () => {
        const { opts, rec } = harness();
        globalThis.fetch = (async (input: unknown, init?: unknown) => {
            const url = String(input);
            rec.fetches.push(url);
            // 409 is retried, never conclusive — the session may well exist.
            return router({
                create: () => ({ ok: false, status: 409, json: async () => ({ error: "conflict" }) }),
                pending: noPending,
            })(url, init as { body?: unknown });
        }) as unknown as typeof fetch;

        await attackSectorPlayer(opts);

        assert.ok(!rec.fetches.some((u) => u.includes(RELEASE)),
            "an ambiguous create must NOT release: the battle may be live, and un-engaging a fighting player is worse");
        assert.ok(rec.calls.includes('setScreen("pvpBattle")'), "the attacker is routed so GET recovery can find the session");
        assert.equal(alerts.length, 1);
        assert.match(alerts[0], /interrupted/i);
    });

    it("installs the recovered pointer in the same mount, and keeps the claim", async () => {
        // The pending probe publishes a DIFFERENT battle id than the one this
        // create intended — the authoritative pointer wins.
        const recoveredId = "recovered-battle-id";
        const { opts, rec } = harness();
        globalThis.fetch = (async (input: unknown, init?: unknown) => {
            const url = String(input);
            rec.fetches.push(url);
            return router({
                create: () => ({ ok: false, status: 409, json: async () => ({ error: "conflict" }) }),
                pending: () => ({
                    ok: true,
                    status: 200,
                    json: async () => ({ battleId: recoveredId, role: "p1", session: session(recoveredId) }),
                }),
            })(url, init as { body?: unknown });
        }) as unknown as typeof fetch;

        await attackSectorPlayer(opts);

        assert.ok(rec.calls.some((c) => c.startsWith("installPvpRecovery(")),
            "a recovered create must install the reconciled pointer in the same mount");
        assert.ok(rec.calls.includes('setScreen("pvpBattle")'));
        assert.ok(!rec.fetches.some((u) => u.includes(RELEASE)),
            "a recovered session is live — releasing its claim would un-engage a real fight");
        assert.deepEqual(alerts, [], "recovery is not an error the player needs told about");
    });

    it("retires an interrupted create silently after a sector or account change", async () => {
        const scope = new AbortController();
        const { opts, rec } = harness({
            capturePvpCreateScope: () => ({ signal: scope.signal, isCurrent: () => !scope.signal.aborted }),
        });
        globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
            const url = String(input);
            rec.fetches.push(url);
            return router({ create: () => {
                scope.abort();
                throw new DOMException("Left the sector", "AbortError");
            }, pending: noPending })(url, init);
        }) as typeof fetch;
        await assert.doesNotReject(attackSectorPlayer(opts));
        assert.deepEqual(alerts, []);
        assert.equal(rec.fetches.some(url => url.includes(RELEASE) || url.includes("/challenge")), false);
        assert.equal(rec.calls.some(call => call.startsWith("setScreen(")), false);
    });

    it("sends only the battle reference after a road fight is published", async () => {
        const { opts, rec } = harness({ firstPactRoad: true });
        opts.character.avatarImage = "data:image/png;base64," + "a".repeat(275_000);
        const notices: string[] = [];
        let battleId = "";
        globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
            const url = String(input);
            rec.fetches.push(url);
            if (url === "/api/player/challenge") {
                notices.push(String(init?.body));
                return Response.json({ ok: true, challengeId: JSON.parse(notices[0]).challenge.id });
            }
            return router({ create: body => {
                battleId = pvpStableBattleIdFromRequestBody(body);
                return Response.json({ battleId, session: session(battleId) });
            }, pending: noPending })(url, init);
        }) as typeof fetch;
        await attackSectorPlayer(opts);
        assert.ok(rec.calls.includes('setScreen("pvpBattle")'));
        assert.equal(notices.length, 1);
        assert.ok(notices[0].length < 500, "a portrait or battle history cannot crowd out a notification");
        const { targetName, challenge } = JSON.parse(notices[0]);
        assert.equal(targetName, "Quarry");
        assert.equal(challenge.fromName, "Attacker");
        assert.equal(challenge.toName, "Quarry");
        assert.equal(challenge.sectorAttack, true);
        assert.equal(challenge.battleId, battleId);
        assert.ok(battleId && challenge.id);
        assert.equal(challenge.challenger, undefined);
    });

    it("RELEASES the claim when sector registration never confirms", async () => {
        // The session was created, but the sector-war registration that makes it
        // a real sector battle failed. The claim must not survive that.
        const { opts, rec } = harness();
        globalThis.fetch = (async (input: unknown, init?: unknown) => {
            const url = String(input);
            rec.fetches.push(url);
            return router({
                create: (body) => {
                    const id = pvpStableBattleIdFromRequestBody(body);
                    return { ok: true, status: 200, json: async () => ({ battleId: id, session: session(id) }) };
                },
                pending: noPending,
                // every other call — the sector registration — fails
                other: () => ({ ok: false, status: 500, json: async () => ({ error: "registry down" }) }),
            })(url, init as { body?: unknown });
        }) as unknown as typeof fetch;

        await attackSectorPlayer(opts);

        assert.ok(rec.fetches.some((u) => u.includes(RELEASE)),
            "an unconfirmed sector registration must release the claim it took");
        assert.equal(alerts.length, 1);
        assert.ok(!rec.calls.includes('setScreen("pvpBattle")'),
            "an unregistered sector battle must not route the attacker into it");
    });
});

describe("routeOpenSectorBattleNotice — the target's half of an open Pet/Card battle", () => {
    const ENGAGE_ID = "0123456789abcdef01234567";
    const contest = (kind: "card" | "pet") => ({ kind, sectorWarId: "12:leaf-vs-mist", engageId: ENGAGE_ID });
    const notice = (over: Partial<DuelChallenge> = {}): DuelChallenge => ({
        id: `sector-pet-${ENGAGE_ID}`,
        fromName: "Attacker",
        toName: "Quarry",
        challenger: { name: "Attacker" } as Character,
        createdAt: 1,
        sectorAttack: true,
        sectorContest: contest("pet"),
        ...over,
    });
    const route = (incoming: DuelChallenge, isTraveling = false) => {
        const dismissed: string[] = [];
        const screens: string[] = [];
        const handled = routeOpenSectorBattleNotice(incoming, {
            isTraveling,
            isCurrent: () => true,
            dismiss: (id) => { dismissed.push(id); },
            setScreen: (screen) => { screens.push(screen); },
        });
        return { handled, dismissed, screens };
    };

    /** The routing loads on demand, so the screen changes a moment later. */
    async function settled(screens: string[], count: number) {
        for (let i = 0; i < 200 && screens.length < count; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
        return screens;
    }
    function withSessionStorage<T>(run: (store: Map<string, string>) => Promise<T>): Promise<T> {
        const store = new Map<string, string>();
        (globalThis as { sessionStorage?: unknown }).sessionStorage = {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, value); },
        };
        return run(store).finally(() => { delete (globalThis as { sessionStorage?: unknown }).sessionStorage; });
    }

    it("matches war recipients by account key, including names with spaces", () => {
        assert.equal(challengeTargetsPlayer(notice({ toName: "windrunner" }), "Wind Runner"), true);
        assert.equal(challengeTargetsPlayer(notice({ toName: "Wind Runner" }), "windrunner"), true);
        assert.equal(challengeTargetsPlayer(notice({ toName: "windrunner" }), "Wind Runner2"), false);
        assert.equal(challengeTargetsPlayer(notice({ toName: " " }), " "), false);
        assert.equal(challengeTargetsPlayer(notice({ toName: "windrunner", sectorAttack: false }), "Wind Runner"), false);
    });

    it("cannot open or stash a battle after the defender leaves the sector", () => withSessionStorage(async (store) => {
        const screens: string[] = [];
        let here = true;
        let checked!: () => void;
        const loaded = new Promise<void>(resolve => { checked = resolve; });
        routeOpenSectorBattleNotice(notice(), {
            isTraveling: false,
            isCurrent: () => { checked(); return here; },
            dismiss: () => {},
            setScreen: screen => { screens.push(screen); },
        });
        here = false;
        await loaded;
        assert.deepEqual(screens, []);
        assert.equal(store.size, 0);
    }));

    it("opens the battle the notice names, and dismisses it so the next beat cannot route again", () => withSessionStorage(async (store) => {
        const routed = route(notice());
        // Handled and dismissed at once, before the routing has even loaded.
        assert.equal(routed.handled, true);
        assert.deepEqual(routed.dismissed, [`sector-pet-${ENGAGE_ID}`]);
        assert.deepEqual(await settled(routed.screens, 1), ["sectorPet"]);
        assert.deepEqual(JSON.parse(store.get("sectorWarPet.v1")!), { sectorWarId: "12:leaf-vs-mist", engageId: ENGAGE_ID });
        assert.equal(store.get("sectorWarPet.v1:from"), "worldMap");
        assert.deepEqual(await settled(route(notice({ sectorContest: contest("card") })).screens, 1), ["sectorCard"]);
    }));

    it("opens nothing for a notice whose battle it cannot trust", () => withSessionStorage(async (store) => {
        const screens: string[] = [];
        await openNoticedSectorBattle(notice({ sectorContest: { ...contest("pet"), engageId: "../sector-pet:12" } }), (screen) => { screens.push(screen); });
        assert.deepEqual(screens, []);
        assert.equal(store.size, 0);
    }));

    it("dismisses the notice of a player who is traveling, without routing them", async () => {
        const routed = route(notice(), true);
        assert.deepEqual({ handled: routed.handled, dismissed: routed.dismissed }, { handled: true, dismissed: [`sector-pet-${ENGAGE_ID}`] });
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.deepEqual(routed.screens, []);
    });

    it("leaves a Combat attack's notice to its own route", () => {
        assert.deepEqual(route(notice({ sectorContest: undefined, battleId: "pvp-1" })), { handled: false, dismissed: [], screens: [] });
    });

    it("keeps the routing off the startup graph", () => {
        // App imports this module statically. A static import of the engagement
        // module put all of it in the entry chunk and over the startup gzip gate
        // (scripts/check-build-size.mjs INITIAL_GRAPH_GZIP_FAIL_BYTES).
        const source = readFileSync(new URL("./sector-attack-entry.ts", import.meta.url), "utf8");
        assert.match(source, /await import\("\.\/sector-attack"\)/u);
        assert.doesNotMatch(source, /^import [^;]*from "\.\/sector-war-engagement"/mu);
        assert.match(source, /import\("\.\/sector-war-engagement"\)/u);
    });
});
