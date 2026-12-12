import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { INDIVIDUAL_PET_ANIMATION_MODEL_IDS } from "../src/lib/pet-proper-animation-assets.ts";
import * as THREE from "three";
import { MeshoptDecoder } from "meshoptimizer";
import { rawPetPool } from "../src/data/pet-pool.ts";
import { STARTER_PETS } from "../src/data/starter-pets.ts";
import { STARTER_EVOLUTIONS } from "../src/data/pet-evolutions.ts";
import { petCombatFamily } from "../src/lib/pet-combat-family.ts";
import { PET_TECHNIQUE_TAKES } from "../src/lib/pet-technique-pose.ts";
import {
    N, r, t, clip, align4, manifestPath, invariant, parseGlb, encodeGlb, tuningFor, scaledTimes, rigType, modelPath, starterProfile,
} from "./lib/pet-animation-authoring.mjs";

/**
 * Appends six move takes (bite, swipe, slam, roar, and the blast cast and rise
 * support takes) for quadruped, biped, bird and serpent rigs to a pet GLB, after the
 * identity bank author-all-pet-animations wrote, without touching any clip
 * already in the file: later hand repairs to the core takes survive. Every take
 * keeps the attack clip's eight-key timing, so its contact lands on the same
 * beat the battle times the hit to. Rerunning trims the previous takes first.
 *
 *   node --import tsx scripts/author-pet-technique-takes.mjs <pet-id>... | --all [--remove]
 */

const ATTACK_TIMES = [0, 0.12, 0.3, 0.4, 0.54, 0.7, 0.85, 1];

/** Four-legged takes. Bones: root, pelvis, spine, head, tail_1 and the upper legs. */
function quadrupedTakes(p) {
    const fL = "front_upper.L", fR = "front_upper.R", hL = "hind_upper.L", hR = "hind_upper.R";
    const s = p.side >= 0 ? 1 : -1, c = p.crouch, a = p.attack, tl = p.tail;
    const lead = s > 0 ? fL : fR, off = s > 0 ? fR : fL;
    const times = scaledTimes(ATTACK_TIMES, p.pace);
    return [
        // A snapping lunge led by the jaws: draw the head back, drive the
        // whole body forward and thrust the head through the target.
        // On this rig +X tips the spine, neck and head nose-down; -X swings a
        // leg forward (measured from the bind pose, not assumed).
        clip("bite", times, [
            t("root", [N, [0, -0.05 * c, -0.08], [0, -0.08 * c, -0.13], [0, 0.02, 0.14], [0, 0.03, 0.32 * a], [0, 0.01, 0.13], [0, 0, 0.03], N]),
            r("spine", [N, [-0.16, 0, 0], [-0.28 * c, 0, 0], [0.16, 0, 0], [0.26 * a, 0, 0], [0.1, 0, 0], [0, 0, 0], N]),
            r("head", [[0, -0.06, 0], [-0.24, 0, 0], [-0.4, 0.04 * s, 0], [0.12, 0.06 * s, 0], [0.34 * a, 0.08 * s, 0], [0.1, 0.02 * s, 0], [0, -0.03, 0], [0, -0.06, 0]]),
            r(fL, [N, [0.1, 0, 0], [0.2, 0, 0], [-0.24, 0, 0], [-0.34 * a, 0, 0], [-0.1, 0, 0], N, N]),
            r(fR, [N, [0.1, 0, 0], [0.2, 0, 0], [-0.22, 0, 0], [-0.3 * a, 0, 0], [-0.1, 0, 0], N, N]),
            r(hL, [N, [0.18, 0, 0], [0.36, 0, 0], [-0.1, 0, 0], [-0.3, 0, 0], [-0.04, 0, 0], N, N]),
            r(hR, [N, [0.18, 0, 0], [0.36, 0, 0], [-0.1, 0, 0], [-0.3, 0, 0], [-0.04, 0, 0], N, N]),
            r("tail_1", [N, [0.04, 0.1 * tl, 0], [0.08, 0.2 * tl, 0], [-0.06, -0.12 * tl, 0], [-0.1, -0.24 * tl, 0], [0, 0.08 * tl, 0], N, N]),
        ]),
        // A raking claw: wind the body to one side, lift the lead foreleg and
        // sweep it across, the tail swinging the other way for balance.
        clip("swipe", times, [
            t("root", [N, [0.03 * s, -0.02, -0.03], [0.05 * s, -0.03 * c, -0.05], [0, 0.02, 0.08], [-0.05 * s, 0.03, 0.14 * a], [-0.03 * s, 0.01, 0.06], [0, 0, 0.02], N]),
            r("spine", [N, [0, 0.12 * s, 0.04 * s], [0, 0.26 * s, 0.08 * s], [0.06, -0.1 * s, -0.04 * s], [0.12, -0.34 * s * a, -0.1 * s], [0.04, -0.12 * s, -0.03 * s], [0, 0.02 * s, 0], N]),
            r("head", [[0, -0.06, 0], [0.06, 0.16 * s, 0], [0.1, 0.28 * s, 0], [-0.12, -0.12 * s, 0], [-0.2, -0.36 * s, 0], [-0.06, -0.1 * s, 0], [0, 0, 0], [0, -0.06, 0]]),
            r(lead, [N, [-0.5, 0, -0.2 * s], [-0.9, 0, -0.36 * s], [0.3, 0, 0.2 * s], [0.7 * a, 0, 0.46 * s], [0.2, 0, 0.1 * s], N, N]),
            r(off, [N, [0.08, 0, 0], [0.14, 0, 0], [-0.06, 0, 0], [-0.12, 0, 0], [-0.04, 0, 0], N, N]),
            r("tail_1", [N, [0, -0.2 * s * tl, 0], [0, -0.36 * s * tl, 0], [0, 0.16 * s * tl, 0], [0, 0.4 * s * tl, 0], [0, 0.1 * s * tl, 0], N, N]),
        ]),
        // Rear up on the hind legs, then pound both forelegs into the ground.
        clip("slam", times, [
            t("root", [N, [0, 0.05, -0.06], [0, 0.14, -0.1], [0, 0.06, 0.05], [0, -0.05, 0.14 * a], [0, -0.02, 0.06], [0, 0, 0.02], N]),
            r("spine", [N, [-0.22, 0, 0], [-0.5 * c, 0, 0], [0.08, 0, 0], [0.3 * a, 0, 0], [0.12, 0, 0], [0, 0, 0], N]),
            r("pelvis", [N, [0.08, 0, 0], [0.16, 0, 0], [0, 0, 0], [-0.08, 0, 0], [0, 0, 0], N, N]),
            r("head", [[0, -0.06, 0], [-0.08, 0, 0], [-0.16, 0, 0], [0.02, 0, 0], [0.05, 0, 0], [0.02, 0, 0], [0, -0.03, 0], [0, -0.06, 0]]),
            r(fL, [N, [-0.6, 0, -0.1], [-1, 0, -0.16], [0.2, 0, 0], [0.55 * a, 0, 0.06], [0.18, 0, 0], N, N]),
            r(fR, [N, [-0.6, 0, 0.1], [-1, 0, 0.16], [0.2, 0, 0], [0.55 * a, 0, -0.06], [0.18, 0, 0], N, N]),
            r(hL, [N, [0.2, 0, 0], [0.36, 0, 0], [0.1, 0, 0], [-0.12, 0, 0], [0, 0, 0], N, N]),
            r(hR, [N, [0.2, 0, 0], [0.36, 0, 0], [0.1, 0, 0], [-0.12, 0, 0], [0, 0, 0], N, N]),
        ]),
        // Plant the forelegs, throw the head up and shake out a cry.
        clip("roar", times, [
            t("root", [N, [0, -0.02, -0.04], [0, 0.01, -0.06], [0, 0.02, -0.02], [0, 0.02, -0.02], [0, 0.01, -0.01], [0, 0, 0], N]),
            r("spine", [N, [0.1, 0, 0], [-0.12, 0, 0], [-0.22, 0, 0], [-0.24, 0, 0], [-0.18, 0, 0], [-0.06, 0, 0], N]),
            r("head", [[0, -0.06, 0], [0.2, 0, 0], [-0.3, 0.08 * s, 0], [-0.55, -0.14 * s, 0.05 * s], [-0.6, 0.14 * s, -0.05 * s], [-0.45, -0.1 * s, 0.03 * s], [-0.15, 0.04 * s, 0], [0, -0.06, 0]]),
            r(fL, [N, [0.1, 0, 0], [-0.12, 0, -0.06], [-0.2, 0, -0.08], [-0.22, 0, -0.08], [-0.16, 0, -0.06], [-0.05, 0, 0], N]),
            r(fR, [N, [0.1, 0, 0], [-0.12, 0, 0.06], [-0.2, 0, 0.08], [-0.22, 0, 0.08], [-0.16, 0, 0.06], [-0.05, 0, 0], N]),
            r("tail_1", [N, [0.06, 0, 0], [-0.14 * tl, 0, 0], [-0.24 * tl, 0.1 * s, 0], [-0.24 * tl, -0.1 * s, 0], [-0.16 * tl, 0.06 * s, 0], [-0.05, 0, 0], N]),
        ]),
        // An elemental cast: gather low with the head tucked and the hind legs
        // loaded, then brace on the forelegs and thrust the head out level at
        // the target on the contact beat, holding the release a moment.
        clip("blast", times, [
            t("root", [N, [0, -0.04 * c, -0.06], [0, -0.06 * c, -0.1], [0, 0.02, 0.05], [0, 0.03, 0.09], [0, 0.02, 0.06], [0, 0, 0.01], N]),
            r("spine", [N, [0.11, 0, 0], [0.18 * c, 0, 0], [-0.1, 0, 0], [-0.14 * a, 0, 0], [-0.1, 0, 0], [-0.02, 0, 0], N]),
            r("head", [[0, -0.06, 0], [0.18, 0, 0], [0.28, 0.03 * s, 0], [-0.16, 0, 0], [-0.2 * a, 0, 0], [-0.16, 0, 0], [-0.04, -0.03, 0], [0, -0.06, 0]]),
            r(fL, [N, [0.1, 0, 0], [0.16, 0, 0], [-0.2, 0, -0.04], [-0.26, 0, -0.05], [-0.2, 0, -0.04], [-0.04, 0, 0], N]),
            r(fR, [N, [0.1, 0, 0], [0.16, 0, 0], [-0.2, 0, 0.04], [-0.26, 0, 0.05], [-0.2, 0, 0.04], [-0.04, 0, 0], N]),
            r(hL, [N, [0.16, 0, 0], [0.28, 0, 0], [-0.08, 0, 0], [-0.14, 0, 0], [-0.08, 0, 0], N, N]),
            r(hR, [N, [0.16, 0, 0], [0.28, 0, 0], [-0.08, 0, 0], [-0.14, 0, 0], [-0.08, 0, 0], N, N]),
            r("tail_1", [N, [-0.08 * tl, 0, 0], [-0.16 * tl, 0, 0], [0.1 * tl, 0, 0], [0.14 * tl, 0, 0], [0.1 * tl, 0, 0], [0.02, 0, 0], N]),
        ]),
        // A buff, ward or mending: stand tall with the chest open and the head
        // high, forepaws lifting off the ground, then settle back down.
        clip("rise", times, [
            t("root", [N, [0, 0.03, -0.02], [0, 0.08, -0.04], [0, 0.1, -0.05], [0, 0.1, -0.05], [0, 0.07, -0.04], [0, 0.02, -0.01], N]),
            r("spine", [N, [-0.1, 0, 0], [-0.26 * c, 0, 0], [-0.34, 0, 0], [-0.34 * a, 0, 0], [-0.26, 0, 0], [-0.08, 0, 0], N]),
            r("pelvis", [N, [0.03, 0, 0], [0.07, 0, 0], [0.09, 0, 0], [0.09, 0, 0], [0.07, 0, 0], [0.02, 0, 0], N]),
            r("head", [[0, -0.06, 0], [-0.08, 0, 0], [-0.2, 0.04 * s, 0], [-0.28, 0, 0], [-0.3, -0.03 * s, 0], [-0.22, 0, 0], [-0.08, -0.03, 0], [0, -0.06, 0]]),
            r(fL, [N, [-0.16, 0, -0.02], [-0.4, 0, -0.05], [-0.5, 0, -0.06], [-0.5, 0, -0.06], [-0.36, 0, -0.04], [-0.1, 0, 0], N]),
            r(fR, [N, [-0.16, 0, 0.02], [-0.4, 0, 0.05], [-0.5, 0, 0.06], [-0.5, 0, 0.06], [-0.36, 0, 0.04], [-0.1, 0, 0], N]),
            r(hL, [N, [0.06, 0, 0], [0.14, 0, 0], [0.16, 0, 0], [0.16, 0, 0], [0.12, 0, 0], [0.04, 0, 0], N]),
            r(hR, [N, [0.06, 0, 0], [0.14, 0, 0], [0.16, 0, 0], [0.16, 0, 0], [0.12, 0, 0], [0.04, 0, 0], N]),
            r("tail_1", [N, [-0.08 * tl, 0, 0], [-0.18 * tl, 0.06 * s, 0], [-0.22 * tl, -0.06 * s, 0], [-0.22 * tl, 0.06 * s, 0], [-0.16 * tl, 0, 0], [-0.04, 0, 0], N]),
        ]),
    ];
}

