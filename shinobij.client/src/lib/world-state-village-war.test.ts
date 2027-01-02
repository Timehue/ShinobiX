import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Character } from "../types/character";
import {
    __resetSettledWarClaimsForTest,
    activeVillageWarsFor,
    applyAuthoritativeVillageWar,
    claimServerWarCrates,
    endedVillageWarRecordsFor,
    hydrateSharedWorldState,
    loadVillageWar,
    villageWarHpMax,
    VILLAGE_WAR_HP_MAX,
    type VillageWar,
} from "./world-state";
import { claimWarMissionServer, hasPendingWarMission } from "./world-reward-api";
import { __setVillageWarMissionRetryMsForTest, applyVillageWarMissionDamage, missionWarsFor } from "./village-war-mission-damage";

import { VILLAGE_WAR_CONSOLATION_BONE_CHARMS, VILLAGE_WAR_CONSOLATION_FATE_SHARDS, VILLAGE_WAR_CONSOLATION_HONOR } from '../../../api/war/_reward';

const MOON = "Moonshadow Village";
const STORM = "Stormveil Village";
const originalFetch = globalThis.fetch;
const declaredAt = Date.now() - 86_400_000;

beforeEach(() => {
    __resetSettledWarClaimsForTest();
    __setVillageWarMissionRetryMsForTest(1);
});
afterEach(() => {
    globalThis.fetch = originalFetch;
    hydrateSharedWorldState({ wars: [] });
});

function liveWar(overrides: Partial<VillageWar> = {}): Partial<VillageWar> & { villages: [string, string] } {
    return {
        id: "moonshadowvillage-vs-stormveilvillage",
        declarationGeneration: 2,
        villages: [MOON, STORM],
        hp: { [MOON]: 4_000, [STORM]: 3_000 },
        warGroundSector: 40,
        warGroundHp: 700,
        startedAt: declaredAt,
        updatedAt: Date.now() - 60_000,
        warCrateId: "war-crate-moonshadowvillage-vs-stormveilvillage-g2",
        contributions: {},
        ...overrides,
    };
}

function respondWith(status: number, body: unknown) {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

type Sent = { url: string; method?: string; body: Record<string, unknown> };
function recordFetch(reply: (sent: Sent, call: number) => Response | Promise<Response>): Sent[] {
    const sent: Sent[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const entry = { url: String(input), method: init?.method, body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> };
        sent.push(entry);
        return reply(entry, sent.length);
    }) as typeof fetch;
    return sent;
}

const kaya = { name: "Kaya", village: MOON, clan: "", claimedWarCrateIds: [] } as unknown as Character;

describe("village-war rows keep the server's Ramparts max, peace offers and pre-war window", () => {
    for (const version of [2, 3] as const) it(`preserves v${version} and its complete stored schedule through hydration`, () => {
        const shrineWindows = Array.from({ length: 5 }, (_, day) => ({ id: `shrine-${day}`,
            opensAt: 1000 + day * 123_456_789, closesAt: 2000 + day * 123_456_789 }));
        hydrateSharedWorldState({ wars: [liveWar({ campaignVersion: version, shrineWindows, campaignEndsAt: 999_999_999,
            warPoints: { [MOON]: 100, [STORM]: 200 } })] });
        const war = loadVillageWar(MOON, STORM)!;
        assert.equal(war.campaignVersion, version);
        assert.deepEqual(war.shrineWindows, shrineWindows, 'never reconstruct or shift persisted timestamps');
        assert.deepEqual(war.warPoints, { [MOON]: 100, [STORM]: 200 });
    });
    it("does not clamp a village's war HP to 5,000 when Ramparts raised its max", () => {
        hydrateSharedWorldState({ wars: [liveWar({ hp: { [MOON]: 5_600, [STORM]: 5_000 }, hpMax: { [MOON]: 5_750 } })] });
        const war = loadVillageWar(MOON, STORM)!;
        assert.equal(war.hp[MOON], 5_600);
        assert.equal(war.hp[STORM], 5_000);
        assert.deepEqual(war.hpMax, { [MOON]: 5_750 });
        assert.equal(villageWarHpMax(war, MOON), 5_750);
        assert.equal(villageWarHpMax(war, STORM), VILLAGE_WAR_HP_MAX, "a village without Ramparts keeps the 5,000 base");
    });

    it("still clamps to the village's own max, and a missing HP means full HP", () => {
        hydrateSharedWorldState({ wars: [liveWar({ hp: { [MOON]: 9_999 } as Record<string, number>, hpMax: { [MOON]: 5_300, [STORM]: 5_150 } })] });
        const war = loadVillageWar(MOON, STORM)!;
        assert.equal(war.hp[MOON], 5_300);
        assert.equal(war.hp[STORM], 5_150);
    });

    it("keeps peace proposals and the pre-war window instead of dropping them", () => {
        const pendingUntil = Date.now() + 30 * 60_000;
        hydrateSharedWorldState({ wars: [liveWar({ peaceProposals: { [STORM]: 1_700_000_000_000 }, pendingUntil })] });
        const war = loadVillageWar(MOON, STORM)!;
        assert.deepEqual(war.peaceProposals, { [STORM]: 1_700_000_000_000 });
        assert.equal(war.pendingUntil, pendingUntil);
    });
});

