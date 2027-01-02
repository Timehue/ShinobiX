import { test } from "node:test";
import assert from "node:assert/strict";
import { PET_RUSH_OUTLINE, PET_WINDUP_BOUNDS } from "../generated/pet-windup-bounds.ts";
import {
    PET_COMBAT_MODEL_IDS,
    STARTER_MODEL_ASSET_REVISION,
    hasPetCombatModel,
    petCloseupPresentationModel,
    petCombatModel,
    petVictoryArcHeight,
} from "./pet-3d-models.ts";
import { APPROVED_ROSTER_MODEL_IDS, ROSTER_MODEL_ASSET_REVISION, ROSTER_MODEL_PROFILES } from "./pet-3d-roster.ts";
import { PET_RIG_REPAIR_REVISIONS } from "./pet-proper-animation-assets";
import { PET_SHOWDOWN_ANIMATION_ASSET_REVISION } from "./pet-showdown-animation-assets.ts";

const pet = (id: string, evolutionStage?: 0 | 1 | 2, rarity: "standard" | "rare" | "legendary" = "standard") => ({ id, evolutionStage, rarity });

test("all painted faces and armor use their inked surface without a leaking inverted hull", () => {
    for (const id of [...PET_COMBAT_MODEL_IDS, ...APPROVED_ROSTER_MODEL_IDS]) {
        assert.equal(petCombatModel(pet(id))?.outlineScale, 1, id);
    }
    for (const element of ["fire", "water", "wind", "lightning", "earth"]) {
        for (const stage of [0, 1, 2] as const) {
            const saved = pet(`starter-${element}`, stage, (["standard", "rare", "legendary"] as const)[stage]);
            const config = petCloseupPresentationModel(saved);
            assert.equal(config?.visualId, saved.id + ["", "-r", "-l"][stage]);
            assert.equal(config?.outlineScale, 1, config?.visualId);
        }
    }
});

test("all five base starter forms have an approved combat model", () => {
    assert.equal(PET_COMBAT_MODEL_IDS.length, 15);
    for (const element of ["fire", "water", "wind", "lightning", "earth"]) {
        const base = petCombatModel(pet(`starter-${element}`, 0));
        const rare = petCombatModel(pet(`starter-${element}`, 1, "rare"));
        assert.equal(base?.url, `/pet-models/starter-${element}.glb?v=${PET_RIG_REPAIR_REVISIONS[`starter-${element}`] ?? STARTER_MODEL_ASSET_REVISION}`);
        assert.ok((base?.targetHeight ?? Infinity) < (rare?.targetHeight ?? 0));
    }
});

test("each evolution fills more space at Arena scale, including during the approach", () => {
    for (const element of ["fire", "water", "wind", "lightning", "earth"]) {
        const stages = ([0, 1, 2] as const).map(stage => {
            const saved = pet(`starter-${element}`, stage, (["standard", "rare", "legendary"] as const)[stage]);
            const config = petCombatModel(saved);
            assert.ok(config);
            const [height, radius] = PET_WINDUP_BOUNDS[config.visualId];
            const [, , , , crest, reach] = PET_RUSH_OUTLINE[config.visualId];
            return { id: config.visualId, height, radius, crest, reach };
        });
        for (const [i, next] of stages.slice(1).entries()) {
            for (const key of ["height", "radius", "crest", "reach"] as const) {
                assert.ok(next[key] >= stages[i][key] * 1.05, `${next.id} should grow in ${key}`);
            }
        }
    }
});

test("Pebble Tortoise owns a distinct asset in close-ups and combat", () => {
    const pebble = petCombatModel({ ...pet("starter-earth", 0), name: "Pebble Tortoise" });
    const stone = petCombatModel({ ...pet("standard-5"), name: "Stone Turtle" });
    assert.equal(pebble?.visualId, "starter-earth");
    assert.notEqual(pebble?.url.split("?")[0], stone?.url.split("?")[0]);
    assert.equal(petCloseupPresentationModel(pet("starter-earth", 0))?.visualId, "starter-earth");
    assert.equal(pebble?.profile, "heavy");
    assert.equal(pebble?.targetHeight, 1.95, "Pebble retains its starter scale");
});