/** Two-legged takes. Bones: root, spine, chest, head, upper arms and thighs. */
function bipedTakes(p) {
    const aL = "upper_arm.L", aR = "upper_arm.R", lL = "thigh.L", lR = "thigh.R";
    const s = p.side >= 0 ? 1 : -1, c = p.crouch, a = p.attack;
    const restL = [-0.12, 0, -0.07], restR = [-0.12, 0, 0.07];
    const lead = s > 0 ? aL : aR, ls = s > 0 ? -1 : 1, leadRest = s > 0 ? restL : restR;
    const off = s > 0 ? aR : aL, offRest = s > 0 ? restR : restL, os = -ls;
    const arm = (rest, side, keys) => [rest, ...keys.map(([x, y, z]) => [x, y, z * side]), rest];
    const times = scaledTimes(ATTACK_TIMES, p.pace);
    // Arm keys are written for the right arm and mirrored (Z negated) for the
    // left. The angles were solved against the shared biped bind pose
    // (.tmp/probes/arm-solve.mjs): the arm's local X does not line up with the
    // body, so -2.5/0.8 is overhead, -0.85/0.3 forward-down, 0.75/1.15 out wide,
    // -0.4/0.8 out-forward and -1.35/0.05 across the chest.
    // +X on the spine and head leans forward and tips the nose down.
    return [
        // Rear back, then throw the head and both hands forward at the target.
        clip("bite", times, [
            t("root", [N, [0, -0.03 * c, -0.06], [0, -0.05 * c, -0.1], [0, 0.01, 0.11], [0, 0.02, 0.26 * a], [0, 0.01, 0.1], [0, 0, 0.02], N]),
            r("spine", [N, [-0.14, 0, 0], [-0.24 * c, 0, 0], [0.2, 0, 0], [0.34 * a, 0, 0], [0.14, 0, 0], [0, 0, 0], N]),
            r("head", [[0, 0.06, 0], [-0.16, 0, 0], [-0.26, 0.04 * s, 0], [0.12, 0.06 * s, 0], [0.24 * a, 0.08 * s, 0], [0.08, 0, 0], [0.02, 0.03, 0], [0, 0.06, 0]]),
            r(aL, arm(restL, -1, [[0.3, 0, 0.2], [0.55, 0, 0.3], [-0.4, 0, 0.25], [-0.85 * a, 0, 0.3], [-0.4, 0, 0.15], [-0.15, 0, 0.08]])),
            r(aR, arm(restR, 1, [[0.3, 0, 0.2], [0.55, 0, 0.3], [-0.4, 0, 0.25], [-0.85 * a, 0, 0.3], [-0.4, 0, 0.15], [-0.15, 0, 0.08]])),
            r(lL, [N, [0.14, 0, 0], [0.28, 0, 0], [-0.12, 0, 0], [-0.26, 0, 0], [0.02, 0, 0], N, N]),
        ]),
        // One big rake: the lead arm opens out wide, then sweeps through the
        // front and across the chest, the torso twisting with it.
        clip("swipe", times, [
            t("root", [N, [0.03 * s, -0.02, -0.03], [0.05 * s, -0.03 * c, -0.05], [0, 0.02, 0.08], [-0.05 * s, 0.03, 0.13 * a], [-0.03 * s, 0.01, 0.05], [0, 0, 0.02], N]),
            r("spine", [N, [0, 0.22 * s, 0.04 * s], [0, 0.44 * s, 0.08 * s], [0.06, -0.14 * s, -0.04 * s], [0.14, -0.56 * s * a, -0.1 * s], [0.05, -0.2 * s, -0.04 * s], [0, 0.02 * s, 0], N]),
            r("head", [[0, 0.06, 0], [0.04, 0.16 * s, 0], [0.08, 0.26 * s, 0], [-0.04, -0.1 * s, 0], [-0.06, -0.3 * s, 0], [-0.02, -0.08 * s, 0], [0, 0.03, 0], [0, 0.06, 0]]),
            r(lead, arm(leadRest, ls, [[0.3, 0, 0.7], [0.75, 0, 1.15], [-0.4, 0, 0.8], [-1.35 * a, 0, 0.05], [-0.9, 0, 0.05], [-0.4, 0, 0.07]])),
            r(off, arm(offRest, os, [[0.2, 0, 0.15], [0.35, 0, 0.2], [-0.2, 0, 0.12], [-0.4, 0, 0.1], [-0.25, 0, 0.08], [-0.15, 0, 0.07]])),
        ]),
        // Both arms raised to shoulder height, then hammered down with the whole
        // body. A full overhead raise (-2.5) creases the shoulders of most
        // roster bipeds; rigs with detached hands are scaled down in takesFor.
        clip("slam", times, [
            t("root", [N, [0, 0.03, -0.04], [0, 0.07, -0.07], [0, 0.02, 0.05], [0, -0.07 * c, 0.12 * a], [0, -0.03, 0.05], [0, 0, 0.01], N]),
            r("spine", [N, [-0.16, 0, 0], [-0.3, 0, 0], [0.1, 0, 0], [0.4 * a, 0, 0], [0.16, 0, 0], [0, 0, 0], N]),
            r("head", [[0, 0.06, 0], [-0.12, 0, 0], [-0.22, 0, 0], [0.04, 0, 0], [0.12, 0, 0], [0.04, 0, 0], [0.02, 0.03, 0], [0, 0.06, 0]]),
            r(aL, arm(restL, -1, [[-0.9, 0, 0.35], [-1.6, 0, 0.55], [-1.2, 0, 0.4], [-0.6, 0, 0.22], [-0.4, 0, 0.12], [-0.2, 0, 0.08]])),
            r(aR, arm(restR, 1, [[-0.9, 0, 0.35], [-1.6, 0, 0.55], [-1.2, 0, 0.4], [-0.6, 0, 0.22], [-0.4, 0, 0.12], [-0.2, 0, 0.08]])),
            r(lL, [N, [0.06, 0, 0], [0.1, 0, 0], [0.18, 0, 0], [0.3, 0, 0], [0.12, 0, 0], N, N]),
            r(lR, [N, [0.06, 0, 0], [0.1, 0, 0], [0.18, 0, 0], [0.3, 0, 0], [0.12, 0, 0], N, N]),
        ]),
        // Chest out, arms thrown wide, head back: a challenge, not a hit.
        clip("roar", times, [
            t("root", [N, [0, -0.02, -0.03], [0, 0.01, -0.05], [0, 0.03, -0.03], [0, 0.03, -0.03], [0, 0.02, -0.02], [0, 0, 0], N]),
            r("spine", [N, [0.1, 0, 0], [-0.14, 0, 0], [-0.24, 0, 0], [-0.26, 0, 0], [-0.2, 0, 0], [-0.06, 0, 0], N]),
            r("head", [[0, 0.06, 0], [0.18, 0, 0], [-0.28, 0.08 * s, 0], [-0.5, -0.14 * s, 0.05 * s], [-0.54, 0.14 * s, -0.05 * s], [-0.4, -0.1 * s, 0.03 * s], [-0.12, 0.05, 0], [0, 0.06, 0]]),
            r(aL, arm(restL, -1, [[0.1, 0, 0.3], [0.4, 0, 0.75], [0.55, 0, 0.95], [0.55, 0, 0.95], [0.4, 0, 0.7], [0.15, 0, 0.3]])),
            r(aR, arm(restR, 1, [[0.1, 0, 0.3], [0.4, 0, 0.75], [0.55, 0, 0.95], [0.55, 0, 0.95], [0.4, 0, 0.7], [0.15, 0, 0.3]])),
        ]),
        // An elemental cast: both hands gather in at the chest, then thrust out
        // together at the target on the contact beat with a forward lean.
        clip("blast", times, [
            t("root", [N, [0, -0.03 * c, -0.05], [0, -0.05 * c, -0.08], [0, 0.01, 0.05], [0, 0.02, 0.09], [0, 0.01, 0.06], [0, 0, 0.01], N]),
            r("spine", [N, [-0.1, 0.06 * s, 0], [-0.18 * c, 0.1 * s, 0], [0.12, 0, 0], [0.18 * a, 0, 0], [0.12, 0, 0], [0.02, 0, 0], N]),
            r("head", [[0, 0.06, 0], [0.08, 0, 0], [0.12, 0, 0], [-0.04, 0, 0], [-0.08, 0, 0], [-0.04, 0, 0], [0, 0.03, 0], [0, 0.06, 0]]),
            r(aL, arm(restL, -1, [[-0.7, 0, 0.1], [-1.15, 0, 0.06], [-1.35, 0, 0.4], [-1.5 * a, 0, 0.45], [-1.3, 0, 0.4], [-0.5, 0, 0.16]])),
            r(aR, arm(restR, 1, [[-0.7, 0, 0.1], [-1.15, 0, 0.06], [-1.35, 0, 0.4], [-1.5 * a, 0, 0.45], [-1.3, 0, 0.4], [-0.5, 0, 0.16]])),
            r(lL, [N, [0.04, 0, 0], [0.08, 0, 0], [-0.12, 0, 0], [-0.16, 0, 0], [-0.1, 0, 0], N, N]),
        ]),
        // A buff, ward or mending: rise onto the toes with the chest open, both
        // arms lifting out to the sides, head high, then settle.
        clip("rise", times, [
            t("root", [N, [0, 0.01, 0], [0, 0.04, -0.01], [0, 0.06, -0.02], [0, 0.06, -0.02], [0, 0.04, -0.01], [0, 0.01, 0], N]),
            r("spine", [N, [-0.06, 0, 0], [-0.14, 0, 0], [-0.18, 0, 0], [-0.18, 0, 0], [-0.13, 0, 0], [-0.04, 0, 0], N]),
            r("head", [[0, 0.06, 0], [-0.06, 0, 0], [-0.16, 0, 0], [-0.22, 0, 0], [-0.22, 0, 0], [-0.16, 0, 0], [-0.05, 0.03, 0], [0, 0.06, 0]]),
            r(aL, arm(restL, -1, [[-0.25, 0, 0.35], [-0.35, 0, 0.75], [-0.4, 0, 0.95], [-0.4, 0, 0.95], [-0.3, 0, 0.7], [-0.15, 0, 0.25]])),
            r(aR, arm(restR, 1, [[-0.25, 0, 0.35], [-0.35, 0, 0.75], [-0.4, 0, 0.95], [-0.4, 0, 0.95], [-0.3, 0, 0.7], [-0.15, 0, 0.25]])),
        ]),
    ];
}

