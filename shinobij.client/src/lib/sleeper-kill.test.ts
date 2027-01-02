import { test } from "node:test";
import assert from "node:assert/strict";
import type { Character } from "../types/character";
import { adoptSleeperReward, isRecentlyStruckDown, markStruckDown } from "./sleeper-kill";

function mirror(version?: number, active = "Miri", accept = true, returned = "Miri") {
    let current: Character | null = { name: active, ryo: 730, hp: 52, pvpShieldUntil: 900 } as Character;
    const saved = { name: returned, ryo: 500, hp: 88, honorSeals: 8, pvpShieldUntil: 0 } as Character;
    const seen: unknown[] = [];
    adoptSleeperReward({ ok: true, character: saved, _saveVersion: version }, {
        attackerName: "Miri",
        onServerVersion(value) { seen.push(value); return accept; },
        setCharacter(change) { current = typeof change === "function" ? change(current) : change; },
    });
    return { current, seen };
}

test("a knockout without a save write cannot rewind a newer local balance", () => {
    const { current, seen } = mirror();
    assert.deepEqual(seen, []);
    assert.equal(current.ryo, 730);
});

test("a delayed knockout cannot update a different or superseding character", () => {
    assert.equal(mirror(7, "Rin").current.ryo, 730);
    assert.equal(mirror(7, "Miri", false).current.ryo, 730);
    const wrong = mirror(7, "Miri", true, "Rin");
    assert.deepEqual(wrong.seen, []);
    assert.equal(wrong.current.ryo, 730);
});

test("the owner mirrors the committed balance and spent protection while keeping live HP", () => {
    const { current, seen } = mirror(7);
    assert.deepEqual(seen, [7]);
    assert.equal(current.ryo, 500);
    assert.equal(current.honorSeals, 8);
    assert.equal(Reflect.get(current, "pvpShieldUntil"), 0);
    assert.equal(current.hp, 52);
});

test("a relocated camper leaves the cached roster until a fresh camp can appear", (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    markStruckDown("Willow");
    t.mock.timers.tick(60_000);
    assert.equal(isRecentlyStruckDown("willow"), true);
    assert.equal(isRecentlyStruckDown("Reed"), false);
    t.mock.timers.tick(30_001);
    assert.equal(isRecentlyStruckDown("WILLOW"), false);
});
