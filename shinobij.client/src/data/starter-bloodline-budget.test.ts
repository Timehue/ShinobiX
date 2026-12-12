/*
 * The four starter bloodlines are B-rank kits built to the Bloodline Maker's own
 * rules (owner ruling 2026-12-10). A free starter must never out-spend, or fall
 * far short of, what a player can forge at B rank.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { starterSavedBloodlines } from "./jutsu";
import { bloodlinePoints, bloodlineTagPercentChoices, fixedMagnitudeBloodlineTags, jutsuCountForRank, pointBudgetForRank } from "../lib/jutsu-points";
import { binaryTags, bloodlineUniqueTags, normalizeTagName } from "../lib/tags";

describe("starter bloodlines are B-rank maker kits", () => {
    for (const bloodline of starterSavedBloodlines) {
        it(`${bloodline.name} spends exactly the B-rank budget with maker-legal tags`, () => {
            assert.equal(bloodline.rank, "B Rank");
            assert.equal(bloodline.jutsus.length, jutsuCountForRank("B Rank"));
            assert.equal(bloodlinePoints(bloodline.jutsus, "B Rank"), pointBudgetForRank("B Rank"));
            assert.equal(bloodline.totalPoints, pointBudgetForRank("B Rank"));

            const percentChoices = bloodlineTagPercentChoices("B Rank");
            const usedUnique = new Set<string>();
            for (const jutsu of bloodline.jutsus) {
                assert.ok(jutsu.tags.length <= (jutsu.ap === 40 ? 3 : 2), `${jutsu.id} carries too many tags`);
                for (const tag of jutsu.tags) {
                    const name = normalizeTagName(tag.name);
                    if (bloodlineUniqueTags.includes(name)) {
                        assert.ok(!usedUnique.has(name), `${bloodline.name} repeats the kit-unique tag ${name}`);
                        usedUnique.add(name);
                    }
                    const fixed = binaryTags.includes(name) || name === "Pierce"
                        || (fixedMagnitudeBloodlineTags as readonly string[]).includes(name);
                    if (fixed) continue;
                    // Poison keeps its combat value (the A/B ceiling, 12); the
                    // maker's own Poison choice is capped to the same 12 in combat.
                    if (name === "Poison") { assert.equal(tag.percent, 12); continue; }
                    assert.ok(percentChoices.includes(tag.percent), `${jutsu.id} ${name} ${tag.percent}% is not a B-rank maker value`);
                }
            }
        });
    }

    it("self-buff utilities target the user", () => {
        const byId = new Map(starterSavedBloodlines.flatMap((b) => b.jutsus).map((j) => [j.id, j]));
        assert.equal(byId.get("iron-fang-anvil-breath")?.target, "SELF");
        assert.equal(byId.get("shadow-lotus-black-petal-guard")?.target, "SELF");
    });
});