/**
 * Bird takes. Bones: root, chest, neck, head, wing_upper, thigh and tail_1.
 * Axes were measured on the shared bird rig by posing one bone per axis:
 * +X on the chest pitches the body nose-down; on wing_upper.L -Z raises the
 * wing toward the head, +X swings it out to the side and -X folds it across
 * the chest (the right wing mirrors Y and Z).
 */
function avianTakes(p, wingL = "wing_upper.L", wingR = "wing_upper.R") {
    const s = p.side >= 0 ? 1 : -1, a = p.attack;
    const times = scaledTimes(ATTACK_TIMES, p.pace);
    const rest = [0.05, 0, -0.06];
    // Bats wear the bird skeleton with their own wing bones; the core bank
    // drives both with the same keys (avianBank), so the takes carry over.
    const wings = (keys) => {
        const left = [rest, ...keys, rest];
        return [r(wingL, left), r(wingR, left.map(([x, y, z]) => [x, -y, -z]))];
    };
    const legs = (keys) => [r("thigh.L", [N, ...keys, N]), r("thigh.R", [N, ...keys, N])];
    const head = (keys) => r("head", [[0, -0.1, 0], ...keys, [0, -0.1, 0]]);
    // The bird body is skinned mostly to the spine: pitch it with the chest.
    const trunk = (keys) => [r("spine", keys.map(([x, y, z]) => [x * 0.6, y * 0.6, z * 0.6])), r("chest", keys)];
    return [
        // A stabbing peck: draw the neck back with the wings half raised, then
        // drive the beak through the target.
        clip("bite", times, [
            t("root", [N, [0, 0.02, -0.06], [0, 0.04, -0.1], [0, 0.06, 0.12], [0, 0.06, 0.28 * a], [0, 0.03, 0.12], [0, 0.01, 0.03], N]),
            ...trunk([N, [-0.16, 0, 0], [-0.26, 0, 0], [0.24, 0, 0], [0.4 * a, 0, 0], [0.14, 0, 0], [0, 0, 0], N]),
            r("neck", [N, [0.2, 0, 0], [0.34, 0, 0], [-0.18, 0, 0], [-0.3, 0, 0], [-0.1, 0, 0], [0, 0, 0], N]),
            head([[0.18, 0, 0], [0.3, 0.04 * s, 0], [-0.1, 0.04 * s, 0], [-0.22, 0.06 * s, 0], [-0.06, 0, 0], [0, -0.04, 0]]),
            ...wings([[0.3, 0, -0.5], [0.5, 0, -0.8], [0.3, 0, -0.3], [0.2, 0, -0.15], [0.1, 0, -0.1], [0.06, 0, -0.07]]),
        ]),
        // A talon rake: hop up with the wings flared high, pitch back and throw
        // both feet forward at the target.
        clip("swipe", times, [
            t("root", [N, [0, 0.06, -0.04], [0, 0.18, -0.06], [0, 0.26, 0.08], [0, 0.22, 0.2 * a], [0, 0.1, 0.1], [0, 0.02, 0.02], N]),
            ...trunk([N, [-0.2, 0, 0], [-0.36, 0, 0], [-0.42, 0.06 * s, 0], [-0.2, 0, 0], [-0.06, 0, 0], [0, 0, 0], N]),
            r("neck", [N, [0.1, 0, 0], [0.18, 0, 0], [0.2, 0, 0], [0.1, 0, 0], [0.04, 0, 0], N, N]),
            head([[0.08, 0, 0], [0.14, 0, 0], [0.18, 0.06 * s, 0], [0.08, 0, 0], [0.02, 0, 0], [0, -0.04, 0]]),
            ...wings([[0.4, 0, -0.8], [0.5, 0, -1.15], [0.6, 0, -0.9], [0.4, 0, -0.4], [0.15, 0, -0.15], [0.06, 0, -0.07]]),
            ...legs([[-0.2, 0, 0], [-0.5, 0, 0], [-0.8 * a, 0, 0], [-0.6, 0, 0], [-0.2, 0, 0], [0, 0, 0]]),
            r("tail_1", [N, [0.1, 0, 0], [0.2, 0, 0], [0.16, 0, 0], [0.06, 0, 0], N, N, N]),
        ]),
        // A wing buffet: both wings climb high, then beat down hard as the body
        // dips into the blow.
        clip("slam", times, [
            t("root", [N, [0, 0.06, -0.02], [0, 0.14, -0.04], [0, 0.02, 0.06], [0, -0.02, 0.12 * a], [0, 0, 0.05], [0, 0, 0.01], N]),
            ...trunk([N, [-0.16, 0, 0], [-0.3, 0, 0], [0.16, 0, 0], [0.3 * a, 0, 0], [0.1, 0, 0], [0, 0, 0], N]),
            r("neck", [N, [0.1, 0, 0], [0.2, 0, 0], [-0.08, 0, 0], [-0.14, 0, 0], [-0.04, 0, 0], N, N]),
            head([[0.06, 0, 0], [0.14, 0, 0], [-0.04, 0, 0], [-0.1, 0, 0], [-0.03, 0, 0], [0, -0.04, 0]]),
            ...wings([[0.3, 0, -0.8], [0.4, 0, -1.25], [0.3, 0, -0.2], [0.2, 0, 0.3 * a], [0.12, 0, 0.1], [0.06, 0, -0.03]]),
        ]),
        // A screech: wings thrown wide and held, head flung up and shaking.
        clip("roar", times, [
            t("root", [N, [0, 0.01, -0.02], [0, 0.03, -0.04], [0, 0.04, -0.03], [0, 0.04, -0.03], [0, 0.03, -0.02], [0, 0.01, 0], N]),
            ...trunk([N, [0.08, 0, 0], [-0.14, 0, 0], [-0.22, 0, 0], [-0.22, 0, 0], [-0.16, 0, 0], [-0.05, 0, 0], N]),
            r("neck", [N, [0.06, 0, 0], [-0.14, 0, 0], [-0.24, 0, 0], [-0.24, 0, 0], [-0.18, 0, 0], [-0.06, 0, 0], N]),
            head([[0.12, 0, 0], [-0.2, 0.08 * s, 0], [-0.36, -0.14 * s, 0.05 * s], [-0.4, 0.14 * s, -0.05 * s], [-0.3, -0.1 * s, 0.03 * s], [-0.1, 0, 0]]),
            ...wings([[0.4, 0, -0.3], [0.9, 0, -0.55], [1.0, 0, -0.6], [1.0, 0, -0.6], [0.8, 0, -0.45], [0.3, 0, -0.2]]),
        ]),
        // An elemental cast: wings sweep back and up while the neck draws in,
        // then beat forward as the head thrusts the release at the target.
        clip("blast", times, [
            t("root", [N, [0, 0.03, -0.06], [0, 0.06, -0.1], [0, 0.08, 0.04], [0, 0.08, 0.08], [0, 0.05, 0.05], [0, 0.01, 0.01], N]),
            ...trunk([N, [-0.12, 0, 0], [-0.22, 0, 0], [0.1, 0, 0], [0.16 * a, 0, 0], [0.1, 0, 0], [0.02, 0, 0], N]),
            r("neck", [N, [0.14, 0, 0], [0.24, 0, 0], [-0.12, 0, 0], [-0.16, 0, 0], [-0.1, 0, 0], [-0.02, 0, 0], N]),
            head([[0.12, 0, 0], [0.2, 0, 0], [-0.06, 0, 0], [-0.1, 0, 0], [-0.06, 0, 0], [0, -0.04, 0]]),
            ...wings([[0.3, -0.4, -0.7], [0.4, -0.6, -1.0], [-0.2, 0.2, -0.3], [-0.35, 0.25, -0.2], [-0.2, 0.15, -0.15], [0.02, 0, -0.08]]),
            r("tail_1", [N, [-0.1, 0, 0], [-0.18, 0, 0], [0.08, 0, 0], [0.12, 0, 0], [0.06, 0, 0], N, N]),
        ]),
        // A buff, ward or mending: two full wingbeats lift the bird into a
        // short hover, chest up, then it settles back down.
        clip("rise", times, [
            t("root", [N, [0, 0.08, 0], [0, 0.18, -0.02], [0, 0.26, -0.02], [0, 0.28, -0.02], [0, 0.2, -0.01], [0, 0.08, 0], N]),
            ...trunk([N, [-0.08, 0, 0], [-0.16, 0, 0], [-0.2, 0, 0], [-0.2, 0, 0], [-0.14, 0, 0], [-0.04, 0, 0], N]),
            r("neck", [N, [-0.04, 0, 0], [-0.1, 0, 0], [-0.14, 0, 0], [-0.14, 0, 0], [-0.1, 0, 0], [-0.03, 0, 0], N]),
            head([[-0.04, 0, 0], [-0.1, 0, 0], [-0.14, 0, 0], [-0.14, 0, 0], [-0.1, 0, 0], [-0.03, -0.04, 0]]),
            ...wings([[0.4, 0, -1.1], [0.3, 0, 0.2], [0.4, 0, -1.15], [0.3, 0, 0.15], [0.4, 0, -0.8], [0.1, 0, -0.15]]),
            ...legs([[0.06, 0, 0], [0.12, 0, 0], [0.14, 0, 0], [0.14, 0, 0], [0.1, 0, 0], [0.03, 0, 0]]),
        ]),
    ];
}

