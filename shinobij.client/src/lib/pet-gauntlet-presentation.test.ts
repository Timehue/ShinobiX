import assert from "node:assert/strict";
import test from "node:test";
import { resolveCombatBodyYaw } from "./pet-combat-performance";
import { buyOffer, rerollShop, startGauntletRun } from "./pet-gauntlet";
import { gauntletRecruitReserve, gauntletGoodsLimit, gauntletResultTitle, gauntletPetPresentationKey, gauntletTeamFacing, resolveGauntletBoardQuality } from "./pet-gauntlet-presentation";
import { PET_VISUAL_QUALITY_PRESETS } from "./pet-visual-quality";

test("both Gauntlet teams face through the centre line", () => {
    assert.deepEqual(gauntletTeamFacing("player"), [0, -1]);
    assert.deepEqual(gauntletTeamFacing("enemy"), [0, 1]);

    for (const yawOffset of [0, Math.PI, -Math.PI / 2]) {
        const player = gauntletTeamFacing("player");
        const enemy = gauntletTeamFacing("enemy");
        const playerYaw = resolveCombatBodyYaw(player[0], player[1], yawOffset);
        const enemyYaw = resolveCombatBodyYaw(enemy[0], enemy[1], yawOffset);
        const separation = Math.abs(Math.atan2(Math.sin(playerYaw - enemyYaw), Math.cos(playerYaw - enemyYaw)));
        assert.ok(Math.abs(separation - Math.PI) < 1e-9, `yaw correction ${yawOffset} must preserve opposite team facing`);
    }
});

test("presentation identity survives malformed legacy pet records", () => {
    assert.equal(gauntletPetPresentationKey({ id: "standard-41", name: "Bolt Mouse" }), "standard-41");
    assert.equal(gauntletPetPresentationKey({ id: null, templateId: "rare-9", name: "Bristle Boar" }), "rare-9");
    assert.equal(gauntletPetPresentationKey({ id: undefined, name: " Dopey Companion " }), "Dopey Companion");
    assert.equal(gauntletPetPresentationKey({ id: null, name: null }), "unknown-pet");
});

test("model-heavy mobile Gauntlet rounds use the crash-resistant preset", () => {
    assert.equal(resolveGauntletBoardQuality(PET_VISUAL_QUALITY_PRESETS.high, 6, 430, 8).id, "low");
    assert.equal(resolveGauntletBoardQuality(PET_VISUAL_QUALITY_PRESETS.medium, 8, 1280, 4).id, "low");
    assert.equal(resolveGauntletBoardQuality(PET_VISUAL_QUALITY_PRESETS.high, 5, 430, 4).id, "high");
    assert.equal(resolveGauntletBoardQuality(PET_VISUAL_QUALITY_PRESETS.medium, 8, 1280, 8).id, "medium");
});

test("Rare Goods follow account claims independently of the daily Ryo limit", () => {
    const character = { petGauntletPremiumDate: "2026-12-26", petGauntletFateClaimed: true };
    const endOfDay = new Date("2026-12-26T23:59:59.999Z");
    assert.equal(gauntletGoodsLimit(character, "fateShard", true, endOfDay), "Claimed today");
    assert.equal(gauntletGoodsLimit(character, "boneCharm", true, endOfDay), null);
    assert.equal(gauntletGoodsLimit({ ...character, petGauntletBoneClaimed: true }, "boneCharm", true, endOfDay), "Claimed today");
    assert.equal(gauntletGoodsLimit(character, "fateShard", true, new Date("2026-12-27T00:00:00Z")), null);
    assert.equal(gauntletGoodsLimit({}, "fateShard", false, endOfDay), "Practice");
    assert.equal(gauntletGoodsLimit(character, "boneCharm", false, endOfDay), "Practice");
});

test("surviving the final opponent without the last win does not advertise a full clear", () => {
    const final = { status: "won", roundsCleared: 9, maxRounds: 10 } as const;
    assert.equal(gauntletResultTitle(final), "Gauntlet Survived");
    assert.equal(gauntletResultTitle({ ...final, roundsCleared: 10 }), "Gauntlet Cleared!");
    assert.equal(gauntletResultTitle({ ...final, status: "lost" }), "Run Over");
});
test("a first draft always has an affordable recruit after spending optional Valor", () => {
    for (let seed = 0; seed < 25; seed++) {
        let run = startGauntletRun(seed);
        while (run.valor > gauntletRecruitReserve(run)) run = rerollShop(run);
        const recruit = run.shop.findIndex(offer => offer.cost <= run.valor);
        assert.ok(recruit >= 0);
        assert.equal(gauntletRecruitReserve(run), run.valor);
        assert.equal(gauntletRecruitReserve(buyOffer(run, recruit)), 0);
    }
});