describe("a village war against Cinderhold is a live war on the client", () => {
    const CINDER = "Cinderhold Village";
    const cinderWar = () => liveWar({ id: "cinderholdvillage-vs-moonshadowvillage", villages: [CINDER, MOON],
        hp: { [CINDER]: 5_000, [MOON]: 5_000 }, warCrateId: "war-crate-cinderholdvillage-vs-moonshadowvillage-g2" });

    it("is listed for the player village, beside a great-village war, in the great villages' order", () => {
        hydrateSharedWorldState({ wars: [cinderWar(), liveWar()] });
        const wars = activeVillageWarsFor(MOON);
        assert.deepEqual(wars.map((war) => war.villages.find((v) => v !== MOON)), [STORM, CINDER]);
        assert.deepEqual(activeVillageWarsFor(STORM).map((war) => war.id), ["moonshadowvillage-vs-stormveilvillage"]);
        assert.deepEqual(activeVillageWarsFor(CINDER).map((war) => war.id), ["cinderholdvillage-vs-moonshadowvillage"]);
    });

    it("drops out once it ends, like any war", () => {
        hydrateSharedWorldState({ wars: [{ ...cinderWar(), endedAt: Date.now() }] });
        assert.equal(activeVillageWarsFor(MOON).length, 0);
    });

    it("takes war-mission damage like a war between great villages", async () => {
        hydrateSharedWorldState({ wars: [cinderWar()] });
        const sent = recordFetch(() => respondWith(200, { dealt: 30, war: { ...cinderWar(), hp: { [CINDER]: 4_970, [MOON]: 5_000 }, updatedAt: Date.now() } }));
        const result = await applyVillageWarMissionDamage(kaya, "mission-token-cinder");
        assert.equal(sent.length, 1, "the mission reaches the server instead of 'not in an active war'");
        assert.deepEqual((sent[0].body.war as { villages: string[] }).villages, [CINDER, MOON]);
        assert.equal(result.ok, true);
    });
});