test("all ten evolved starter forms have a combat model", () => {
    for (const element of ["fire", "water", "wind", "lightning", "earth"]) {
        const rare = petCombatModel(pet(`starter-${element}`, 1, "rare"));
        const legendary = petCombatModel(pet(`starter-${element}`, 2, "legendary"));
        if (element === "fire" || element === "lightning") {
            assert.equal(rare?.url, `/pet-models/starter-${element}-r.glb?v=${PET_RIG_REPAIR_REVISIONS[`starter-${element}-r`] ?? STARTER_MODEL_ASSET_REVISION}`);
            assert.equal(legendary?.url, `/pet-models/showdown-v2/starter-${element}-l.glb?v=${PET_RIG_REPAIR_REVISIONS[`starter-${element}-l`] ?? PET_SHOWDOWN_ANIMATION_ASSET_REVISION}`);
        } else if (element === "water") {
            assert.equal(rare?.url, `/pet-models/starter-water-r.glb?v=${PET_RIG_REPAIR_REVISIONS['starter-water-r'] ?? STARTER_MODEL_ASSET_REVISION}`);
            assert.equal(legendary?.url, `/pet-models/starter-water-l.glb?v=${PET_RIG_REPAIR_REVISIONS['starter-water-l'] ?? STARTER_MODEL_ASSET_REVISION}`);
        } else {
            assert.equal(rare?.url, `/pet-models/starter-${element}-r.glb?v=${PET_RIG_REPAIR_REVISIONS[`starter-${element}-r`] ?? STARTER_MODEL_ASSET_REVISION}`);
            assert.equal(legendary?.url, `/pet-models/starter-${element}-l.glb?v=${PET_RIG_REPAIR_REVISIONS[`starter-${element}-l`] ?? STARTER_MODEL_ASSET_REVISION}`);
        }
        assert.ok((legendary?.targetHeight ?? 0) > (rare?.targetHeight ?? 0));
    }
});

test("the four-pet Showdown lineup resolves to its species-authored animation assets", () => {
    assert.equal(
        petCombatModel({ ...pet("rare-1", undefined, "rare"), name: "Frost Hare" })?.url,
        `/pet-models/showdown-v2/rare-1.glb?v=${PET_RIG_REPAIR_REVISIONS["rare-1"] ?? PET_SHOWDOWN_ANIMATION_ASSET_REVISION}`,
    );
    assert.equal(
        petCombatModel({ ...pet("standard-7"), name: "Ashen Crow" })?.url,
        `/pet-models/showdown-v2/standard-7.glb?v=${PET_RIG_REPAIR_REVISIONS["standard-7"] ?? PET_SHOWDOWN_ANIMATION_ASSET_REVISION}`,
    );
});

test("Showdown models carry their visually certified forward-axis correction", () => {
    const frostHare = petCombatModel({ ...pet("rare-1", undefined, "rare"), name: "Frost Hare" });
    const ashenCrow = petCombatModel({ ...pet("standard-7"), name: "Ashen Crow" });
    const infernoFenrir = petCombatModel({ ...pet("starter-fire", 2, "legendary"), name: "Inferno Fenrir" });
    const raijinHound = petCombatModel({ ...pet("starter-lightning", 2, "legendary"), name: "Raijin Hound" });
    assert.equal(frostHare?.yawOffset, 0);
    assert.equal(ashenCrow?.yawOffset, 0);
    assert.equal(infernoFenrir?.yawOffset, 0);
    assert.equal(raijinHound?.yawOffset, 0, "Raijin's replacement sculpt faces local +Z like the other quadrupeds");
});

test("unrelated unmodeled pets keep the safe standee fallback", () => {
    assert.equal(hasPetCombatModel(pet("unmodeled-event-pet")), false);
});

test("malformed legacy identities fall back instead of crashing model resolution", () => {
    assert.doesNotThrow(() => petCombatModel({ id: undefined as never, name: "Dopey Companion", rarity: "standard" }));
    assert.equal(petCombatModel({ id: undefined as never, name: "Dopey Companion", rarity: "standard" }), null);
    assert.equal(
        petCombatModel({ id: undefined as never, templateId: "rare-9", name: "Bristle Boar", rarity: "rare" })?.visualId,
        "rare-9",
    );
});

test("all built-in Coliseum AI opponents resolve to approved roster models", () => {
    for (const [alias, id] of [
        ["generic-ai-pet-sparrow", "standard-39"],
        ["generic-ai-pet-guardhound", "mythic-4"],
        ["generic-ai-pet-emberlynx", "rare-29"],
    ]) {
        const model = petCombatModel(pet(alias));
        assert.equal(model?.visualId, id);
        assert.equal(model?.url, petCombatModel(pet(id))?.url);
        assert.ok(APPROVED_ROSTER_MODEL_IDS.has(id));
    }
});

test("all 146 approved roster models have a certified motion family", () => {
    assert.equal(APPROVED_ROSTER_MODEL_IDS.size, 146);
    assert.equal(Object.keys(ROSTER_MODEL_PROFILES).length, 146);
    for (const id of APPROVED_ROSTER_MODEL_IDS) {
        const profile = ROSTER_MODEL_PROFILES[id];
        assert.ok(profile, `${id} is missing a combat motion profile`);
        assert.equal(petCombatModel({ id, name: id })?.profile, profile);
    }
});

