import assert from "node:assert/strict";
import test from "node:test";
import {
    startStoryBossCombat, startAcademySparCombat, settleStoryBossCombat,
    settleAcademySparCombat, StorySettlementDeliveryError,
} from "./story-combat-api";

const params = { runId: "sealed-fight", playerName: "Iona" };
const settlement = {
    ok: true, token: "run:sealed-fight", replayed: true, progress: 2, xp: 0,
    ryo: 125, auraDust: 4, statPoints: 5, finale: false, _saveVersion: 8,
    character: { name: "Iona", ryo: 425, storyProgress: 2 },
    delivery: { battle: "confirmed", personalReward: "committed", combatRecord: "confirmed", legacyRecord: "confirmed" },
};

for (const [kind, start, settle] of [
    ["academy-spar", startAcademySparCombat, settleAcademySparCombat],
    ["story-boss", startStoryBossCombat, settleStoryBossCombat],
] as const) {
    test(kind + " opens only the sealed session belonging to that fight", async t => {
        const original = globalThis.fetch;
        t.after(() => { globalThis.fetch = original; });
        const session = {
            runtime: "solo-pve", sessionId: params.runId, encounter: { kind },
            player: { hp: 25 }, enemy: { hp: 50 },
        };
        const body = { ok: true, runId: params.runId, session };
        for (const invalid of [
            { ...body, ok: false }, { ...body, runId: "another-fight" },
            { ...body, session: {} }, { ...body, session: { ...session, encounter: { kind: "duel" } } },
        ]) {
            globalThis.fetch = async () => Response.json(invalid);
            await assert.rejects(start({ playerName: params.playerName }));
        }
        globalThis.fetch = async () => Response.json(body);
        assert.deepEqual(await start({ playerName: params.playerName }), body);
    });

    test(kind + " stays recoverable until the server returns the right paid character and grant", async t => {
        const original = globalThis.fetch;
        t.after(() => { globalThis.fetch = original; });
        const paid = kind === "academy-spar"
            ? { ...settlement, progress: 0, delivery: { ...settlement.delivery, legacyRecord: "not-applicable" } }
            : settlement;
        for (const invalid of [
            { ok: true }, { ...paid, token: "run:another-fight" }, { ...paid, character: { name: "Nami" } },
            { ...paid, ryo: "5" }, { ...paid, auraDust: -2 }, { ...paid, _saveVersion: undefined },
            { ...paid, chronicleCards: "card" }, { ...paid, finale: "false" },
            { ...paid, delivery: { ...paid.delivery, personalReward: "unknown" } },
        ]) {
            globalThis.fetch = async () => Response.json(invalid);
            await assert.rejects(settle(params), error => error instanceof Error && !(error instanceof StorySettlementDeliveryError));
        }
        const pending = { ...paid, delivery: { ...paid.delivery, combatRecord: "unavailable" } };
        for (const name of ["Nami", params.playerName]) {
            globalThis.fetch = async () => Response.json({
                error: "Unconfirmed record", rewardCommitted: true,
                settlement: { ...pending, character: { ...pending.character, name } },
            }, { status: 503 });
            await assert.rejects(settle(params), error => {
                assert.ok(error instanceof Error);
                assert.equal(error instanceof StorySettlementDeliveryError, name === params.playerName);
                if (error instanceof StorySettlementDeliveryError) assert.deepEqual(error.settlement, pending);
                return true;
            });
        }
        globalThis.fetch = async () => Response.json({ ...paid, delivery: { ...paid.delivery, legacyRecord: "pending" } });
        await assert.rejects(settle(params), StorySettlementDeliveryError);
        globalThis.fetch = async () => Response.json(paid);
        assert.deepEqual(await settle(params), paid);
        // A recovered reward can outlive the optional combat archive.
        globalThis.fetch = async () => Response.json(pending);
        assert.deepEqual(await settle(params), pending);
    });
}