describe("war mission damage is a server command the client waits for", () => {
    it("keeps the same slot on a lost or damaged reply until the HP half finishes", async () => {
        const war = liveWar() as VillageWar;
        const day = "2026-12-20";
        const paid = { ok: true, character: { ...kaya, villageWarMissionDate: day, villageWarMissionsCompleted: 1 },
            completed: 1, _saveVersion: 7, warMissionToken: "mission-token" };
        const invalid = [{ ok: false }, { _saveVersion: 0 }, { requestId: "other" }, { completed: 2 }, { warMissionToken: "" },
            { character: { ...paid.character, name: "Other" } }, { character: { ...paid.character, villageWarMissionsCompleted: 0 } },
            { character: { ...paid.character, villageWarMissionDate: "2026-12-19" } }];
        const sent = recordFetch((request, call) => {
            if (call === 1) throw new TypeError("connection lost");
            return respondWith(200, { ...paid, requestId: request.body.requestId, ...invalid[call - 2] });
        });
        for (let i = 0; i <= invalid.length; i++) {
            assert.equal((await claimWarMissionServer(kaya.name, 0, day, war)).character, undefined);
            assert.equal(hasPendingWarMission(kaya.name, 0, day, war), true);
        }
        assert.equal(hasPendingWarMission(kaya.name, 1, day, war), false);
        assert.equal(hasPendingWarMission(kaya.name, 0, day, { ...war, declarationGeneration: 3 }), false);
        assert.equal(hasPendingWarMission("Other", 0, day, war), false);
        const ok = await claimWarMissionServer(kaya.name, 0, day, war);
        assert.equal(ok.saveVersion, 7);
        assert.equal(ok.warMissionToken, paid.warMissionToken);
        assert.equal(new Set(sent.map(call => call.body.requestId)).size, 1);
        assert.equal(sent[0].body.missionDay, day);
        assert.deepEqual(sent[0].body.war, { id: war.id, startedAt: war.startedAt, declarationGeneration: 2 });
        assert.equal(hasPendingWarMission(kaya.name, 0, day, war), true);
        ok.complete?.();
        assert.equal(hasPendingWarMission(kaya.name, 0, day, war), false);
    });

    it("keeps campaigns, pending and timed-out wars off the raid claim list", async () => {
        for (const fields of [{ campaignVersion: 3 as const }, { pendingUntil: Date.now() + 60_000 },
            { startedAt: Date.now() - 15 * 86_400_000 }]) {
            hydrateSharedWorldState({ wars: [liveWar(fields)] });
            assert.equal(missionWarsFor(MOON).length, 0);
        }
        hydrateSharedWorldState({ wars: [liveWar()] });
        assert.equal(missionWarsFor(MOON).length, 1);
    });

    it("never announces a hit or overwrites the cache on malformed or unrelated replies", async () => {
        const war = liveWar();
        hydrateSharedWorldState({ wars: [war] });
        for (const reply of [null, {}, { war }, { dealt: 34, war }, { dealt: 30, war: { ...war, hp: {} } },
            { dealt: 30, war: { ...war, id: "wrong" } }, { dealt: 30, war: { ...war, declarationGeneration: 3 } },
            { dealt: 30, war: { ...war, villages: [MOON, "Other"] } }]) {
            recordFetch(() => respondWith(200, reply));
            const result = await applyVillageWarMissionDamage(kaya, "retry-token");
            assert.equal(result.ok, false);
            assert.equal(result.retryable, true);
            assert.doesNotMatch(result.note, /HP -|won the war/);
        }
        assert.equal(loadVillageWar(MOON, STORM)?.hp[STORM], 3_000);
        assert.equal(loadVillageWar(MOON, STORM)?.declarationGeneration, 2);
    });

    it("confirms a replay without inventing damage or undoing a rematch", async () => {
        const original = liveWar() as VillageWar;
        hydrateSharedWorldState({ wars: [liveWar({ declarationGeneration: 3 })] });
        recordFetch(() => respondWith(200, { war: original, replayed: true }));
        const result = await applyVillageWarMissionDamage(kaya, "retry-token", original);
        assert.equal(result.ok, true);
        assert.match(result.note, /already recorded/);
        assert.doesNotMatch(result.note, /HP -/);
        assert.equal(loadVillageWar(MOON, STORM)?.declarationGeneration, 3);
    });

    it("posts the token with the cached row, never a winner, end time or capture, and adopts the server's row", async () => {
        // A stale capture flag on the cached row must not reach the server as a
        // client capture, and an HP that would hit 0 must not name a winner.
        hydrateSharedWorldState({ wars: [liveWar({ hp: { [MOON]: 4_000, [STORM]: 20 }, capturedBy: STORM, capturedAt: 5 })] });
        const serverRow = { ...liveWar({ hp: { [MOON]: 4_000, [STORM]: 0 } }), endedAt: Date.now(), winnerVillage: MOON, updatedAt: Date.now() };
        const sent = recordFetch(() => respondWith(200, { war: serverRow, dealt: 20 }));

        const result = await applyVillageWarMissionDamage(kaya, "mission-token-1");

        assert.equal(sent.length, 1);
        assert.equal(sent[0].url, "/api/world-state");
        assert.equal(sent[0].method, "POST");
        assert.equal(sent[0].body.kind, "war");
        assert.equal(sent[0].body.warMissionToken, "mission-token-1");
        const war = sent[0].body.war as Record<string, unknown>;
        for (const field of ["winnerVillage", "endedAt", "capturedBy", "capturedAt", "warCrateId"]) {
            assert.equal(field in war, false, `${field} is the server's to stamp`);
        }
        assert.deepEqual(war.villages, [MOON, STORM]);
        assert.equal(result.ok, true);
        assert.match(result.note, /Stormveil Village HP -20\./);
        assert.match(result.note, /won the war/, "the server ended it with our village as winner");
        assert.equal(loadVillageWar(MOON, STORM)?.winnerVillage, MOON, "the server's row is adopted into the shared cache");
        assert.equal(activeVillageWarsFor(MOON).length, 0);
    });

    it("adopts the server's HP rather than a locally computed one", async () => {
        hydrateSharedWorldState({ wars: [liveWar()] });
        recordFetch(() => respondWith(200, { dealt: 30, war: { ...liveWar({ hp: { [MOON]: 3_900, [STORM]: 2_810 } }), updatedAt: Date.now() } }));
        const result = await applyVillageWarMissionDamage(kaya, "mission-token-2");
        assert.equal(result.ok, true);
        assert.doesNotMatch(result.note, /won the war/);
        assert.equal(loadVillageWar(MOON, STORM)?.hp[STORM], 2_810);
    });

    it("does not announce damage the server refused, and does not retry a refusal", async () => {
        hydrateSharedWorldState({ wars: [liveWar()] });
        const sent = recordFetch(() => respondWith(403, { error: "War damage must reference the battle that produced it." }));
        const result = await applyVillageWarMissionDamage(kaya, "mission-token-3");
        assert.equal(result.ok, false);
        assert.doesNotMatch(result.note, /HP -30/);
        assert.match(result.note, /War damage must reference the battle that produced it\./);
        assert.equal(sent.length, 1);
        assert.equal(loadVillageWar(MOON, STORM)?.hp[STORM], 3_000, "nothing is subtracted locally");
    });

    it("retries an outage or a settling row with the same single-use token", async () => {
        hydrateSharedWorldState({ wars: [liveWar()] });
        const sent = recordFetch((_entry, call) => call === 1
            ? respondWith(503, { error: "Village-war state changed; retry settlement." })
            : respondWith(200, { dealt: 30, war: { ...liveWar({ hp: { [MOON]: 4_000, [STORM]: 2_970 } }), updatedAt: Date.now() } }));
        const result = await applyVillageWarMissionDamage(kaya, "mission-token-4");
        assert.equal(result.ok, true);
        assert.deepEqual(sent.map(entry => entry.body.warMissionToken), ["mission-token-4", "mission-token-4"]);
    });

    it("reports a server it never reached", async () => {
        hydrateSharedWorldState({ wars: [liveWar()] });
        let calls = 0;
        globalThis.fetch = (async () => { calls += 1; throw new TypeError("Failed to fetch"); }) as typeof fetch;
        const result = await applyVillageWarMissionDamage(kaya, "mission-token-5");
        assert.equal(result.ok, false);
        assert.match(result.note, /could not be reached/);
        assert.equal(calls, 3);
    });

    it("sends nothing without a token or a war", async () => {
        let calls = 0;
        globalThis.fetch = (async () => { calls += 1; return respondWith(200, {}); }) as typeof fetch;
        hydrateSharedWorldState({ wars: [liveWar()] });
        assert.equal((await applyVillageWarMissionDamage(kaya, undefined)).ok, false);
        hydrateSharedWorldState({ wars: [] });
        assert.equal((await applyVillageWarMissionDamage(kaya, "mission-token-6")).ok, false);
        assert.equal(calls, 0);
    });
});

