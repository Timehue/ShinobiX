import assert from "node:assert/strict";
import { test } from "node:test";
import type { Character } from "../types/character";
import { needsPetIncubator, showsCircuitReturn } from "./signed-in-overlays";

test("the egg incubator stays active during incubation and across a pending reveal", () => {
    const session = { sessionId: "egg", incubationRemainingMs: 30 } as Character["petBreeding"];
    const delivered = { sessionId: "egg", petId: "fox", revealPending: false };
    assert.equal(needsPetIncubator({}), false);
    assert.equal(needsPetIncubator({ petBreeding: session }), true);
    assert.equal(needsPetIncubator({ petBreeding: null, petBreedingHatchReceipts: [delivered] }), false);
    assert.equal(needsPetIncubator({
        petBreeding: null,
        petBreedingHatchReceipts: [delivered, { sessionId: "next", petId: "hare", revealPending: true }],
    }), true);
});

test("only supported activities need the return ribbon and its subscription", () => {
    for (const screen of ["shinobiTiles", "cardClashFreePlay", "petColiseum", "petArena", "battleArena"] as const) {
        assert.ok(showsCircuitReturn(screen), screen);
    }
    for (const screen of ["tavern", "profile", "dojoCircuit", "arena", "start"] as const) {
        assert.equal(showsCircuitReturn(screen), false, screen);
    }
});
