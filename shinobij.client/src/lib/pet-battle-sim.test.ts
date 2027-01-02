import { test } from "node:test";
import assert from "node:assert/strict";
import type { Pet, PetJutsu } from "../types/pet";
import { pickBestPartyOrder, runPetArenaBattle, runPetArenaParty, scorePetMatchup } from "./pet-battle-sim";

/*
 * Regression coverage for the deterministic pet-battle engine — the ranked
 * source of truth, which previously had NO test file at all.
 *
 * These lock in the engine invariants that the three correctness fixes touched:
 *   • burn now subtracts 2 ATK instead of erasing the buff,
 *   • a movement-locked pet no longer breaks its root in finisher mode,
 *   • 2v2 lifesteal heals from the post-hit attacker (no thorns-revive).
 * Rather than assert internal state (the engine exposes none), we guard the
 * higher-level properties those bugs would have broken: determinism (same seed
 * → byte-identical battle, required for ranked replays), numeric safety (no
 * NaN/Infinity leaking into a reported result), and clean termination.
 */

const J = (over: Partial<PetJutsu> & Pick<PetJutsu, "name" | "kind">): PetJutsu => ({
    power: 90, cooldown: 0, currentCooldown: 0, ...over,
});

function makePet(over: Partial<Pet> = {}): Pet {
    return {
        id: "pet",
        name: "Tester",
        rarity: "rare",
        level: 25,
        xp: 0,
        maxLevel: 50,
        hp: 900,
        attack: 130,
        defense: 70,
        speed: 95,
        unlockedForPve: true,
        element: "Fire",
        trait: "Aggressive",
        moveRange: 2,
        jutsus: [
            J({ name: "Strike", kind: "damage", power: 110 }),
            J({ name: "Ember", kind: "burn", power: 80, cooldown: 3, rounds: 2 }),
            J({ name: "Siphon", kind: "lifesteal", power: 95, cooldown: 4 }),
        ],
        ...over,
    };
}

// Recursively assert every number anywhere in a battle result is finite — no
// NaN / Infinity may reach a reported HP, frame, or summary value.
function assertAllNumbersFinite(value: unknown, path = "result"): void {
    if (typeof value === "number") {
        assert.ok(Number.isFinite(value), `non-finite number at ${path}: ${String(value)}`);
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((v, i) => assertAllNumbersFinite(v, `${path}[${i}]`));
        return;
    }
    if (value && typeof value === "object") {
        for (const [k, v] of Object.entries(value)) assertAllNumbersFinite(v, `${path}.${k}`);
    }
}

const SEEDS = [1, 7, 12345, 98765, 2024];

// ── 1v1 ───────────────────────────────────────────────────────────────────

test("1v1 is deterministic — same seed yields a byte-identical battle", () => {
    for (const seed of SEEDS) {
        const a = runPetArenaBattle(
            makePet({ id: "a", name: "Aka", element: "Fire" }),
            makePet({ id: "b", name: "Boku", element: "Wind", trait: "Swift" }),
            "Boku", seed,
        );
        const b = runPetArenaBattle(
            makePet({ id: "a", name: "Aka", element: "Fire" }),
            makePet({ id: "b", name: "Boku", element: "Wind", trait: "Swift" }),
            "Boku", seed,
        );
        assert.deepEqual(a, b, `seed ${seed} diverged between identical runs`);
    }
});

test("1v1 produces a valid, numerically-safe result for every seed", () => {
    for (const seed of SEEDS) {
        const r = runPetArenaBattle(makePet({ id: "a" }), makePet({ id: "b", element: "Water" }), "Foe", seed);
        assert.ok(["win", "loss", "draw"].includes(r.result), `unexpected result "${r.result}"`);
        assertAllNumbersFinite(r, `1v1.seed${seed}`);
    }
});

test("1v1 survives degenerate pets (no jutsus, 0 speed, missing hp)", () => {
    const broken = makePet({ id: "x", jutsus: [], speed: 0, hp: undefined as unknown as number });
    const ok = makePet({ id: "y" });
    assert.doesNotThrow(() => {
        const r = runPetArenaBattle(broken, ok, "Foe", 42);
        assert.ok(["win", "loss", "draw"].includes(r.result));
        assertAllNumbersFinite(r, "degenerate");
    });
});

// ── accuracy / miss-chance (flag-gated, default off) ───────────────────────

test("accuracy off never makes a move miss; the default is the ON constant in every environment", () => {
    let off = 0;
    for (let seed = 1; seed <= 40; seed++) {
        const r = runPetArenaBattle(makePet({ id: "a" }), makePet({ id: "b", element: "Water" }), "Foe", seed, 1, 1, false, false);
        if (r.logs.some(l => /misses/.test(l))) off++;
        // The default (no arg) is the PET_ACCURACY_DEFAULT constant — identical in
        // Node and the browser (no localStorage read), so a server replay and the
        // client render of one seed can never disagree.
        const d = runPetArenaBattle(makePet({ id: "a" }), makePet({ id: "b", element: "Water" }), "Foe", seed);
        const on = runPetArenaBattle(makePet({ id: "a" }), makePet({ id: "b", element: "Water" }), "Foe", seed, 1, 1, false, true);
        assert.deepEqual(d, on, `seed ${seed}: the default path must equal explicit accuracy=true`);
    }
    assert.equal(off, 0, "moves must never miss while the accuracy flag is off");
});

