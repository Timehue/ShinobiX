/*
 * battle-log-history — builders + rolling append/caps for the Profile Battles
 * reflection log. Covers the exact shapes the two engines feed in (PvE Arena's
 * newest-first structured entries; the PvP server's flat round-marked log).
 */
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
    buildActionsFromPveHistory,
    buildActionsFromPvpLog,
    buildActionsFromTowerLog,
    appendBattleHistory,
    capBattleActions,
    makeBattleEntry,
    MAX_BATTLES,
} from "./battle-log-history";
import type { BattleHistoryAction, BattleHistoryEntry } from "../types/character";

describe("buildActionsFromPveHistory", () => {
    it("reverses newest-first → chronological, splits head/effect lines, maps role", () => {
        // Arena stores newest-first (prepended). Two actions, newest first.
        const entries = [
            { round: 2, actor: "Mira", actorRole: "enemy", actionNumber: 2, description: "Fireball: Flames roar.\nDamage Dealt: Raiko takes 300 damage." },
            { round: 1, actor: "Raiko", actorRole: "player", actionNumber: 1, description: "Lightning Lance: Lightning pierces.\nDamage Dealt: Mira takes 450 damage." },
        ];
        const actions = buildActionsFromPveHistory(entries);
        assert.equal(actions.length, 2);
        // chronological: Raiko (round 1) first
        assert.equal(actions[0]!.actor, "Raiko");
        assert.equal(actions[0]!.role, "player");
        assert.equal(actions[0]!.round, 1);
        assert.equal(actions[0]!.headline, "Lightning Lance: Lightning pierces.");
        assert.deepEqual(actions[0]!.effectLines, ["Damage Dealt: Mira takes 450 damage."]);
        assert.equal(actions[1]!.actor, "Mira");
        assert.equal(actions[1]!.role, "enemy");
    });

    it("maps unknown actor roles to system", () => {
        const [a] = buildActionsFromPveHistory([{ round: 1, actor: "Fluffy", actorRole: "pet", description: "Bite: chomp." }]);
        assert.equal(a!.role, "system");
    });
});

describe("buildActionsFromPvpLog", () => {
    it("ignores a timeout marker for the next unplayed round in a saved duel", () => {
        const { rounds, actions } = buildActionsFromPvpLog([
            "--- Round 25 ---", "Mira attacks.", "--- Round 26 ---", "Time limit! It is a draw!",
        ], "Raiko", "Mira");
        assert.equal(rounds, 25);
        assert.ok(actions.length);
        assert.ok(actions.every(action => action.round <= 25));
    });

    it("tags rounds, groups actions, numbers casts continuously, and counts rounds", () => {
        const log = [
            "--- Round 1 ---",
            "Raiko uses Lightning Lance: Lightning pierces.",
            "Damage Dealt: Mira takes 450 damage.",
            "--- Round 2 ---",
            "Mira uses Fireball: Flames roar.",
            "Damage Dealt: Raiko takes 300 damage.",
        ];
        const { actions, rounds } = buildActionsFromPvpLog(log, "Raiko", "Mira");
        assert.equal(rounds, 2);
        assert.equal(actions.length, 2);
        assert.equal(actions[0]!.round, 1);
        assert.equal(actions[0]!.actionNumber, 1);
        assert.equal(actions[0]!.actor, "Raiko");
        assert.equal(actions[1]!.round, 2);
        assert.equal(actions[1]!.actionNumber, 2); // numbering carries across rounds
        assert.equal(actions[1]!.actor, "Mira");
    });
});

describe("buildActionsFromTowerLog — squad log, color by side", () => {
    it("attributes each line to ally/enemy by leading name; narration is system", () => {
        const actions = buildActionsFromTowerLog([
            "Rill strikes → Bandit for 45 damage.",
            "Bandit takes 45 (12/60).",
            "Warden summons 2 reinforcements!",
            "Floor 3 cleared!",
        ], ["Rill", "Medic"], ["Bandit", "Warden"]);
        assert.equal(actions[0]!.role, "player");
        assert.equal(actions[0]!.actor, "Rill");
        assert.equal(actions[0]!.headline, "strikes → Bandit for 45 damage.");
        assert.equal(actions[1]!.role, "enemy");
        assert.equal(actions[1]!.actor, "Bandit");
        assert.equal(actions[2]!.actor, "Warden");
        assert.equal(actions[3]!.role, "system");
        assert.equal(actions[3]!.actor, "");
    });

    it("respects word boundaries (a short name can't match a longer one)", () => {
        const [a] = buildActionsFromTowerLog(["Raijin blasts the squad."], ["Rai"], ["Raijin"]);
        assert.equal(a!.actor, "Raijin");
        assert.equal(a!.role, "enemy");
    });

    it("tracks round markers and keeps them out of the action history", () => {
        const actions = buildActionsFromTowerLog([
            "--- Round 1 ---",
            "Hunter strikes → Boar for 45 damage.",
            "--- Round 2 ---",
            "Boar takes 45 (12/60).",
            "Hunt encounter cleared!",
        ], ["Hunter"], ["Boar"]);
        assert.deepEqual(actions.map(action => action.round), [1, 2, 2]);
        assert.ok(actions.every(action => !action.headline.startsWith("--- Round ")));
    });
});

describe("appendBattleHistory", () => {
    const mk = (id: string): BattleHistoryEntry => ({ id, ts: 0, mode: "PvP", opponent: "x", outcome: "win", rounds: 1, self: "me", actions: [] });

    it("prepends newest and de-dupes by id (re-record on refresh is a no-op)", () => {
        const a = appendBattleHistory([mk("a")], mk("b"));
        assert.deepEqual(a.map(e => e.id), ["b", "a"]);
        const dup = appendBattleHistory(a, mk("b")); // same id again → replaces, still one
        assert.deepEqual(dup.map(e => e.id), ["b", "a"]);
    });

    it(`caps at ${MAX_BATTLES}`, () => {
        let hist: BattleHistoryEntry[] = [];
        for (let i = 0; i < MAX_BATTLES + 5; i++) hist = appendBattleHistory(hist, mk(`b${i}`));
        assert.equal(hist.length, MAX_BATTLES);
        assert.equal(hist[0]!.id, `b${MAX_BATTLES + 4}`); // newest kept
    });
});

describe("capBattleActions / makeBattleEntry — payload bounds", () => {
    it("drops the oldest actions past the per-battle cap and truncates long strings", () => {
        const many: BattleHistoryAction[] = Array.from({ length: 200 }, (_, i) => ({
            round: 1, role: "player", actor: "Raiko", headline: `A${i}`, effectLines: [],
        }));
        const capped = capBattleActions(many);
        assert.ok(capped.length <= 100);
        // keeps the most recent (end of fight)
        assert.equal(capped[capped.length - 1]!.headline, "A199");

        const longActor: BattleHistoryAction = { round: 1, role: "enemy", actor: "z".repeat(500), headline: "x", effectLines: ["e".repeat(500)] };
        const [c] = capBattleActions([longActor]);
        assert.ok(c!.actor.length <= 240);
        assert.ok(c!.effectLines[0]!.length <= 240);
    });

    it("makeBattleEntry floors rounds at 1", () => {
        const e = makeBattleEntry({ id: "x", ts: 1, mode: "Arena", opponent: "y", outcome: "loss", rounds: 0, self: "me", actions: [] });
        assert.equal(e.rounds, 1);
    });
});