describe("the winner's-crate sweep only asks for crates the player earned", () => {
    it("recognizes an account-slug MVP whose display name contains spaces", async () => {
        const character = { ...kaya, name: "Kaya Emberfall" };
        hydrateSharedWorldState({ wars: [{ ...ended({}), mvpByVillage: { [MOON]: "kayaemberfall" } }] });
        const sent = recordFetch(() => respondWith(200, { ok: true, granted: true, character, _saveVersion: 9 }));
        assert.deepEqual((await claimServerWarCrates(character)).ids, ["war-crate-moonshadowvillage-vs-stormveilvillage-g2"]);
        assert.equal(sent.length, 1);
        assert.equal(sent[0].body.playerName, "Kaya Emberfall");
    });
    const ended = (contributions: VillageWar["contributions"]) => liveWar({
        endedAt: Date.now() - 60_000,
        winnerVillage: MOON,
        hp: { [MOON]: 1_000, [STORM]: 0 },
        contributions,
    });

    it("skips a winner who never fought", async () => {
        hydrateSharedWorldState({ wars: [ended({})] });
        const sent = recordFetch(() => respondWith(200, { ok: true, granted: false, reason: "not-a-fighter" }));
        const crates = await claimServerWarCrates(kaya);
        assert.deepEqual(crates.ids, []);
        assert.equal(sent.length, 0);
    });

    it("asks for a fighter's crate under the server-stamped id", async () => {
        hydrateSharedWorldState({ wars: [ended({ kaya: { damage: 30, raids: 1, pvpKills: 0, side: MOON, name: "Kaya" } })] });
        const sent = recordFetch(() => respondWith(200, { ok: true, granted: true, character: { name: "Kaya" }, _saveVersion: 9 }));
        const crates = await claimServerWarCrates(kaya);
        assert.deepEqual(crates.ids, ["war-crate-moonshadowvillage-vs-stormveilvillage-g2"]);
        assert.deepEqual(sent.map(entry => entry.body.warCrateId), ["war-crate-moonshadowvillage-vs-stormveilvillage-g2"]);
    });
});