test("accuracy on makes some moves miss, and stays deterministic", () => {
    let withMiss = 0;
    for (let seed = 1; seed <= 40; seed++) {
        const r = runPetArenaBattle(makePet({ id: "a" }), makePet({ id: "b", element: "Water" }), "Foe", seed, 1, 1, false, true);
        if (r.logs.some(l => /misses/.test(l))) withMiss++;
        assertAllNumbersFinite(r, `acc-on.seed${seed}`);
    }
    assert.ok(withMiss > 0, "with accuracy on, some 85–95% moves should miss across 40 seeds");
    // Determinism is load-bearing for ranked replays — same seed → identical.
    const a = runPetArenaBattle(makePet({ id: "a" }), makePet({ id: "b" }), "Foe", 12345, 1, 1, false, true);
    const b = runPetArenaBattle(makePet({ id: "a" }), makePet({ id: "b" }), "Foe", 12345, 1, 1, false, true);
    assert.deepEqual(a, b, "accuracy-on battles must be deterministic");
});

// ── 2v2 ───────────────────────────────────────────────────────────────────

test("2v2 party is deterministic and numerically safe", () => {
    const mkParty = () => [
        makePet({ id: "l", name: "Lead", element: "Fire" }),
        makePet({
            id: "r", name: "Res", element: "Earth",
            jutsus: [J({ name: "Mend", kind: "heal", power: 60, cooldown: 3 }), J({ name: "Bite", kind: "lifesteal", power: 80 })],
        }),
    ] as [Pet, Pet];
    const mkEnemy = () => [
        makePet({ id: "el", name: "Foe1", element: "Wind", trait: "Swift" }),
        makePet({ id: "er", name: "Foe2", element: "Water", trait: "Guardian" }),
    ] as [Pet, Pet];

    for (const seed of SEEDS) {
        const a = runPetArenaParty(mkParty(), mkEnemy(), "Foe", seed);
        const b = runPetArenaParty(mkParty(), mkEnemy(), "Foe", seed);
        assert.deepEqual(a, b, `2v2 seed ${seed} diverged`);
        assert.ok(["win", "loss", "draw"].includes(a.result), `unexpected 2v2 result "${a.result}"`);
        assertAllNumbersFinite(a, `2v2.seed${seed}`);
    }
});

test("a two-pet invitation puts the elemental counter in each slot for all 20 distinct orders", () => {
    const beats = { Fire: "Wind", Wind: "Lightning", Lightning: "Earth", Earth: "Water", Water: "Fire" } as const;
    const elements = Object.keys(beats) as Array<keyof typeof beats>;
    const roster = elements.map(element => makePet({ id: "mine-" + element, element, trait: "Loyal" }));
    const before = structuredClone(roster);
    for (const first of elements) for (const second of elements) {
        if (first === second) continue;
        const opposing: [Pet, Pet] = [
            makePet({ id: "opposing-lead", element: beats[first], trait: "Loyal" }),
            makePet({ id: "opposing-reserve", element: beats[second], trait: "Loyal" }),
        ];
        const chosen = pickBestPartyOrder(roster, opposing);
        assert.deepEqual(chosen?.map(pet => pet.element), [first, second]);
        assert.deepEqual(pickBestPartyOrder([...roster].reverse(), opposing), chosen);
    }
    assert.deepEqual(roster, before);
});

test("an equal party preserves roster order, cannot duplicate a pet and can counter all four roles", () => {
    const unit = (id: string) => makePet({ id, trait: "Loyal", element: "None" });
    const opposing: [Pet, Pet] = [unit("east"), unit("west")];
    const a = unit("one"), b = unit("two"), c = unit("three");
    for (const pool of [[], [a], [a, { ...a }]]) assert.equal(pickBestPartyOrder(pool, opposing), null);
    assert.deepEqual(pickBestPartyOrder([c, b, a], opposing), [c, b]);
    assert.deepEqual(pickBestPartyOrder([a, { ...a }, b], opposing), [a, b]);
    const counters = [unit("role-0"), unit("role-1"), unit("role-2"), unit("role-3")];
    for (const [attacker, target] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
        const best = scorePetMatchup(counters[attacker], counters[target]);
        assert.ok(best > scorePetMatchup(counters[target], counters[target]));
        assert.ok(best > scorePetMatchup(counters[target], counters[attacker]));
    }
});

test("a trait that blocks a signature changes the matchup in both directions", () => {
    for (const [element, trait] of [
        ["Water", "Swift"], ["Wind", "Lucky"], ["Lightning", "Aggressive"],
        ["Water", "Fateweaver"], ["Wind", "Fateweaver"],
    ] as const) {
        const attack = makePet({ id: "caster", trait: "Loyal", element });
        const ordinary = makePet({ id: "guard", trait: "Loyal", element: "None" });
        const immune = { ...ordinary, trait };
        assert.ok(scorePetMatchup(attack, immune) < scorePetMatchup(attack, ordinary));
        assert.ok(scorePetMatchup(immune, attack) > scorePetMatchup(ordinary, attack));
    }
});
