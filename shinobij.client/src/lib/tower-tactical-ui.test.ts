import assert from "node:assert/strict";
import test from "node:test";
import {
    buildTowerMilestoneReceipt,
    buildTowerThreatSummary,
    buildTowerTileLabel,
    clampTowerPan,
    clampTowerZoom,
    estimateTowerActionDamage,
    projectTowerClearScore,
    towerPreviewTargetInRange,
} from "./tower-tactical-ui";

test("self-cast previews accept the actor at zero distance while enemy casts use the enemy range set", () => {
    const enemyRangeIds = new Set(["near-enemy"]);
    assert.equal(towerPreviewTargetInRange("hunter", "hunter", enemyRangeIds, true), true);
    assert.equal(towerPreviewTargetInRange("far-enemy", "hunter", enemyRangeIds, false), false);
    assert.equal(towerPreviewTargetInRange("near-enemy", "hunter", enemyRangeIds, false), true);
});

test("story Tower milestone receipts are progression records, never wearable titles", () => {
    const receipt = buildTowerMilestoneReceipt("tower-floor-5");
    assert.equal(receipt, "Milestone recorded · Floor 5");
    assert.doesNotMatch(receipt, /title/i);
});

test("tower zoom stays between fit and the render ceiling", () => {
    assert.equal(clampTowerZoom(0.25), 1);
    assert.equal(clampTowerZoom(1.75), 1.75);
    assert.equal(clampTowerZoom(4), 2.5);
    assert.equal(clampTowerZoom(2, 1.4), 1.4);
});

test("tower pan reaches every overflow edge without losing the board", () => {
    assert.deepEqual(
        clampTowerPan({ x: 500, y: -500 }, { width: 320, height: 240 }, { width: 520, height: 440 }),
        { x: 100, y: -100 },
    );
    assert.deepEqual(
        clampTowerPan({ x: 50, y: -20 }, { width: 640, height: 480 }, { width: 520, height: 440 }),
        { x: 0, y: 0 },
    );
});

test("tower tile names combine position, occupant, terrain, danger, and legal action", () => {
    const label = buildTowerTileLabel({
        position: 13,
        width: 6,
        occupant: "Ash Warden",
        objective: true,
        danger: ["Boss strike at round end"],
        validAction: "Attack Ash Warden",
    });
    assert.match(label, /row 3, column 2/i);
    assert.match(label, /Occupied by Ash Warden/);
    assert.match(label, /Objective tile/);
    assert.match(label, /Danger: Boss strike at round end/);
    assert.match(label, /Available: Attack Ash Warden/);
});

test("threat summary orders immediate impacts before future gates", () => {
    assert.deepEqual(buildTowerThreatSummary({
        round: 7,
        strikeLabel: "Sovereign barrage",
        strikeTiles: 7,
        hazardTiles: 2,
        ringTiles: 6,
        reinforcementRound: 8,
        reinforcementCount: 3,
        nextBossPhase: 40,
        roundCap: 9,
    }), [
        "End of round 7: Sovereign barrage hits 7 tiles",
        "2 hazard tiles erupt at round end",
        "6 outer tiles are outside the safe ring",
        "3 reinforcements arrive in round 8",
        "Next boss phase at 40% HP",
        "2 rounds remain before the floor closes",
    ]);
});

test("Tower score projection mirrors speed, survival, no-death, and elite-route stakes", () => {
    const safe = projectTowerClearScore({
        floor: 6, round: 3, roundBudget: 8,
        squadHpRemaining: 9_000, squadHpMax: 10_000, deaths: 0,
    });
    const elite = projectTowerClearScore({
        floor: 6, round: 3, roundBudget: 8,
        squadHpRemaining: 9_000, squadHpMax: 10_000, deaths: 0, scoreMultiplier: 1.25,
    });
    assert.equal(safe.paceLabel, "5 rounds ahead of par");
    assert.equal(safe.noDeathBonusActive, true);
    assert.equal(elite.score, Math.round(safe.score * 1.25));
});

test("target forecast accounts for target shield before HP damage", () => {
    const stats = {
        strength: 100, speed: 100, intelligence: 100, willpower: 100,
        taijutsuOffense: 100, taijutsuDefense: 100,
    };
    const result = estimateTowerActionDamage({
        attacker: { hp: 1000, maxHp: 1000, character: { stats } },
        target: { hp: 1000, maxHp: 1000, shield: 150, character: { stats } },
        effectPower: 10,
        type: "Taijutsu",
        actionId: "basic-attack",
    });
    assert.ok(result.rawDamage > 150);
    assert.equal(result.shieldAbsorbed, 150);
    assert.equal(result.hpDamage, result.rawDamage - 150);
    const oversized = estimateTowerActionDamage({
        attacker: { hp: 1000, maxHp: 1000, character: { stats } },
        target: { hp: 80, maxHp: 80, shield: 9000, character: { stats } },
        effectPower: 10, type: "Taijutsu", actionId: "basic-attack",
    });
    assert.equal(oversized.shieldAbsorbed, 80, "the live shield cannot exceed maximum HP");
});

