import assert from "node:assert/strict";
import test from "node:test";
import { LEGACY_DEFS } from "../api/_legacy-defs.js";
import { RESOURCE_ACTIVITY_INFO } from "../shared/resource-gathering.js";
import { legacyTrialActivities, trialObjectivesFor } from "../api/_legacy-core.js";
import { legacyTrialHint } from "../shinobij.client/src/lib/legacy-trial-guidance.js";

test("every active objective across both routes and all stages tells the player which activity to pursue", () => {
    const missing = new Set<string>();
    const fallback = legacyTrialHint("unknown-objective");
    for (const def of LEGACY_DEFS) {
        for (const kind of ["awaken", "bind", "prove", "mythic"] as const) {
            for (const route of [0, 1]) {
                for (const objective of trialObjectivesFor(def, kind, route)) {
                    const hint = legacyTrialHint(objective.stat);
                    if (!hint || hint === fallback) missing.add(objective.stat);
                }
            }
        }
    }
    assert.deepEqual([...missing], []);
});

test("Legacy hints distinguish credited fights, defending, raids and war operations", () => {
    assert.match(legacyTrialHint("pveKills"), /combat mission/i);
    assert.match(legacyTrialHint("pveKills"), /practice/i);
    assert.match(legacyTrialHint("rankedWins"), /ranked/i);
    assert.match(legacyTrialHint("petDuelWins"), /ranked.*rewarded.*daily.*sparring/i);
    assert.match(legacyTrialHint("villageDonations"), /items.*ryo value.*limit/i);
    assert.match(legacyTrialHint("sameRankWins"), /level band/i);
    assert.match(legacyTrialHint("higherLevelWins"), /higher.*rating/i);
    assert.match(legacyTrialHint("warPvpKills"), /sector war/i);
    assert.match(legacyTrialHint("defensiveWins"), /defend/i);
    assert.match(legacyTrialHint("sectorDefenses"), /guard/i);
    assert.doesNotMatch(legacyTrialHint("raidsCompleted"), /war oper|sector war/i);
    assert.match(legacyTrialHint("warContribution"), /sector war/i);
});

test("Legacy previews name the same gathering skills, hunts, pet and card battles as active trials", () => {
    const gathering = Object.values(RESOURCE_ACTIVITY_INFO).map(info => info.skill);
    for (const name of gathering) assert.ok(legacyTrialHint("gatheringClaims").includes(name), name);
    const expected: Record<string, string[]> = {
        gatheringClaims: gathering,
        petDuelWins: ["pet battles"],
        huntCompletions: ["hunts"],
        cardClashWins: ["Chronicle Showdown"],
    };
    for (const def of LEGACY_DEFS) {
        const preview = legacyTrialActivities(def).join(", ");
        for (const variant of [0, 1]) {
            for (const { stat } of trialObjectivesFor(def, "mythic", variant)) {
                for (const word of expected[stat] ?? []) {
                    assert.ok(preview.includes(word), def.id + " is missing " + word);
                }
            }
        }
    }
});
