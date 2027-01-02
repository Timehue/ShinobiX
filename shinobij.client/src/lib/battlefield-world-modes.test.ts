import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { runtimeProfile, worldRuntimeAiProfile } from "../../../api/missions/_world-ai-fight";
import { HOLDOUT_STAGE_NAMES, holdoutBossPlan } from "../../../shared/bandit-holdout";
import { validateBossTransformationPlan } from "../../../shared/boss-transformations";
import { MANHUNT_NAMES, MANHUNT_OPENINGS } from "../../../shared/manhunt";
import { MERCHANT_FOE_NAMES } from "../../../shared/merchant-run";
import { MESSENGER_GUARD_NAME, MESSENGER_MINDER_NAME } from "../../../shared/sealed-messenger";
import { SMUGGLER_HAZARDS } from "../../../shared/smuggler-run";
import { MASTERS } from "../../../shared/wandering-master";
import { wkopNames } from "../../../shared/weekly-operation";
import { battlefieldAiSprite, defaultAiRivalSprite } from "./battlefield-actor-art";
import { battleMotionArt } from "./battlefield-motion-art";
import { inferSpriteKind, inferSpriteNativeFacing } from "./battlefield-sprite";

const client = new URL("../../", import.meta.url);
const server = readFileSync(new URL("../api/missions/_world-ai-fight.ts", client), "utf8");
const week = wkopNames("2026-W52");
const named = (kind: string) => ["/portraits/" + kind + ".webp", kind, "/combat-actors/named/" + kind + "-idle.webp"] as const;
const thug = (role: string, page = "bandit-" + role) => ["/portraits/pve/" + role + ".webp", page, undefined] as const;
const patrol = ["/portraits/wanderer-patrol.webp", "patrol", "/underground/wanderer-patrol-v1.webp"] as const;
const chief = ["/portraits/holdout-chief.webp", "holdout-chief-breach-hammer", "/combat-actors/forms/holdout-chief-breach-hammer.webp"] as const;

type Face = readonly [portrait: string, page: string, body: string | undefined];
type Fight = [variant: string, name: string, face: Face];
/** Every id template the server seals for these modes, with every value its middle part can take. */
const MODES: Record<string, Fight[]> = {
    "world-merchant-${fight.foe}-${request.sector}": [
        ["guard", MERCHANT_FOE_NAMES.guard, named("caravan-guard")], ["bandits", MERCHANT_FOE_NAMES.bandits, thug("bandit", "bandit")],
    ],
    "world-weekly-op-${fight.archetype}-${request.sector}": [
        ["bruiser", week.guard, thug("bruiser")], ["boss", week.captain, named("weekly-captain")],
    ],
    "world-holdout-${fight.stage.kind}-${request.sector}": [
        ["sentry", "The Roving Sentry", named("cellar-sentry")], ["gate", HOLDOUT_STAGE_NAMES.gate, thug("bruiser")],
        ["lookout", HOLDOUT_STAGE_NAMES.lookout, thug("skirmisher")], ["boss", HOLDOUT_STAGE_NAMES.boss, chief],
    ],
    "world-master-${fight.stage}-${request.sector}": ["road", "last"].flatMap((stage): Fight[] => [
        [stage, MASTERS.genzo.name, named("wandering-master")], [stage, MASTERS.rokuro.name, named("wandering-master-rokuro")],
        [stage, MASTERS.toma.name, named("wandering-master-toma")],
    ]),
    "world-messenger-${fight.foe}-${request.sector}": [
        ["guard", MESSENGER_GUARD_NAME, named("messenger-guard")], ["minder", MESSENGER_MINDER_NAME, thug("bruiser")],
    ],
    "world-infiltration-${request.sector}": [["", "The Key-room Sentry", named("cellar-sentry")]],
    "world-manhunt-${fight.opening}-${request.sector}": Object.keys(MANHUNT_OPENINGS).flatMap((opening) => MANHUNT_NAMES.map((name): Fight => [opening, name, named("manhunt-deserter")])),
    "world-smuggler-${fight.hazard}-${request.sector}": Object.entries(SMUGGLER_HAZARDS).map(([hazard, { name }]): Fight => [hazard, name, hazard === "patrol" ? patrol : thug("bandit", "bandit")]),
};

const shipped = (path: string) => existsSync(new URL((path.startsWith("/src/") ? "." : "./public") + path.replace(/\?.*/, ""), client));

test("every fighter of the missions and world events has their own face, body and action page", () => {
    for (const [template, fights] of Object.entries(MODES)) {
        assert.ok(server.includes("runtimeProfile(`" + template + "`"), template + " is no longer an id the server seals");
        for (const [variant, name, [portrait, page, body]] of fights) {
            const id = template.replace(/\$\{fight[^}]+\}/, variant).replace("${request.sector}", "42");
            const label = id + " " + name;
            const { avatarImage, ...profile } = runtimeProfile(id, name, 70, 4, "bruiser", true) as unknown as Record<string, unknown>;
            assert.equal(avatarImage, portrait, label);
            assert.deepEqual(profile, { ...worldRuntimeAiProfile(id, name, 70, 4, "bruiser", true) }, label + ": the portrait changed the fight");
            assert.ok(shipped(portrait), portrait);
            // A fight begun before portraits were sealed still names its fighter by id: the screen has only initials then.
            for (const seen of [portrait, "KU"]) {
                const resolved = battlefieldAiSprite(id, undefined, { name, portrait: seen })!;
                assert.notEqual(resolved, defaultAiRivalSprite(), label);
                // The test loader serves a bundled body from /assets/; the thugs' files all live in one folder.
                const sprite = resolved.replace(/^\/assets\//, "/src/assets/combat-actors/pve/");
                if (body) assert.equal(sprite, body, label);
                assert.ok(shipped(sprite), sprite);
                assert.equal(inferSpriteKind(sprite), "humanoid", sprite);
                assert.equal(inferSpriteNativeFacing(sprite), "left", sprite);
                const art = battleMotionArt(sprite, id);
                assert.equal(art?.id, page, label);
                assert.ok(shipped(art!.url), art!.url);
            }
        }
    }
});

test("the other world fights keep the face they had", () => {
    for (const id of ["world-patrol-7", "world-wanderer-w-18-21011-1", "world-bounty-hunter", "world-coast-patrol-scout"]) {
        assert.equal((runtimeProfile(id, "Someone", 40, 0, "bruiser") as unknown as Record<string, unknown>).avatarImage, undefined, id);
    }
});

test("the holdout chief's body follows the form, whichever forms he still has", () => {
    for (const powder of [true, false]) {
        const plan = holdoutBossPlan(powder);
        assert.deepEqual(validateBossTransformationPlan(plan), []);
        assert.deepEqual(plan.phases.map((phase) => phase.id), ["stockade-guard", "breach-hammer", ...(powder ? ["powder-fury"] : [])]);
        for (const { id, sprite } of plan.phases) {
            assert.equal(sprite, `/combat-actors/forms/holdout-chief-${id}.webp`);
            assert.ok(shipped(sprite!), sprite);
            const art = battleMotionArt(sprite!);
            assert.equal(art?.id, "holdout-chief-" + id);
            assert.ok(shipped(art!.url), art!.url);
        }
    }
});