test('Raid Guard preview reduces direct hits before shields while Pierce retains its bypass', () => {
    const actor = { hp: 1000, maxHp: 1000, character: { level: 100, stats: { taijutsuOffense: 2000, strength: 1000 } } };
    const input = { attacker: actor, target: { ...actor, shield: 50 }, effectPower: 10, type: 'Taijutsu', actionId: 'basic-attack' };
    const plain = estimateTowerActionDamage(input), guarded = estimateTowerActionDamage({ ...input, bossIncomingMultiplier: .25 });
    assert.equal(guarded.rawDamage, Math.floor(plain.rawDamage * .25));
    assert.equal(guarded.hpDamage, Math.max(0, guarded.rawDamage - 50));
    assert.deepEqual(estimateTowerActionDamage({ ...input, pierce: true, bossIncomingMultiplier: .25 }), estimateTowerActionDamage({ ...input, pierce: true }));
});

test("weapon forecast resolves the swing at the rank's mastery cap, like the server", () => {
    // Weapon strength lives in the EP ladder (api/pvp/_item-catalog.ts), with no
    // per-swing multiplier. A weapon cannot be trained, so the server resolves a
    // swing at the highest mastery the wielder's rank allows, where a fully
    // trained jutsu of the same EP sits (api/pvp/_weapon-damage.test.ts).
    const stats = { strength: 100, intelligence: 100, bukijutsuOffense: 100, bukijutsuDefense: 100 };
    const mastery = [{ jutsuId: "genin-capped-jutsu", level: 20 }, { jutsuId: "maxed-jutsu", level: 50 }];
    const attackerAt = (level: number, offense = 100) => ({
        hp: 1000, maxHp: 1000,
        character: { level, stats: { ...stats, bukijutsuOffense: offense }, jutsuMastery: mastery },
    });
    const input = {
        target: { hp: 1000, maxHp: 1000, character: { stats } },
        effectPower: 36,
        type: "Bukijutsu",
    };
    const forecast = (level: number, actionId: string) =>
        estimateTowerActionDamage({ ...input, attacker: attackerAt(level), actionId }).rawDamage;
    // Jonin (level 50) reaches mastery 50; Genin (level 20) is capped at 20.
    assert.equal(forecast(50, "weapon"), forecast(50, "maxed-jutsu"));
    assert.equal(forecast(20, "weapon"), forecast(20, "genin-capped-jutsu"));
    assert.ok(forecast(20, "weapon") < forecast(50, "weapon"), "a lower rank swings at a lower mastery");
    assert.ok(forecast(50, "weapon") > forecast(50, "untrained-jutsu"), "a swing is not an untrained cast");
    // Pierce scales with mastery too. The offense is high enough that the
    // 100-900 true-damage clamp cannot hide the difference.
    const pierce = (actionId: string) => estimateTowerActionDamage({
        ...input, attacker: attackerAt(50, 2800), actionId, pierce: true, ap: 40,
    }).rawDamage;
    assert.equal(pierce("weapon"), pierce("maxed-jutsu"));
    assert.ok(pierce("weapon") > pierce("untrained-jutsu"), "a swing's Pierce uses the rank's mastery");
});

test("weapon forecast honors element ownership and canonical combat items", () => {
    const stats = { strength: 100, intelligence: 100, bukijutsuOffense: 100, bukijutsuDefense: 100 };
    const attacker = { hp: 1000, maxHp: 1000, character: { stats, bloodlineMult: 1.5, elements: ["Fire"] } };
    const target = { hp: 1000, maxHp: 1000, character: { stats } };
    const input = { attacker, target, effectPower: 38, type: "Bukijutsu", actionId: "weapon", round: 2 };
    const neutral = estimateTowerActionDamage(input);
    const fire = estimateTowerActionDamage({ ...input, weaponElement: "Fire" });
    assert.ok(fire.rawDamage > neutral.rawDamage, "only an owned elemental weapon gets bloodline damage");
    const pill = estimateTowerActionDamage({
        ...input,
        attacker: { ...attacker, statuses: [{ name: "Increase Damage Given", source: "item-attack-pill", percent: 15 }] },
    });
    assert.ok(Math.abs(pill.rawDamage - Math.floor(neutral.rawDamage * 1.15)) <= 1);
    const guarded = estimateTowerActionDamage({
        ...input,
        target: { ...target, statuses: [{ name: "Decrease Damage Taken", source: "item-defense-pill", percent: 15 }] },
    });
    assert.ok(Math.abs(guarded.rawDamage - Math.floor(neutral.rawDamage * 0.85)) <= 1);
    const smokeAttacker = { ...attacker, statuses: [{ name: "Decrease Damage Given", source: "item-smoke-bomb", percent: 100, activeRound: 2 }] };
    const smoked = estimateTowerActionDamage({ ...input, attacker: smokeAttacker });
    assert.equal(smoked.rawDamage, 0);
    assert.equal(estimateTowerActionDamage({ ...input, round: 1, attacker: smokeAttacker }).rawDamage, neutral.rawDamage);
    const pierce = estimateTowerActionDamage({ ...input, pierce: true, attacker: smokeAttacker });
    assert.ok(pierce.rawDamage > 0, "Pierce bypasses Smoke Bomb");
    assert.equal(pierce.shieldAbsorbed, 0);
    const pillAttacker = { ...attacker, statuses: [{ name: "Increase Damage Given", source: "item-attack-pill", percent: 15 }] };
    const pillTarget = { ...target, statuses: [{ name: "Decrease Damage Taken", source: "item-defense-pill", percent: 15 }] };
    assert.equal(estimateTowerActionDamage({ ...input, pierce: true, weaponElement: "Fire", attacker: pillAttacker, target: pillTarget }).rawDamage, pierce.rawDamage);
});

