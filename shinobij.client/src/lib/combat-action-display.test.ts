import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
    activeCombatDisplayStatuses,
    activeBarrierTilesForDisplay,
    adjustedCombatApCost,
    adjustedPvpCombatApCost,
    COMBAT_REJECTION_CODES,
    combatActionAvailability,
    combatJutsuTargetLabel,
    combatRejectionMessage,
    isElementallySealedForDisplay,
    partitionCombatDisplayStatuses,
    pvpCombatWardKey,
    TEMPO_AP_SWING,
} from "./combat-action-display.js";
import { JUTSU_CATALOG } from "../../../api/pvp/_jutsu-catalog.js";
import { canonicalTagName, OPPONENT_AFFECTING_TAGS } from "../../../api/pvp/_tags.js";
import { TEMPO_AP_SWING as SERVER_TEMPO_AP_SWING } from "../../../api/combat-core/resources.js";

describe("combat action affordance parity", () => {
    it("labels every built-in jutsu according to the server's damage and tag rules", () => {
        for (const jutsu of Object.values(JUTSU_CATALOG)) {
            const tags = jutsu.tags.map(tag => canonicalTagName(tag.name));
            const enemy = jutsu.effectPower > 0 || tags.some(tag => OPPONENT_AFFECTING_TAGS.has(tag));
            const expected = jutsu.target === "EMPTY_GROUND" || tags.includes("Move") ? "Ground"
                : jutsu.target === "SELF" || !enemy ? "Self" : "Enemy";
            assert.equal(combatJutsuTargetLabel(jutsu), expected, jutsu.id);
        }
        assert.equal(combatJutsuTargetLabel({ target: "OPPONENT", tags: [{ name: "Shield" }] }, true), "Self/ally");
        assert.equal(combatJutsuTargetLabel({ target: "OPPONENT", tags: [{ name: "Move" }] }), "Ground");
        assert.equal(combatJutsuTargetLabel({ tags: [{ name: "Heal" }, { name: "Lag" }] }, true), "Enemy");
    });

    // This module is the presentation mirror of api/combat-core/resources.ts and
    // deliberately re-declares the swing rather than importing across the api/
    // boundary at runtime. A drift here would show players an AP cost the server
    // then refuses, so pin the two together.
    it("mirrors the server's flat tempo AP swing", () => {
        assert.equal(TEMPO_AP_SWING, SERVER_TEMPO_AP_SWING);
    });

    it("applies one flat swing per tempo tag no matter how many stacks are active", () => {
        const statuses = [
            { name: "Lag", percent: 10 },
            { name: "Lag", percent: 20 },
            { name: "Overclock", percent: 25 },
        ];
        // Flat +10 for Lag and -10 for Overclock cancel; the stored percents and
        // the duplicate Lag stack are all ignored.
        assert.equal(adjustedCombatApCost(statuses, 41, 3), 41);
        assert.equal(adjustedCombatApCost([{ name: "Lag", percent: 10 }, { name: "Lag", percent: 20 }], 41, 3), 51);
    });

    it("ignores effects whose active round has not begun", () => {
        const statuses = [
            { name: "Lag", percent: 50, activeRound: 4 },
            { name: "Overclock", percent: 50, activeRound: 5 },
        ];
        assert.equal(adjustedCombatApCost(statuses, 40, 3), 40);
        assert.equal(adjustedCombatApCost(statuses, 40, 4), 50);
    });

    it("never lets Overclock make an action free", () => {
        const overclocked = [{ name: "Overclock", percent: 30 }];
        assert.equal(adjustedCombatApCost(overclocked, 10, 1), 1);
        assert.equal(adjustedCombatApCost(overclocked, 5, 1), 1);
    });

    it("switches a refreshed status from its retiring copy to its pending replacement at the exact boundary", () => {
        const retiring = { name: "Lag", percent: 50, rounds: 2, activeRound: 1, inactiveRound: 4 };
        const replacement = { name: "Lag", percent: 10, rounds: 2, activeRound: 4 };
        const statuses = [retiring, replacement];

        assert.deepEqual(activeCombatDisplayStatuses(statuses, 3), [retiring]);
        assert.deepEqual(partitionCombatDisplayStatuses(statuses, 3), {
            active: [retiring],
            pending: [replacement],
            retired: [],
        });
        assert.deepEqual(activeCombatDisplayStatuses(statuses, 4), [replacement]);
        assert.deepEqual(partitionCombatDisplayStatuses(statuses, 4), {
            active: [replacement],
            pending: [],
            retired: [retiring],
        });
        // Ordinary PvP must read the replacement, not the earlier retiring copy.
        // Both carry the flat +10, so the assertion is that Lag is STILL seen at
        // round 4 (the retiring copy alone would have expired).
        assert.equal(adjustedPvpCombatApCost(statuses, 40, 4), 50);
    });

    it("filters tempo tags by active round before applying the flat swing", () => {
        const statuses = [
            { name: "Lag", percent: 90, activeRound: 5 },
            { name: "Lag", percent: 50, activeRound: 2 },
            { name: "Lag", percent: 10, activeRound: 1 },
            { name: "Overclock", percent: 20, activeRound: 2 },
            { name: "Overclock", percent: 80, activeRound: 1 },
        ];
        // Round 1: one Lag and one Overclock are live, so they cancel.
        assert.equal(adjustedPvpCombatApCost(statuses, 40, 1), 40);
        // Round 2 admits a second copy of each; the swing stays one-per-tag.
        assert.equal(adjustedPvpCombatApCost(statuses, 40, 2), 40);
        // Round 5 admits the last Lag with no Overclock left to offset it.
        assert.equal(adjustedPvpCombatApCost(statuses.filter((s) => s.name === "Lag"), 40, 5), 50);
    });

    it("gates paid actions on adjusted AP, resources, cooldown, seal, and action cap", () => {
        const statuses = [
            { name: "Lag", percent: 50, activeRound: 2 },
            { name: "Elemental Seal", activeRound: 2 },
        ];
        const blocked = combatActionAvailability({
            statuses,
            round: 2,
            apModifierMode: "first-active",
            baseAp: 40,
            availableAp: 49,
            chakraCost: 20,
            availableChakra: 19,
            staminaCost: 10,
            availableStamina: 9,
            cooldownRemaining: 1,
            element: "Fire",
            actionsThisTurn: 5,
            maxActions: 5,
        });
        assert.deepEqual(blocked, {
            apCost: 50,
            chakraCost: 20,
            staminaCost: 10,
            sealed: true,
            onCooldown: true,
            actionLimitReached: true,
            affordable: false,
        });

        const nonBasic = combatActionAvailability({
            statuses,
            round: 2,
            apModifierMode: "first-active",
            baseAp: 40,
            availableAp: 50,
            chakraCost: 20,
            availableChakra: 20,
            staminaCost: 10,
            availableStamina: 10,
            element: "Yin",
            actionsThisTurn: 4,
            maxActions: 5,
        });
        assert.equal(nonBasic.sealed, false);
        assert.equal(nonBasic.affordable, true);
    });

    it("seals only the same five basic elements as the canonical resolver", () => {
        const seal = [{ name: "Elemental Seal", activeRound: 2 }];
        assert.equal(isElementallySealedForDisplay(seal, "Fire", 1), false);
        assert.equal(isElementallySealedForDisplay(seal, "Fire", 2), true);
        assert.equal(isElementallySealedForDisplay(seal, "Yin", 2), false);
        assert.equal(isElementallySealedForDisplay(seal, "None", 2), false);
        assert.equal(isElementallySealedForDisplay([{ ...seal[0], inactiveRound: 3 }], "Fire", 3), false);
    });

    it("exposes only active, server-authored Tower grid barriers as blocked tiles", () => {
        const statuses = [
            { name: "Barrier", source: "tower-grid:wall", amount: 7, rounds: 2, activeRound: 3 },
            { name: "Barrier", source: "jutsu:guard", amount: 8, rounds: 2, activeRound: 1 },
            { name: "Barrier", source: "tower-grid:future", amount: 9, rounds: 2, activeRound: 4 },
            { name: "Barrier", source: "tower-grid:expired", amount: 10, rounds: 0, activeRound: 1 },
            { name: "Barrier", source: "tower-grid:retired", amount: 11, rounds: 2, activeRound: 1, inactiveRound: 3 },
        ];
        assert.deepEqual([...activeBarrierTilesForDisplay(statuses, 3, 120, "tower-grid:")], [7]);
    });

    it("does not render deferred PvP ward effects before their active round", () => {
        const fighter = {
            shield: 0,
            statuses: [
                { name: "Barrier", rounds: 2, activeRound: 4 },
                { name: "Reflect", rounds: 2, activeRound: 4 },
                { name: "Absorb", rounds: 2, activeRound: 4 },
            ],
        };
        assert.equal(pvpCombatWardKey(fighter, 3), null);
        assert.equal(pvpCombatWardKey(fighter, 4), "shield");
        assert.equal(pvpCombatWardKey({ ...fighter, statuses: fighter.statuses.slice(1) }, 4), "reflect");
        assert.equal(pvpCombatWardKey({ ...fighter, statuses: fighter.statuses.slice(2) }, 4), "absorb");
        assert.equal(pvpCombatWardKey({ ...fighter, shield: 250 }, 3), "shield");
    });

    it("does not render a retired PvP ward at or after its inactive round", () => {
        const retiring = {
            shield: 0,
            statuses: [{ name: "Reflect", rounds: 2, activeRound: 1, inactiveRound: 4 }],
        };
        assert.equal(pvpCombatWardKey(retiring, 3), "reflect");
        assert.equal(pvpCombatWardKey(retiring, 4), null);
    });

    it("presents representative canonical rejection codes as player-facing copy", () => {
        assert.equal(combatRejectionMessage("no-chakra"), "You do not have enough chakra.");
        assert.equal(combatRejectionMessage("elementally-sealed"), "An Elemental Seal prevents that technique.");
        assert.equal(combatRejectionMessage("Network request timed out."), "Network request timed out.");
        assert.equal(combatRejectionMessage("new-machine-code"), "That command could not be completed. Choose another highlighted target.");
    });

    it("keeps a closed player-facing presenter for every emitted Solo and Tower reason", () => {
        const canonicalReasons = [
            "actor-defeated", "already-summoned", "bad-tile", "blocked", "cannot-act", "cannot-forfeit",
            "companion-cannot-summon", "down", "duplicate-move-token", "elementally-sealed", "enemy-cannot-summon",
            "friendly-fire", "invalid-action-type", "invalid-expected-version", "invalid-move", "invalid-move-token",
            "invalid-target", "match-not-found", "member-busy", "move-token-conflict", "no-ammo", "no-chakra",
            "no-companion", "no-item", "no-jutsu", "no-space", "no-stamina", "no-target", "no-weapon",
            "not-a-member", "not-adjacent", "not-your-turn", "objective-locked", "occupied", "on-cooldown",
            "out-of-ammo", "out-of-item", "out-of-range", "rejected", "retreat-sealed", "scroll-spent", "session-done",
            "session-not-active", "stale-version", "turn-expired", "unknown-action",
        ];
        assert.deepEqual([...COMBAT_REJECTION_CODES], canonicalReasons);
        for (const reason of canonicalReasons) {
            assert.notEqual(
                combatRejectionMessage(reason),
                "That command could not be completed. Choose another highlighted target.",
                reason,
            );
        }
        assert.match(combatRejectionMessage("cannot-act"), /AP cost, cooldown, and your remaining actions/);
    });
});
