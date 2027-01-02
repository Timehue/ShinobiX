import assert from "node:assert/strict";
import { test } from "node:test";
import { starterJutsus } from "../data/jutsu";
import type { Jutsu, Stats } from "../types/combat";
import {
    calculateDamage, capWoundStacks, dotMitigationPVE, getOffenseStat, mergeCombatStatus,
    pvpPierceTrueDamage, tagPower, woundCapForRankPVE, type PvpStatusLike,
} from "./combat-math";

const stats: Stats = {
    strength: 150, speed: 180, willpower: 240, intelligence: 110,
    ninjutsuOffense: 360, taijutsuOffense: 180, bukijutsuOffense: 180, genjutsuOffense: 180,
    ninjutsuDefense: 360, taijutsuDefense: 180, bukijutsuDefense: 180, genjutsuDefense: 180,
};
const strike: Jutsu = {
    ...starterJutsus[0], id: "training-strike", type: "Ninjutsu", effectPower: 30, ap: 60, tags: [], isUtility: false,
};
const generals = { name: "Increase Generals", percent: 20 };
const discipline = { name: "Increase Discipline", discipline: "Ninjutsu", percent: 40 };
const damage = (jutsu: Jutsu, statuses: PvpStatusLike[] = []) =>
    calculateDamage(jutsu, stats, stats, 10000, 1, 1, 1, 1, statuses, [], 20);

test("Pierce preview passes the base offense to the true damage calculation", () => {
    for (const type of ["Ninjutsu", "Any"] as const) {
        const jutsu = { ...strike, type, tags: [{ name: "Pierce", percent: 0 }] };
        const expected = pvpPierceTrueDamage(getOffenseStat(stats, type), jutsu.ap, 20);
        assert.ok(expected > 100 && expected < 900, "avoid the clamps hiding a bad input");
        for (const statuses of [[], [generals], [discipline], [generals, discipline]]) {
            assert.equal(damage(jutsu, statuses), expected);
        }
        assert.equal(damage({ ...jutsu, isUtility: true }, [generals]), 0);
    }
});

test("ordinary previews count matching bonuses and respect Bloodline Seal", () => {
    const base = damage(strike);
    assert.ok(damage(strike, [generals]) > base);
    assert.ok(damage(strike, [discipline]) > base);
    assert.equal(damage(strike, [generals, discipline, { name: "Bloodline Seal" }]), base);
    const adaptive = { ...strike, type: "Any" as const };
    assert.equal(damage(adaptive, [discipline]), damage(adaptive));
});

test("rank limits and the latest equally strong Wound survive a recast", () => {
    assert.deepEqual([undefined, "B Rank", "A Rank", " S Rank "].map(woundCapForRankPVE), [25, 30, 30, 35]);
    const first = { name: "Wound", amount: 30, cast: 1 };
    const other = { name: "Shield", amount: 150, cast: 2 };
    const strongest = { ...first, amount: 40, cast: 3 };
    const latest = { ...first, cast: 4 };
    const previous = [first, other, strongest];
    const next = mergeCombatStatus(previous, latest);
    assert.deepEqual(capWoundStacks(next), [other, strongest, latest]);
    assert.deepEqual(previous, [first, other, strongest]);
    const refreshed = { ...other, amount: 250, cast: 5 };
    assert.deepEqual(mergeCombatStatus(previous, refreshed), [first, strongest, refreshed]);
});

test("poison mitigation uses only defensive reductions and preserves the tag fallback", () => {
    assert.equal(dotMitigationPVE(0, [{ name: "Decrease Damage Given", percent: 25 }]), 1);
    const guard = { name: "Decrease Damage Taken", percent: 25 };
    assert.equal(dotMitigationPVE(0.25, [guard]), 0.75);
    assert.equal(dotMitigationPVE(0, [guard, guard]), 0.75);
    assert.equal(tagPower({ name: "Poison", percent: 15 }, 10), 15);
    assert.equal(tagPower({ name: "Poison", percent: 0 }, 10), 10);
});