test("a stored technique above the combat rank cannot overstate its preview", () => {
    const input = {
        actionId: "river", type: "Ninjutsu", effectPower: 30, ap: 60,
        target: { hp: 2000, maxHp: 2000, character: { level: 20 } },
    };
    const forecast = (level: number, offense: number, mastery: number, pierce = false) =>
        estimateTowerActionDamage({ ...input, pierce, attacker: { hp: 2000, maxHp: 2000,
            character: { level, stats: { ninjutsuOffense: offense }, jutsuMastery: [{ jutsuId: "river", level: mastery }] } } });
    for (const pierce of [false, true]) {
        assert.deepEqual(forecast(20, 700, 50, pierce), forecast(20, 700, 20, pierce), 'Genin mastery');
        assert.deepEqual(forecast(20, 2300, 20, pierce), forecast(20, 700, 20, pierce), 'Genin offense');
        assert.ok(forecast(85, 2300, 50, pierce).rawDamage > forecast(20, 700, 20, pierce).rawDamage);
    }
});

test("an adaptive strike finds each fighter's strongest discipline independently", () => {
    const attacker = { hp: 1000, maxHp: 1000, character: { level: 85, stats: { genjutsuOffense: 1950, intelligence: 1000 } } };
    const target = { hp: 1000, maxHp: 1000, character: { level: 85, stats: { bukijutsuDefense: 700, strength: 400 } } };
    const input = { attacker, target, type: "Any", actionId: "iris", effectPower: 28, ap: 60 };
    const expected = Math.floor(38 * 0.3 * 32 * (1 + (2950 - 1100) / 5000 * 0.85));
    assert.equal(estimateTowerActionDamage(input).rawDamage, expected);
    assert.equal(estimateTowerActionDamage({ ...input, pierce: true }).rawDamage, 900);
});

test("damage estimates distinguish support moves from attacks with the same AP cost", () => {
    const actor = { hp: 1000, maxHp: 1000, character: { level: 85 } };
    const input = { attacker: actor, target: actor, actionId: "iris", effectPower: 30, ap: 40 };
    assert.equal(estimateTowerActionDamage(input).rawDamage, 0);
    assert.ok(estimateTowerActionDamage({ ...input, isUtility: false }).rawDamage > 0);
    assert.ok(estimateTowerActionDamage({ ...input, actionId: "weapon" }).rawDamage > 0);
    assert.ok(estimateTowerActionDamage({ ...input, actionId: "basic-attack" }).rawDamage > 0);
    assert.equal(estimateTowerActionDamage({ ...input, isUtility: true, ap: 60 }).rawDamage, 0);
});

test("the tower honors active status timing, bloodline suppression and the guard before shield", () => {
    const attacker = { hp: 2000, maxHp: 2000, character: { level: 85, bloodlineMult: 1.25 },
        statuses: [{ name: "Increase Generals", percent: 50, activeRound: 3 }, { name: "Bloodline Seal", activeRound: 4 }] };
    const target = { hp: 2000, maxHp: 2000, shield: 250, character: { level: 85, guardDefensePct: 25 } };
    const input = { attacker, target, type: "Genjutsu", actionId: "iris", effectPower: 25, ap: 60 };
    const at = (round: number) => estimateTowerActionDamage({ ...input, round });
    assert.ok(at(3).rawDamage > at(2).rawDamage);
    assert.ok(at(4).rawDamage < at(2).rawDamage);
    assert.equal(at(4).rawDamage, 252);
    assert.equal(at(4).hpDamage, 2);
});
