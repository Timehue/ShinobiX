import { test } from "node:test";
import assert from "node:assert/strict";
import { clanBattleCount, clanWarResult } from "./clan-war-history";
import type { CwChallenge, CwWar } from "./clan-war-api";

test("clan history counts battles played, including draws, without counting expired invitations or withdrawals", () => {
    const history = [{ status: "expired" }, { status: "cancelled" }] as CwChallenge[];
    assert.equal(clanBattleCount({ completedChallenges: history }), "0 battles");
    history.push({ status: "completed", result: "draw" } as CwChallenge);
    assert.equal(clanBattleCount({ completedChallenges: history }), "1 battle");
    history.push({ status: "completed", result: "from-wins" } as CwChallenge);
    assert.equal(clanBattleCount({ completedChallenges: history }), "2 battles");
});

test("clan records distinguish a draw, a competitive loss and a cancelled campaign", () => {
    assert.equal(clanWarResult({}, "Azure"), "Draw");
    assert.equal(clanWarResult({ winnerClan: "Azure" }, "Azure"), "Victory");
    assert.equal(clanWarResult({ winnerClan: "Azure" }, "Ember"), "Defeat");
    for (const closeReason of ["withdrawal", "service", "time"]) {
        const campaignView = { closeReason } as CwWar["campaignView"];
        assert.equal(clanWarResult({ campaignView, winnerClan: "Ember" }, "Azure"), closeReason === "time" ? "Draw" : "No result");
    }
});