/**
 * Serpent, swimmer and drake takes: the body and tail carry every move, since
 * these meshes have no limbs to lead with. Only the trunk chain is keyed
 * (root, spine, chest, neck, head, tail_1-3), which every one of these rigs
 * carries whether its skeleton is the biped or the four-legged one. Axes
 * follow the trunk convention measured on both: +X pitches nose-down, Y turns.
 */
function serpentTakes(p) {
    const s = p.side >= 0 ? 1 : -1, c = p.crouch, a = p.attack;
    const times = scaledTimes(ATTACK_TIMES, p.pace);
    const tail = (keys) => ["tail_1", "tail_2", "tail_3"].map((bone, i) => r(bone, [N, ...keys.map(([x, y, z]) => [x * (1 + i * 0.25), y * (1 + i * 0.35), z]), N]));
    return [
        // Coil back into an S and strike: the chest pulls away, the neck cocks,
        // then the whole front of the body snaps through the target.
        clip("bite", times, [
            t("root", [N, [0, -0.02, -0.08], [0, -0.03 * c, -0.12], [0, 0.01, 0.12], [0, 0.02, 0.3 * a], [0, 0.01, 0.12], [0, 0, 0.03], N]),
            r("spine", [N, [-0.1, 0.12 * s, 0], [-0.16, 0.2 * s, 0], [0.12, -0.06 * s, 0], [0.18 * a, -0.08 * s, 0], [0.06, 0, 0], [0, 0, 0], N]),
            r("chest", [N, [-0.12, -0.16 * s, 0], [-0.2, -0.26 * s, 0], [0.14, 0.06 * s, 0], [0.2 * a, 0.08 * s, 0], [0.06, 0, 0], [0, 0, 0], N]),
            r("neck", [N, [-0.18, 0.1 * s, 0], [-0.3, 0.16 * s, 0], [0.1, 0, 0], [0.16 * a, 0, 0], [0.06, 0, 0], [0, 0, 0], N]),
            r("head", [N, [0.12, 0, 0], [0.2, 0.04 * s, 0], [-0.16, 0, 0], [-0.24, 0, 0], [-0.08, 0, 0], N, N]),
            ...tail([[0, -0.12 * s, 0], [0, -0.2 * s, 0], [0, 0.1 * s, 0], [0, 0.16 * s, 0], [0, 0.06 * s, 0], [0, 0, 0]]),
        ]),
        // A tail lash: the body winds one way and whips the tail across.
        clip("swipe", times, [
            t("root", [N, [0.03 * s, 0, -0.03], [0.05 * s, 0, -0.05], [-0.02 * s, 0, 0.06], [-0.05 * s, 0, 0.12 * a], [-0.02 * s, 0, 0.05], [0, 0, 0.01], N]),
            r("spine", [N, [0, 0.22 * s, 0], [0, 0.38 * s, 0], [0, -0.2 * s, 0], [0, -0.42 * s * a, 0], [0, -0.16 * s, 0], [0, 0.02 * s, 0], N]),
            r("chest", [N, [0, 0.12 * s, 0], [0, 0.2 * s, 0], [0, -0.1 * s, 0], [0, -0.2 * s, 0], [0, -0.08 * s, 0], [0, 0, 0], N]),
            r("head", [N, [0, -0.2 * s, 0], [0, -0.3 * s, 0], [0, 0.12 * s, 0], [0, 0.26 * s, 0], [0, 0.08 * s, 0], N, N]),
            ...tail([[0, 0.34 * s, 0], [0, 0.6 * s, 0], [0, -0.3 * s, 0], [0, -0.7 * s * a, 0], [0, -0.26 * s, 0], [0, 0.04 * s, 0]]),
        ]),
        // Rear the front of the body high, then crash it down on the target.
        clip("slam", times, [
            t("root", [N, [0, 0.04, -0.06], [0, 0.1, -0.1], [0, 0.02, 0.06], [0, -0.03, 0.14 * a], [0, -0.01, 0.06], [0, 0, 0.02], N]),
            r("spine", [N, [-0.16, 0, 0], [-0.32, 0, 0], [0.1, 0, 0], [0.24 * a, 0, 0], [0.1, 0, 0], [0, 0, 0], N]),
            r("chest", [N, [-0.16, 0, 0], [-0.3, 0, 0], [0.14, 0, 0], [0.28 * a, 0, 0], [0.1, 0, 0], [0, 0, 0], N]),
            r("neck", [N, [-0.06, 0, 0], [-0.12, 0, 0], [0.08, 0, 0], [0.16, 0, 0], [0.06, 0, 0], N, N]),
            r("head", [N, [0.06, 0, 0], [0.1, 0, 0], [0.04, 0, 0], [0.08, 0, 0], [0.03, 0, 0], N, N]),
            ...tail([[0.06, 0, 0], [0.12, 0, 0], [-0.06, 0, 0], [-0.12, 0, 0], [-0.04, 0, 0], [0, 0, 0]]),
        ]),
        // Rear up and hiss: the head swings side to side, the tail rattles.
        clip("roar", times, [
            t("root", [N, [0, 0.01, -0.02], [0, 0.03, -0.04], [0, 0.04, -0.04], [0, 0.04, -0.04], [0, 0.03, -0.03], [0, 0.01, 0], N]),
            r("spine", [N, [0.06, 0, 0], [-0.14, 0, 0], [-0.2, 0, 0], [-0.2, 0, 0], [-0.14, 0, 0], [-0.04, 0, 0], N]),
            r("chest", [N, [0.06, 0, 0], [-0.16, 0, 0], [-0.22, 0, 0], [-0.22, 0, 0], [-0.16, 0, 0], [-0.05, 0, 0], N]),
            r("neck", [N, [0.08, 0, 0], [-0.12, 0.1 * s, 0], [-0.2, -0.16 * s, 0], [-0.2, 0.16 * s, 0], [-0.14, -0.1 * s, 0], [-0.04, 0, 0], N]),
            r("head", [N, [0.1, 0, 0], [-0.16, 0.08 * s, 0.04 * s], [-0.26, -0.12 * s, -0.05 * s], [-0.28, 0.12 * s, 0.05 * s], [-0.2, -0.08 * s, 0], [-0.06, 0, 0], N]),
            ...tail([[0, 0.06, 0], [0, -0.12, 0], [0, 0.14, 0], [0, -0.14, 0], [0, 0.1, 0], [0, 0, 0]]),
        ]),
        // An elemental cast: coil low and draw the head in, then rise and
        // thrust the head out level at the target, holding the release.
        clip("blast", times, [
            t("root", [N, [0, -0.02, -0.06], [0, -0.04 * c, -0.1], [0, 0.02, 0.04], [0, 0.03, 0.08], [0, 0.02, 0.05], [0, 0, 0.01], N]),
            r("spine", [N, [0.08, 0.1 * s, 0], [0.14, 0.16 * s, 0], [-0.1, 0, 0], [-0.14 * a, 0, 0], [-0.1, 0, 0], [-0.02, 0, 0], N]),
            r("chest", [N, [0.06, -0.12 * s, 0], [0.1, -0.2 * s, 0], [-0.08, 0, 0], [-0.1, 0, 0], [-0.08, 0, 0], [0, 0, 0], N]),
            r("neck", [N, [-0.16, 0, 0], [-0.26, 0, 0], [0.12, 0, 0], [0.18, 0, 0], [0.12, 0, 0], [0.02, 0, 0], N]),
            r("head", [N, [0.14, 0, 0], [0.24, 0, 0], [-0.08, 0, 0], [-0.12, 0, 0], [-0.08, 0, 0], N, N]),
            ...tail([[0, -0.1 * s, 0], [0, -0.18 * s, 0], [0, 0.08 * s, 0], [0, 0.12 * s, 0], [0, 0.06 * s, 0], [0, 0, 0]]),
        ]),
        // A buff, ward or mending: rise tall in a slow sway, head high.
        clip("rise", times, [
            t("root", [N, [0, 0.02, -0.02], [0, 0.05, -0.03], [0, 0.07, -0.04], [0, 0.07, -0.04], [0, 0.05, -0.03], [0, 0.02, -0.01], N]),
            r("spine", [N, [-0.08, 0.04 * s, 0], [-0.18, 0.08 * s, 0], [-0.24, -0.04 * s, 0], [-0.24, -0.08 * s, 0], [-0.18, 0, 0], [-0.06, 0, 0], N]),
            r("chest", [N, [-0.08, -0.04 * s, 0], [-0.16, -0.08 * s, 0], [-0.22, 0.04 * s, 0], [-0.22, 0.08 * s, 0], [-0.16, 0, 0], [-0.05, 0, 0], N]),
            r("neck", [N, [-0.04, 0, 0], [-0.1, 0, 0], [-0.14, 0, 0], [-0.14, 0, 0], [-0.1, 0, 0], [-0.03, 0, 0], N]),
            r("head", [N, [-0.04, 0, 0], [-0.1, 0, 0], [-0.14, 0, 0], [-0.14, 0, 0], [-0.1, 0, 0], [-0.03, 0, 0], N]),
            ...tail([[0, 0.08 * s, 0], [0, 0.14 * s, 0], [0, -0.08 * s, 0], [0, -0.14 * s, 0], [0, 0.06 * s, 0], [0, 0, 0]]),
        ]),
    ];
}

