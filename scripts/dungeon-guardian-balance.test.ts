/**
 * Balance gate for the Elemental Relic Dungeon guardians
 * (docs/elemental-relic-dungeons-plan.md, Phase 3). Each guardian must stay
 * near the opponent its seal had before the dungeons took an element: the
 * Medium deck for the Card seal, and the Earth beast for the Pet seal.
 *
 * Both sims are deterministic for their seeds, so a red here comes from a
 * change to a deck, a beast, the card rules or the Showdown engine, never from
 * chance. Re-run the audits named below to see the numbers.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { guardianDeckComparison } from "./dungeon-guardian-deck-audit.js";
import { petGuardianComparison } from "./dungeon-pet-guardian-audit.js";

/** Points of starter-deck (or player) win rate a guardian may move from the old seal. */
export const DUNGEON_GUARDIAN_BANDS = { cardPerDeck: 12, cardMean: 6, petPerBeast: 8 } as const;

test("each Card guardian deck stays near the Medium deck (scripts/dungeon-guardian-deck-audit.ts 200)", () => {
    const [medium, ...guardians] = guardianDeckComparison(200, 1);
    let total = 0;
    for (const row of guardians) {
        assert.equal(row.stalled, 0, `${row.label}: duels must finish`);
        const change = row.starterWinPct - medium.starterWinPct;
        total += change;
        assert.ok(Math.abs(change) <= DUNGEON_GUARDIAN_BANDS.cardPerDeck,
            `${row.label}: the starter deck wins ${row.starterWinPct.toFixed(1)}% against ${medium.starterWinPct.toFixed(1)}% for the Medium deck`);
    }
    assert.ok(Math.abs(total / guardians.length) <= DUNGEON_GUARDIAN_BANDS.cardMean, `the guardians move the seal by ${(total / guardians.length).toFixed(1)} points on average`);
});

test("each Pet guardian stays near the old Earth beast and never one-shots (scripts/dungeon-pet-guardian-audit.ts)", () => {
    const [legacy, ...guardians] = petGuardianComparison();
    for (const row of [legacy, ...guardians]) {
        assert.equal(row.unfinished, 0, `${row.label}: battles must finish`);
        assert.equal(row.openingFullHealthKos, 0, `${row.label}: no opening hit may knock out a full-health pet`);
        assert.ok(row.openingHits > 0, row.label);
    }
    for (const row of guardians) {
        const change = row.playerWinPct - legacy.playerWinPct;
        assert.ok(Math.abs(change) <= DUNGEON_GUARDIAN_BANDS.petPerBeast,
            `${row.label}: players win ${row.playerWinPct.toFixed(1)}% against ${legacy.playerWinPct.toFixed(1)}% for the old beast`);
    }
});
