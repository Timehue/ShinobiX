import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pairedShowdownOpponentId, showdownFocusId, showdownLaneFacing, showdownSlotLane } from "../lib/pet-showdown-facing.ts";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "PetShowdownBattle.tsx"), "utf8");
const modelSource = readFileSync(join(here, "PetModel3D.tsx"), "utf8");

test("Showdown lane fallbacks are reciprocal rather than camera-biased", () => {
    assert.deepEqual(showdownLaneFacing("player"), [0, -1]);
    assert.deepEqual(showdownLaneFacing("enemy"), [0, 1]);
});

test("mirrored Showdown formations expose their physical horizontal lanes", () => {
    assert.deepEqual(
        [showdownSlotLane(0, 2, "player"), showdownSlotLane(1, 2, "player")],
        [-0.5, 0.5],
    );
    assert.deepEqual(
        [showdownSlotLane(0, 2, "enemy"), showdownSlotLane(1, 2, "enemy")],
        [0.5, -0.5],
    );
});

test("resting Showdown fighters pair by physical lane instead of crossing sightlines", () => {
    const players = ["player-0", "player-1", "player-2"];
    const enemies = ["enemy-0", "enemy-1"];
    assert.equal(pairedShowdownOpponentId("player-0", players, enemies, "player"), "enemy-1");
    assert.equal(pairedShowdownOpponentId("player-1", players, enemies, "player"), "enemy-0");
    assert.equal(pairedShowdownOpponentId("player-2", players, enemies, "player"), "enemy-0");
    assert.equal(pairedShowdownOpponentId("enemy-0", enemies, players, "enemy"), "player-2");
    assert.equal(pairedShowdownOpponentId("enemy-1", enemies, players, "enemy"), "player-0");
    assert.equal(pairedShowdownOpponentId("player-0", players, [], "player"), null);

    const twoPlayers = players.slice(0, 2);
    assert.equal(pairedShowdownOpponentId("player-0", twoPlayers, enemies, "player"), "enemy-1");
    assert.equal(pairedShowdownOpponentId("player-1", twoPlayers, enemies, "player"), "enemy-0");
    assert.equal(pairedShowdownOpponentId("enemy-0", enemies, twoPlayers, "enemy"), "player-1");
    assert.equal(pairedShowdownOpponentId("enemy-1", enemies, twoPlayers, "enemy"), "player-0");
});

test("a defender turns toward the actual attacker while the other lane holds its mark", () => {
    const attack = { actorSide: "enemy", actorId: "far-right", targets: [{ id: "near-left" }] } as const;
    assert.equal(showdownFocusId("near-left", "player", "far-left", attack), "far-right");
    assert.equal(showdownFocusId("near-right", "player", "far-right", attack), "far-right");
    assert.equal(showdownFocusId("near-left", "player", "far-left"), "far-left");
    const assist = { ...attack, actorSide: "player" } as const;
    assert.equal(showdownFocusId("near-left", "player", "far-left", assist), "far-left");
    const sweep = { ...assist, actorId: "near-left", targets: [{ id: "far-left" }, { id: "far-right" }] };
    assert.equal(showdownFocusId("far-right", "enemy", "near-right", sweep), "near-left");
    assert.equal(showdownFocusId("far-left", "enemy", null, sweep), "near-left");
    assert.equal(showdownFocusId("far-left", "enemy", null), null);
});