/**
 * Beetle, crab and moth takes. Bones: root, thorax, head, abdomen, the three
 * upper leg pairs and the weapon the core attack swings: the horn (beetles),
 * both claws (crab) or the upper wings (moth). Axes follow the core bank
 * (author-all-pet-animations arthropodBank): +X on the thorax pitches the
 * body down into a strike and -X rears it back; on the weapon -X winds it back
 * and up, +X drives it through, and Z opens the pair (left -Z, right +Z);
 * -X swings a leg forward. The head counter-pitches to keep the eyes level.
 */
function arthropodTakes(p, kind) {
    const s = p.side >= 0 ? 1 : -1, c = p.crouch, a = p.attack;
    const times = scaledTimes(ATTACK_TIMES, p.pace);
    const fL = "leg_front_upper.L", fR = "leg_front_upper.R", mL = "leg_mid_upper.L", mR = "leg_mid_upper.R";
    const rL = "leg_rear_upper.L", rR = "leg_rear_upper.R";
    const wL = kind === "crab" ? "claw_upper.L" : kind === "moth" ? "wing_high.L" : "horn";
    const wR = kind === "crab" ? "claw_upper.R" : kind === "moth" ? "wing_high.R" : null;
    // Keys written for the left weapon; the right mirrors Z.
    const weapon = (keys, rightKeys = keys) => [
        r(wL, [N, ...keys, N]),
        ...(wR ? [r(wR, [N, ...rightKeys.map(([x, y, z]) => [x, -y, -z]), N])] : []),
    ];
    const legs = (bones, keys) => bones.map((bone) => r(bone, [N, ...keys.map(([x, y, z]) => [x, y, bone.endsWith(".R") ? -z : z]), N]));
    const head = (keys) => r("head", [[0, -0.06, 0], ...keys, [0, -0.06, 0]]);
    // The lead weapon for a one-sided move; a horn has no side.
    const leadKeys = (keys) => wR ? (s > 0 ? [r(wL, [N, ...keys, N])] : [r(wR, [N, ...keys.map(([x, y, z]) => [x, -y, -z]), N])]) : [r(wL, [N, ...keys, N])];
    return [
        // Rear back on the hind legs, then drive the weapon through the target
        // with the whole body behind it.
        clip("bite", times, [
            t("root", [N, [0, -0.02 * c, -0.06], [0, -0.04 * c, -0.1], [0, 0.02, 0.12], [0, 0.04, 0.26 * a], [0, 0.015, 0.1], [0, 0, 0.02], N]),
            r("thorax", [N, [-0.2 * c, 0, 0], [-0.32 * c, 0, 0], [0.24, 0, 0], [0.44 * a, 0, 0], [0.16, 0, 0], [-0.03, 0, 0], N]),
            head([[0.14, 0, 0], [0.24, 0.04 * s, 0], [-0.18, 0, 0], [-0.42 * a, 0.04 * s, 0], [-0.14, 0, 0], [0.03, -0.03, 0]]),
            ...weapon([[-0.3, 0, -0.18], [-0.56, 0, -0.3], [0.5, 0, 0.18], [0.84 * a, 0, 0.3], [0.24, 0, 0.08], [0.02, 0, 0]]),
            ...legs([fL, fR], [[0.12, 0, 0], [0.2, 0, 0], [-0.22, 0, 0], [-0.34 * a, 0, 0], [-0.1, 0, 0], N]),
            ...legs([rL, rR], [[0.14, 0, 0], [0.26, 0, 0], [-0.08, 0, 0], [-0.2, 0, 0], [-0.04, 0, 0], N]),
        ]),
        // A side rake: the body winds one way and the lead weapon sweeps
        // across the front as it whips back.
        clip("swipe", times, [
            t("root", [N, [0.03 * s, -0.01, -0.03], [0.05 * s, -0.02 * c, -0.05], [0, 0.01, 0.07], [-0.05 * s, 0.02, 0.12 * a], [-0.03 * s, 0.01, 0.05], [0, 0, 0.01], N]),
            r("thorax", [N, [0, 0.16 * s, 0.03 * s], [0, 0.3 * s, 0.06 * s], [0.06, -0.12 * s, -0.03 * s], [0.12, -0.38 * s * a, -0.08 * s], [0.04, -0.14 * s, -0.03 * s], [0, 0.02 * s, 0], N]),
            head([[0.04, 0.14 * s, 0], [0.08, 0.24 * s, 0], [-0.06, -0.12 * s, 0], [-0.1, -0.32 * s, 0], [-0.03, -0.1 * s, 0], [0, -0.04, 0]]),
            r("abdomen", [N, [0, -0.12 * s, 0], [0, -0.22 * s, 0], [0, 0.1 * s, 0], [0, 0.24 * s, 0], [0, 0.08 * s, 0], N, N]),
            ...leadKeys([[-0.34, 0, -0.36], [-0.6, 0, -0.5], [0.36, 0, 0.3], [0.7 * a, 0, 0.44], [0.2, 0, 0.12], [0.02, 0, 0]]),
        ]),
        // Rear the front of the body high, forelegs and weapon up, then crash
        // down on the target.
        clip("slam", times, [
            t("root", [N, [0, 0.03, -0.05], [0, 0.08, -0.08], [0, 0.02, 0.05], [0, -0.03, 0.12 * a], [0, -0.01, 0.05], [0, 0, 0.01], N]),
            r("thorax", [N, [-0.24, 0, 0], [-0.46 * c, 0, 0], [0.1, 0, 0], [0.4 * a, 0, 0], [0.14, 0, 0], [0, 0, 0], N]),
            head([[0.1, 0, 0], [0.2, 0, 0], [-0.04, 0, 0], [-0.24, 0, 0], [-0.08, 0, 0], [0, -0.04, 0]]),
            r("abdomen", [N, [0.08, 0, 0], [0.16, 0, 0], [0, 0, 0], [-0.1, 0, 0], [-0.03, 0, 0], N, N]),
            ...weapon([[-0.4, 0, -0.14], [-0.7, 0, -0.22], [0.3, 0, 0.06], [0.7 * a, 0, 0.16], [0.2, 0, 0.05], [0.02, 0, 0]]),
            ...legs([fL, fR], [[-0.4, 0, -0.06], [-0.7, 0, -0.1], [0.14, 0, 0], [0.4 * a, 0, 0.04], [0.12, 0, 0], N]),
            ...legs([rL, rR], [[0.16, 0, 0], [0.3, 0, 0], [0.08, 0, 0], [-0.1, 0, 0], [0, 0, 0], N]),
        ]),
        // Rear up and threaten: the weapon opens wide and held, the head
        // rattles side to side.
        clip("roar", times, [
            t("root", [N, [0, -0.01, -0.02], [0, 0.01, -0.04], [0, 0.03, -0.03], [0, 0.03, -0.03], [0, 0.02, -0.02], [0, 0, 0], N]),
            r("thorax", [N, [0.08, 0, 0], [-0.14, 0, 0], [-0.24, 0, 0], [-0.24, 0, 0], [-0.18, 0, 0], [-0.05, 0, 0], N]),
            head([[0.1, 0, 0], [-0.04, 0.1 * s, 0], [-0.1, -0.16 * s, 0.04 * s], [-0.12, 0.16 * s, -0.04 * s], [-0.08, -0.1 * s, 0], [-0.02, -0.04, 0]]),
            ...weapon([[-0.12, 0, -0.14], [-0.34, 0, -0.34], [-0.44, 0, -0.42], [-0.44, 0, -0.42], [-0.32, 0, -0.3], [-0.08, 0, -0.06]]),
            ...legs([fL, fR], [[0.06, 0, 0], [-0.12, 0, -0.04], [-0.2, 0, -0.06], [-0.2, 0, -0.06], [-0.14, 0, -0.04], [-0.03, 0, 0]]),
        ]),
        // An elemental cast: crouch and draw the weapon in, then brace and
        // thrust the head and weapon out level at the target, holding it.
        clip("blast", times, [
            t("root", [N, [0, -0.03 * c, -0.05], [0, -0.05 * c, -0.08], [0, 0.01, 0.04], [0, 0.02, 0.08], [0, 0.01, 0.05], [0, 0, 0.01], N]),
            r("thorax", [N, [0.1, 0, 0], [0.18 * c, 0, 0], [-0.08, 0, 0], [-0.12 * a, 0, 0], [-0.08, 0, 0], [-0.02, 0, 0], N]),
            head([[0.12, 0, 0], [0.2, 0.03 * s, 0], [-0.12, 0, 0], [-0.18 * a, 0, 0], [-0.12, 0, 0], [-0.02, -0.04, 0]]),
            ...weapon([[0.14, 0, 0.1], [0.24, 0, 0.16], [-0.2, 0, -0.14], [-0.3 * a, 0, -0.2], [-0.2, 0, -0.14], [-0.04, 0, -0.02]]),
            ...legs([fL, fR], [[0.08, 0, 0], [0.14, 0, 0], [-0.16, 0, -0.04], [-0.22, 0, -0.05], [-0.16, 0, -0.04], [-0.03, 0, 0]]),
            ...legs([mL, mR], [[0.06, 0, 0], [0.1, 0, 0], [-0.06, 0, 0], [-0.1, 0, 0], [-0.06, 0, 0], N]),
        ]),
        // A buff, ward or mending: lift the front of the body tall, weapon
        // raised, then settle. A moth beats its wings twice instead.
        clip("rise", times, [
            t("root", [N, [0, 0.02, -0.01], [0, 0.05 * (kind === "moth" ? 2.4 : 1), -0.02], [0, 0.07 * (kind === "moth" ? 2.4 : 1), -0.03], [0, 0.07 * (kind === "moth" ? 2.4 : 1), -0.03], [0, 0.05, -0.02], [0, 0.015, -0.01], N]),
            r("thorax", [N, [-0.08, 0, 0], [-0.2 * c, 0, 0], [-0.28, 0, 0], [-0.28 * a, 0, 0], [-0.2, 0, 0], [-0.06, 0, 0], N]),
            head([[-0.02, 0, 0], [-0.06, 0.04 * s, 0], [-0.1, 0, 0], [-0.1, -0.03 * s, 0], [-0.07, 0, 0], [-0.02, -0.04, 0]]),
            ...(kind === "moth"
                ? weapon([[-0.5, 0, -0.3], [0.5, 0, 0.2], [-0.56, 0, -0.32], [0.46, 0, 0.18], [-0.3, 0, -0.16], [-0.04, 0, -0.02]])
                : weapon([[-0.16, 0, -0.08], [-0.34, 0, -0.18], [-0.42, 0, -0.22], [-0.42, 0, -0.22], [-0.3, 0, -0.16], [-0.08, 0, -0.04]])),
            ...legs([fL, fR], [[-0.12, 0, -0.02], [-0.3, 0, -0.04], [-0.38, 0, -0.05], [-0.38, 0, -0.05], [-0.28, 0, -0.04], [-0.08, 0, 0]]),
        ]),
    ];
}