describe("ended village wars: surrender and the 72-hour reward floor (2026-10 rebalance, I-5)", () => {
    it("keeps the server's surrenderedBy stamp through authoritative adoption", () => {
        const war = applyAuthoritativeVillageWar(liveWar({ endedAt: Date.now(), surrenderedBy: STORM, winnerVillage: MOON }));
        assert.equal(war?.surrenderedBy, STORM);
        assert.equal(loadVillageWar(MOON, STORM)?.surrenderedBy, STORM);
    });

    it("an early surrender reads as an agreement ending with no crates or purses", () => {
        const startedAt = Date.now() - 10 * 3_600_000;
        applyAuthoritativeVillageWar(liveWar({ startedAt, endedAt: startedAt + 5 * 3_600_000, surrenderedBy: STORM, winnerVillage: MOON, warCrateId: undefined }));
        const [record] = endedVillageWarRecordsFor(MOON);
        assert.match(record.rewards, /^Ended by agreement within 72 hours/);
    });

    it("a fought-out win still names the crate and the war purse", () => {
        const startedAt = Date.now() - 100 * 3_600_000;
        applyAuthoritativeVillageWar(liveWar({ startedAt, endedAt: startedAt + 96 * 3_600_000, winnerVillage: MOON }));
        const [record] = endedVillageWarRecordsFor(MOON);
        assert.match(record.rewards, /^Legendary War Crate and the war purse/);
    });
});

it("loss records describe the server support floor instead of an additive currency bundle", () => {
    const startedAt = Date.now() - 121 * 3_600_000;
    applyAuthoritativeVillageWar(liveWar({ startedAt, endedAt: startedAt + 120 * 3_600_000, winnerVillage: MOON }));
    const [record] = endedVillageWarRecordsFor(STORM);
    assert.ok(record.rewards.includes('50+ contribution points tops up purse/MVP rewards to 5k ryo'));
    assert.ok(record.rewards.includes(VILLAGE_WAR_CONSOLATION_HONOR + ' Honor Seals (Vanguard)'));
    assert.ok(record.rewards.includes(VILLAGE_WAR_CONSOLATION_BONE_CHARMS + ' Bone Charms'));
    assert.ok(record.rewards.includes(VILLAGE_WAR_CONSOLATION_FATE_SHARDS + ' Fate Shard'));
    assert.match(record.rewards, /Already earned rewards count toward each floor/);
    assert.ok(record.rewards.includes('40+ points, capped at 400'));
    for (const obsolete of ['+5k', '+3 Fate Shards', 'and the war purse']) assert.equal(record.rewards.includes(obsolete), false);
});