test("the live Showdown renderer wires the paired target through the final model frame", () => {
    assert.doesNotMatch(source, /RESTING_TURN/, "camera-biased idle facing must not return");
    assert.match(source, /showdownSlotLane\(i, count, side\) \* SLOT_SPACING/);
    assert.match(source, /restingTargetId=\{pairedShowdownOpponentId\(/);
    assert.match(source, /resolveOpponentFacing\(stand\[0\], stand\[2\], restingTarget\[0\], restingTarget\[2\]/);
    assert.match(source, /lockTargetFacing: true/);
});

test("3v3 formations pair every visible lane reciprocally", () => {
    const players = ["player-left", "player-centre", "player-right"];
    const enemies = ["enemy-right", "enemy-centre", "enemy-left"];
    assert.deepEqual(
        players.map((id) => pairedShowdownOpponentId(id, players, enemies, "player")),
        ["enemy-left", "enemy-centre", "enemy-right"],
    );
    assert.deepEqual(
        enemies.map((id) => pairedShowdownOpponentId(id, enemies, players, "enemy")),
        ["player-right", "player-centre", "player-left"],
    );
});

test("the entire 3D fighter performance follows the hit-stop-aware presentation clock", () => {
    assert.match(modelSource, /const presentationDelta = f\.timeline === undefined \? delta : animationDelta/);
    assert.match(modelSource, /const gaitPhase = authoredCombatRig && running && activeTake \? gaitPhaseInClip \* Math\.PI \* 2 : timeline \* gait/);
    assert.match(modelSource, /advancePetAnimationMixer\(mixer, presentationDelta, blend\)/);
    assert.match(modelSource, /advancePetAnimationMixer\(outlineMixer, presentationDelta, blend\)/);
    assert.match(modelSource, /pivot\.advance\(r\.rotation\.y, wantedYaw, presentationDelta,/);
    assert.match(modelSource, /uniform\.time\.value = timeline/);
    assert.match(modelSource, /const deformBlend = 1 - Math\.exp\(-presentationDelta \* 18\)/);
    assert.doesNotMatch(modelSource, /Math\.min\(1, delta \* (?:turnRate|8|11|12|13|15)/);
    assert.match(source, /entranceAt = useRef<number \| null>\(null\)/);
    assert.match(source, /timeline\.current - entranceAt\.current/);
    assert.doesNotMatch(source, /now - entranceAt\.current/);
});

test("entering the attack bank after a dash cues the strike window on both model passes", () => {
    const changingClip = modelSource.slice(modelSource.indexOf("} else if (clip && (animation.activeClip !== clip || enteringOneShot))"), modelSource.indexOf("// Cadence follows measured world velocity."));
    assert.match(changingClip, /if \(phaseWindow\) next\.time = clip\.duration \* phaseWindow\.start/);
    assert.match(changingClip, /if \(phaseWindow\) nextOutline\.time = clip\.duration \* phaseWindow\.start/);
});

test("body travel and melee wakes consume the same beat clock, route, and acceleration", () => {
    const vfx = readFileSync(join(here, "PetShowdownVfx.tsx"), "utf8");
    assert.match(source, /showdownBeatProgress\(beat, now\)/);
    assert.match(vfx, /showdownBeatProgress\(beat, (?:performance\.now\(\)|now)\)/);
    assert.match(source, /showdownRoutePoint\(beat\.meleeRoute, drive\)/);
    assert.match(vfx, /melee\.route = beat\.meleeRoute/);
    assert.match(vfx, /melee\.progress = showdownMeleeDrive\(frac, rhythm\)/);
});

test("contact sparks, impact paint and mechanic accents all consume the server verdict", () => {
    const vfx = readFileSync(join(here, "PetShowdownVfx.tsx"), "utf8");
    assert.match(vfx, /const targetId = showdownActionTargetId\(ev\)/);
    assert.match(vfx, /const primary = ev\.targets\.find\(t => t\.id === targetId && !t\.splash\)/);
    assert.match(vfx, /melee\.outcome = showdownContactOutcome\(primary\)/);
    assert.match(vfx, /melee\.gesture = !!arena && !reducedMotion && !!primary\?\.damage/);
    assert.match(source, /const contactKind = showdownContactEffectKind\(event\.moveKind, target\)/);
    assert.match(source, /impactFlipbookKey\(event\.element, contactKind, false\)/);
    assert.match(source, /kind: contactKind/);
});

test("identity-authored presentation clips are routed through every Colosseum performance state", () => {
    assert.match(modelSource, /findClip\(clips, \["victory", "idle", "walk"\]\)/);
    assert.match(modelSource, /findClip\(clips, \["entrance", "gallop_jump", "idle"\]\)/);
    assert.match(modelSource, /frame\.casting \? findClip\(clips, \["cast", "attack"\]\)/);
    assert.match(modelSource, /findClip\(clips, \["guard", "idle", "walk", "swimming_normal"\]\)/);
    assert.match(modelSource, /findClip\(clips, \["rest", "idle", "walk", "swimming_normal"\]\)/);
    assert.match(source, /const rhythm = actionRhythm\(ev\)/);
    assert.match(source, /frac < showdownCastGather\(rhythm\) \? "idle"[\s\S]*?frac < rhythm\.recoverEnd \? "recover" : "idle";[\s\S]*?f\.casting = f\.motion !== "idle";/);
    assert.match(source, /f\.casting = ev\.delivery !== "melee" && f\.motion !== "idle";/);
});

test("the seal recalls a resting companion without cueing a standing cast", () => {
    const seal = source.match(/else if \(switchMotion && !ko\) \{([\s\S]+?)\} else if \(reactionAge/);
    assert.ok(seal);
    assert.match(seal[1], /"stagger" : "idle"/);
    assert.doesNotMatch(seal[1], /f\.casting\s*=(?!\s*false)/);
});

test("the current camera cut reaches painted attack origins before emission", () => {
    const director = source.match(/function CameraDirector\b[\s\S]*?camera\.lookAt\([\s\S]*?camera\.updateMatrixWorld\(\);\s*\}, (-?\d+)\);/);
    const painted = source.match(/fallbackPlane\.current\.quaternion\.copy\(_\.camera\.quaternion\)[\s\S]*?showdownAtlasSign\([\s\S]*?placeBattleAtlas\([\s\S]*?\}, (-?\d+)\);/);
    assert.ok(director && painted);
    assert.ok(Number(director[1]) < Number(painted[1]));
    assert.ok(Number(painted[1]) < -1);
});

test("one selected Showdown quality preset owns the arena, post stack, and pet models", () => {
    assert.match(source, /<StageEnvironment[^>]+quality=\{renderQuality\}/);
    assert.match(source, /<ShowdownPostStack[\s\S]*?distortion=\{renderQuality\.distortion\}/);
    assert.match(source, /<ShowdownFighter[\s\S]*?quality=\{renderQuality\}/);
    assert.match(source, /<PetModel3D[^>]+quality=\{quality\}/);
    assert.match(modelSource, /const quality = qualityOverride \?\? fallbackQuality/);
});