const SERPENT_BONES = ["spine", "chest", "neck", "head", "tail_1", "tail_2", "tail_3"];

function takesFor(type, family, profile, tuning, hasBone, handShare = 1) {
    if (type === "avian" && ["chest", "neck", "head", "wing_upper.L", "wing_upper.R", "thigh.L", "thigh.R", "tail_1"].every(hasBone)) return avianTakes(tuning);
    if (type === "bat" && ["chest", "neck", "head", "bat_wing_upper.L", "bat_wing_upper.R", "thigh.L", "thigh.R", "tail_1"].every(hasBone)) return avianTakes(tuning, "bat_wing_upper.L", "bat_wing_upper.R");
    if ((type === "insect" || type === "crab" || type === "moth") && ["thorax", "head", "abdomen", "leg_front_upper.L", "leg_rear_upper.L"].every(hasBone)) return arthropodTakes(tuning, type);
    // Serpent and swimmer banks have no limbs to lead with: the trunk and
    // tail carry their takes. Bats and bugs keep their single attack take.
    if (profile === "serpentine" || family === "serpentine" || family === "aquatic") {
        return SERPENT_BONES.every(hasBone) && (type === "biped" || type === "quadruped") ? serpentTakes(tuning) : null;
    }
    if (type === "quadruped") return quadrupedTakes(tuning);
    if (type === "biped") {
        // Some all-fours bears carry an upright skeleton for the core bank but
        // skin their mesh to the four-legged bones (front_upper, hind_upper...):
        // arm keys would move nothing they can see. Drive the bones they wear.
        if (hasBone("front_upper.L") && hasBone("front_upper.R") && hasBone("hind_upper.L") && hasBone("hind_upper.R")) return quadrupedTakes(tuning);
        // The other heavy bipeds are bears on all fours skinned to the upright
        // rig with no arm weights: all four legs hang off the thighs, which the
        // renderer pins to the floor. Arm keys would move nothing, and leg keys
        // or a sinking body buckle a planted leg. Play the four-legged takes
        // through the body only (root, pelvis, spine, head, tail) and never sink.
        if (profile === "heavy") {
            const takes = quadrupedTakes(tuning);
            for (const take of takes) {
                take.tracks = take.tracks.filter((track) => !/^(front|hind)_/.test(track.node) && hasBone(track.node));
                for (const track of take.tracks) {
                    if (track.path === "translation" && track.node === "root") {
                        track.values = track.values.map(([x, y, z]) => [x, Math.max(0, y), z]);
                    }
                }
            }
            return takes;
        }
        const takes = bipedTakes(tuning);
        // Where the hands carry almost no skin weight, the mesh hand hangs off
        // the hip or thigh: any arm swing leaves it behind and stretches the
        // forearm into a flat strip (gecko, monkey, turtle). Keep a quarter of
        // the swing there and let the body carry the move.
        if (handShare < DETACHED_HAND_SHARE) {
            for (const take of takes) for (const track of take.tracks) {
                if (track.path !== "rotation" || !track.node.startsWith("upper_arm.")) continue;
                const rest = track.values[0];
                track.values = track.values.map((value) => value.map((v, axis) => Number((rest[axis] + (v - rest[axis]) * DETACHED_HAND_ARM_SCALE).toFixed(5))));
            }
        }
        return takes;
    }
    return null;
}