test("breeding-exclusive Mythics keep their own combat identity and model", () => {
    for (const id of ["mythic-10", "mythic-11", "mythic-12", "mythic-13", "mythic-14", "mythic-15"]) {
        const model = petCombatModel({ id, name: id });
        assert.equal(model?.visualId, id);
        assert.equal(model?.url, `/pet-models/roster/${id}.glb?v=${PET_RIG_REPAIR_REVISIONS[id] ?? ROSTER_MODEL_ASSET_REVISION}`);
    }
});

test("hatched owned-instance ids resolve their breeding Mythic template model", () => {
    for (const id of ["mythic-10", "mythic-11", "mythic-12", "mythic-13", "mythic-14", "mythic-15"]) {
        const owned = petCombatModel({
            id: `${id}:550e8400-e29b-41d4-a716-446655440000`,
            templateId: id,
            name: `Owned ${id}`,
            rarity: "mythic",
        });
        assert.equal(owned?.visualId, id);
        assert.equal(owned?.url, `/pet-models/roster/${id}.glb?v=${PET_RIG_REPAIR_REVISIONS[id] ?? ROSTER_MODEL_ASSET_REVISION}`);
    }
});

test("legacy owned-instance ids recover the roster template from their safe prefix", () => {
    const model = petCombatModel({
        id: "mythic-13:550e8400-e29b-41d4-a716-446655440000",
        name: "Legacy Thunderbloom Kirin",
        rarity: "mythic",
    });
    assert.equal(model?.visualId, "mythic-13");
    assert.equal(model?.url, `/pet-models/roster/mythic-13.glb?v=${PET_RIG_REPAIR_REVISIONS['mythic-13'] ?? ROSTER_MODEL_ASSET_REVISION}`);
});

test("timestamped encounter clones retain their canonical combat model", () => {
    assert.equal(petCombatModel(pet("mythic-7-1784319745000"))?.url, `/pet-models/roster/mythic-7.glb?v=${PET_RIG_REPAIR_REVISIONS['mythic-7'] ?? ROSTER_MODEL_ASSET_REVISION}`);
});

test("legacy evolved saves infer the model from rarity", () => {
    assert.equal(petCombatModel(pet("starter-water", undefined, "rare"))?.url, `/pet-models/starter-water-r.glb?v=${PET_RIG_REPAIR_REVISIONS['starter-water-r'] ?? STARTER_MODEL_ASSET_REVISION}`);
    assert.equal(petCombatModel(pet("starter-water", undefined, "legendary"))?.url, `/pet-models/starter-water-l.glb?v=${PET_RIG_REPAIR_REVISIONS['starter-water-l'] ?? STARTER_MODEL_ASSET_REVISION}`);
});

test("close-up presentation keeps every stage of the painted Wind family", () => {
    assert.equal(petCloseupPresentationModel(pet("starter-wind", 0))?.visualId, "starter-wind");
    assert.equal(petCloseupPresentationModel(pet("starter-wind", 1, "rare"))?.visualId, "starter-wind-r");
    assert.equal(petCloseupPresentationModel(pet("starter-wind", 2, "legendary"))?.visualId, "starter-wind-l");
    assert.equal(petCloseupPresentationModel(pet("starter-fire", 0))?.visualId, "starter-fire");
});

test("every anatomy family gets a grounded, size-capped victory beat", () => {
    const heights = {
        quadruped: petVictoryArcHeight(2, "quadruped", false),
        biped: petVictoryArcHeight(2, "biped", false),
        avian: petVictoryArcHeight(2, "avian", false),
        serpentine: petVictoryArcHeight(2, "serpentine", false),
        heavy: petVictoryArcHeight(2, "heavy", false),
        aquatic: petVictoryArcHeight(2, "serpentine", true),
    };
    for (const height of Object.values(heights)) {
        assert.ok(height > 0);
        assert.ok(height <= 0.12);
    }
    assert.ok(heights.avian < heights.quadruped);
    assert.ok(heights.serpentine < heights.biped);
    assert.ok(heights.heavy < heights.quadruped);
    assert.equal(petVictoryArcHeight(20, "quadruped", false), 0.12);
});

test("all 161 production combat models inherit the grounded victory envelope", () => {
    const ids = [...PET_COMBAT_MODEL_IDS, ...APPROVED_ROSTER_MODEL_IDS];
    assert.equal(ids.length, 161);
    for (const id of ids) {
        const config = petCombatModel({ id, name: id });
        assert.ok(config, `${id} is missing its production model config`);
        const height = petVictoryArcHeight(config.targetHeight, config.profile, false);
        assert.ok(height > 0 && height <= 0.12, `${id} has an unsafe victory lift of ${height}`);
    }
});