/**
 * glTF CUBICSPLINE output ([in-tangent, value, out-tangent] per key) through
 * the given keys, matching the studio-polished curves of the core bank.
 * Tangents are Catmull-Rom slopes, clamped flat at every turning point and at
 * both ends, so a pose never overshoots the key it was reviewed at.
 */
function cubicSplineValues(times, values, width) {
    const count = times.length, out = [];
    for (let k = 0; k < count; k++) {
        const slope = [];
        for (let c = 0; c < width; c++) {
            if (k === 0 || k === count - 1) { slope.push(0); continue; }
            const before = values[k * width + c] - values[(k - 1) * width + c];
            const after = values[(k + 1) * width + c] - values[k * width + c];
            slope.push(before * after <= 0 ? 0 : (values[(k + 1) * width + c] - values[(k - 1) * width + c]) / (times[k + 1] - times[k - 1]));
        }
        out.push(...slope, ...values.slice(k * width, (k + 1) * width), ...slope);
    }
    return out;
}

const DETACHED_HAND_SHARE = 0.08;
const DETACHED_HAND_ARM_SCALE = 0.25;

/** Share of the arm chain's skin weight (upper_arm, forearm, hand) that sits on the hands. */
function handWeightShare(json, bin) {
    let hand = 0, arm = 0;
    for (const node of json.nodes) {
        if (node.skin === undefined || node.mesh === undefined) continue;
        const names = json.skins[node.skin].joints.map((joint) => json.nodes[joint].name ?? "");
        for (const primitive of json.meshes[node.mesh].primitives) {
            if (primitive.attributes.JOINTS_0 === undefined || primitive.attributes.WEIGHTS_0 === undefined) continue;
            const joints = readVec4(json, bin, primitive.attributes.JOINTS_0);
            const weights = readVec4(json, bin, primitive.attributes.WEIGHTS_0);
            for (let i = 0; i < joints.count; i++) for (let k = 0; k < 4; k++) {
                const w = weights.get(i, k);
                if (w <= 0) continue;
                const name = names[joints.get(i, k)] ?? "";
                if (/^(upper_arm|forearm|hand)\./.test(name)) arm += w;
                if (/^hand\./.test(name)) hand += w;
            }
        }
    }
    return arm > 0 ? hand / arm : 1;
}

/** Reads a VEC4 (or, with width, SCALAR/VECn) accessor (plain or EXT_meshopt_compression) as get(vertex, component), weights normalized to 0..1. */
function readVec4(json, bin, accessorIndex, width = 4) {
    const accessor = json.accessors[accessorIndex];
    const view = json.bufferViews[accessor.bufferView];
    const ext = view.extensions?.EXT_meshopt_compression;
    const size = { 5121: 1, 5123: 2, 5126: 4 }[accessor.componentType];
    let bytes;
    if (ext) {
        bytes = new Uint8Array(ext.count * ext.byteStride);
        const start = ext.byteOffset ?? 0;
        MeshoptDecoder.decodeGltfBuffer(bytes, ext.count, ext.byteStride, bin.subarray(start, start + ext.byteLength), ext.mode, ext.filter);
    } else {
        const start = view.byteOffset ?? 0;
        bytes = bin.subarray(start, start + view.byteLength);
    }
    const stride = view.byteStride ?? ext?.byteStride ?? size * width;
    const offset = accessor.byteOffset ?? 0;
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const scale = accessor.componentType === 5126 ? 1 : accessor.normalized ? (size === 1 ? 255 : 65535) : 1;
    const read = size === 1 ? (at) => data.getUint8(at) : size === 2 ? (at) => data.getUint16(at, true) : (at) => data.getFloat32(at, true);
    return { count: accessor.count, get: (i, k) => read(offset + i * stride + k * size) / scale };
}

/** Pets whose core bank carries a hand-repaired attack (author-all-pet-animations
 * bankFor) keep it: the solved arm angles assume the shared biped bind pose. */
const HAND_REPAIRED_ATTACK_IDS = new Set(["legendary-9"]);

/** Pets whose forepaw fur and claws are skinned partly to the neck, chest or
 * the other paw: a full paw lift tears those pieces off and leaves them on
 * the floor (review sheets, 2026-12-11). Their takes lift the forelegs less. */
const TANGLED_FORELEG_SCALE = new Map([["starter-lightning-l", 0.4], ["starter-earth-l", 0.55]]);

async function appendTakes(pet, manifest, remove = false) {
    const id = pet.id;
    // The four showcase pets play from their reviewed showdown-v2 files; the
    // roster copies under the same id are never loaded, so write the runtime file.
    const showcase = INDIVIDUAL_PET_ANIMATION_MODEL_IDS.has(id);
    const path = showcase ? resolve(dirname(modelPath("rare-0")), "..", "showdown-v2", `${id}.glb`) : modelPath(id);
    const parsed = parseGlb(await readFile(path), id);
    const json = structuredClone(parsed.json);
    const takeNames = new Set(PET_TECHNIQUE_TAKES);
    const prior = json.extras?.techniqueTakeBoundary;
    const boundary = prior ?? {
        binLength: parsed.bin.byteLength,
        // The declared buffer length can be the unpadded byte count (the BIN
        // chunk is padded to 4): keep it so --remove restores the exact file.
        bufferByteLength: parsed.json.buffers?.[0]?.byteLength ?? parsed.bin.byteLength,
        accessorCount: json.accessors?.length ?? 0,
        bufferViewCount: json.bufferViews?.length ?? 0,
    };
    const sourceBin = parsed.bin.subarray(0, boundary.binLength);
    json.accessors = (json.accessors ?? []).slice(0, boundary.accessorCount);
    json.bufferViews = (json.bufferViews ?? []).slice(0, boundary.bufferViewCount);
    json.animations = (json.animations ?? []).filter((animation) => !takeNames.has(animation.name));
    invariant(json.animations.every((animation) => animation.samplers.every((sampler) => sampler.input < boundary.accessorCount && sampler.output < boundary.accessorCount)),
        `${id}: a core clip reads past the take boundary`);

    const nodeByName = new Map(json.nodes.map((node, index) => [node.name, index]));
    const type = rigType(new Set(nodeByName.keys()));
    const profile = manifest.entries[id]?.profile ?? starterProfile(id);
    const family = petCombatFamily({ name: pet.name, profile });
    const handShare = type === "biped" ? handWeightShare(json, sourceBin) : 1;
    // A hand-repaired attack keeps its solved arms: its takes move the body
    // only (root, pelvis, spine, head, tail), never an arm or a leg.
    const trunkOnly = (list) => list && list.map((take) => ({ ...take, tracks: take.tracks.filter((track) => /^(root|pelvis|spine|chest|neck|head|tail_\d)$/.test(track.node) && nodeByName.has(track.node)) }));
    const foreleg = TANGLED_FORELEG_SCALE.get(id);
    const gentleForelegs = (list) => list && foreleg ? list.map((take) => ({ ...take, tracks: take.tracks.map((track) =>
        track.path === "rotation" && /^front_upper\./.test(track.node) ? { ...track, values: track.values.map((key) => key.map((v) => v * foreleg)) } : track) })) : list;
    const takes = remove ? [] : HAND_REPAIRED_ATTACK_IDS.has(id)
        ? trunkOnly(quadrupedTakes(tuningFor(pet, family, profile)))
        : gentleForelegs(takesFor(type, family, profile, tuningFor(pet, family, profile), (bone) => nodeByName.has(bone), handShare));
    if (remove && !prior) return { id, skipped: "no move takes" };
    if (!takes) return { id, skipped: `${type}/${family}` };

    const chunks = [{ offset: 0, bytes: sourceBin }];
    let byteLength = sourceBin.byteLength;
    const addAccessor = (array, accessorType, options = {}) => {
        const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
        const offset = align4(byteLength);
        chunks.push({ offset, bytes });
        json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength });
        byteLength = offset + bytes.byteLength;
        const width = accessorType === "VEC4" ? 4 : accessorType === "VEC3" ? 3 : 1;
        const accessor = { bufferView: json.bufferViews.length - 1, componentType: 5126, count: array.length / width, type: accessorType };
        if (options.min) accessor.min = options.min;
        if (options.max) accessor.max = options.max;
        json.accessors.push(accessor);
        return json.accessors.length - 1;
    };
    for (const take of takes) {
        const input = addAccessor(new Float32Array(take.times), "SCALAR", { min: [take.times[0]], max: [take.times.at(-1)] });
        const samplers = [], channels = [];
        for (const track of take.tracks) {
            const nodeIndex = nodeByName.get(track.node);
            invariant(nodeIndex !== undefined, `${id}/${take.name}: missing bone ${track.node}`);
            invariant(track.values.length === take.times.length, `${id}/${take.name}/${track.node}: keyframe count mismatch`);
            const node = json.nodes[nodeIndex];
            let values, accessorType;
            if (track.path === "rotation") {
                const bind = new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])).normalize();
                values = track.values.flatMap((euler) => bind.clone()
                    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler, "XYZ")))
                    .normalize().toArray());
                accessorType = "VEC4";
            } else {
                const bind = node.translation ?? [0, 0, 0];
                values = track.values.flatMap((delta) => bind.map((value, axis) => value + delta[axis]));
                accessorType = "VEC3";
            }
            invariant(values.every(Number.isFinite), `${id}/${take.name}/${track.node}: non-finite keyframe`);
            const width = accessorType === "VEC4" ? 4 : 3;
            if (width === 4) {
                // Keep neighbouring quaternions in one hemisphere so the cubic
                // never takes the long way round.
                for (let k = 4; k < values.length; k += 4) {
                    const dot = values[k] * values[k - 4] + values[k + 1] * values[k - 3] + values[k + 2] * values[k - 2] + values[k + 3] * values[k - 1];
                    if (dot < 0) for (let c = 0; c < 4; c++) values[k + c] = -values[k + c];
                }
            }
            const output = addAccessor(new Float32Array(cubicSplineValues(take.times, values, width)), accessorType);
            samplers.push({ input, output, interpolation: "CUBICSPLINE" });
            channels.push({ sampler: samplers.length - 1, target: { node: nodeIndex, path: track.path } });
        }
        // Wings keep beating through the move: reuse the attack's own reviewed
        // wing curves (same keyframe data, same length as every take) rather
        // than leaving them locked at the bind pose.
        const attack = json.animations.find((animation) => animation.name === "attack");
        const taken = new Set(channels.map((channel) => `${channel.target.node}:${channel.target.path}`));
        for (const channel of attack?.channels ?? []) {
            if (!/wing/i.test(json.nodes[channel.target.node]?.name ?? "")) continue;
            if (taken.has(`${channel.target.node}:${channel.target.path}`)) continue;
            const source = attack.samplers[channel.sampler];
            const length = json.accessors[source.input].max?.[0] ?? 0;
            if (Math.abs(length - take.times.at(-1)) < 1e-3) {
                samplers.push({ ...source });
            } else {
                // A showcase bank's attack runs to its own length: stretch the
                // same wing keys onto the take's clock (only the times change).
                invariant(length > 0, `${id}/${take.name}: attack wing curve has no length`);
                const keys = readVec4(json, sourceBin, source.input, 1);
                const scale = take.times.at(-1) / length;
                const times = Float32Array.from({ length: keys.count }, (_, i) => keys.get(i, 0) * scale);
                const input = addAccessor(times, "SCALAR", { min: [times[0]], max: [times.at(-1)] });
                samplers.push({ ...source, input });
            }
            channels.push({ sampler: samplers.length - 1, target: { ...channel.target } });
        }
        json.animations.push({ name: take.name, samplers, channels });
    }
    json.extras = { ...(json.extras ?? {}), techniqueTakeBoundary: boundary, techniqueTakes: takes.map((take) => take.name) };
    // --remove: back to the file the core bank wrote, byte for byte.
    if (remove) {
        delete json.extras.techniqueTakeBoundary;
        delete json.extras.techniqueTakes;
    }
    // Resize only the embedded buffer: delivered models also carry an
    // EXT_meshopt_compression fallback buffer that must survive untouched.
    json.buffers = [{ ...(json.buffers?.[0] ?? {}), byteLength: remove ? (boundary.bufferByteLength ?? boundary.binLength) : align4(byteLength) }, ...(json.buffers ?? []).slice(1)];
    const binary = new Uint8Array(align4(byteLength));
    for (const chunk of chunks) binary.set(chunk.bytes, chunk.offset);
    const encoded = encodeGlb(json, binary);
    await writeFile(path, encoded);

    // The roster manifest describes the roster copies, not the showcase files.
    const entry = showcase ? undefined : manifest.entries[id];
    if (entry) {
        entry.sha256 = createHash("sha256").update(encoded).digest("hex").toUpperCase();
        if (entry.validation) {
            entry.validation.bytes = encoded.byteLength;
            entry.validation.animations = json.animations.length;
        }
        if (entry.animationBank) entry.animationBank.clips = json.animations.map((animation) => animation.name);
    }
    return { id, rig: type, family, handShare: Number(handShare.toFixed(3)), takes: takes.map((take) => take.name), animations: json.animations.length, bytes: encoded.byteLength };
}

const ids = process.argv.slice(2);
invariant(ids.length > 0, "Name the pet ids to give move takes, or pass --all.");
const catalog = [...rawPetPool, ...STARTER_PETS.map((option) => option.pet), ...STARTER_EVOLUTIONS];
// The four showcase pets keep their individual core banks (the takes are
// appended past the boundary and --remove restores the exact bytes), so they
// get the move takes too instead of falling back to the generic pose.
const selected = catalog.filter((pet) => ids.includes("--all") || ids.includes(pet.id));
invariant(selected.length > 0, "No authored pet ids matched.");
await MeshoptDecoder.ready;
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const results = [];
const remove = ids.includes("--remove");
for (const pet of selected) results.push(await appendTakes(pet, manifest, remove));
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(results, null, 2));
