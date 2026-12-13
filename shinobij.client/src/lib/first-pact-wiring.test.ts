import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BATTLE_SCREENS, RESTORABLE_SCREENS, isUnresolvedBattle } from "./screen-guards";
import { FIRST_PACT_NPCS, isFirstPactWalkable } from "./first-pact-world.js";
import { FIRST_PACT_INTERIORS, firstPactInteriorExit } from "./first-pact-interiors.js";
import { firstPactDistrictAt } from "../../../shared/first-pact-contract.js";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const hub = readFileSync(new URL("../screens/CentralHub.tsx", import.meta.url), "utf8");
const server = readFileSync(new URL("../../../server-api-routes.ts", import.meta.url), "utf8");

test("The Six Shrines is lazy-mounted from the Celestial Tower at its shared entry level", () => {
    assert.match(app, /const FirstPact = lazyWithRetry\(\(\) => import\("\.\/screens\/FirstPactJourney"\)/);
    assert.match(app, /screen === "firstPact"[\s\S]{0,500}<FirstPact/);
    assert.match(app, /<FirstPact[\s\S]{0,500}onExit=\{\(\) => setScreen\("centralHub"\)\}/);
    assert.match(app, /<FirstPact[\s\S]{0,500}onBattleActiveChange=\{setPetBattleActive\}/);
    assert.match(app, /<FirstPact[\s\S]{0,500}onVersionedCharacter=\{commitVersionedCharacter\}/,
        "completion must adopt its authoritative reward character and version together");
    assert.match(hub, /disabled=\{character\.level < FIRST_PACT_MIN_LEVEL\}/);
    assert.match(hub, /setScreen\("firstPact"\)/);
    assert.match(hub, /travel into the past with four companions/i);
});

test("The First Pact survives refresh but locks navigation only during its embedded battle", () => {
    assert.equal(RESTORABLE_SCREENS.has("firstPact"), true);
    assert.equal(BATTLE_SCREENS.has("firstPact"), true);
    const signals = {
        screen: "firstPact" as const,
        raidBattleKind: "none",
        pvpBattleId: "",
        pvpBattleResolved: false,
        endlessBattleActive: false,
        pendingArenaStoryBattle: false,
        pendingEventEncounter: false,
        activeDungeonEvent: false,
        hollowGateTileGameActive: false,
        pendingPetBattle: false,
        arenaBattleActive: false,
        petBattleActive: false,
        missionBattleActive: false,
    };
    assert.equal(isUnresolvedBattle(signals), false);
    assert.equal(isUnresolvedBattle({ ...signals, petBattleActive: true }), true);
});

test("both First Pact server routes are mounted in the production server", () => {
    assert.match(server, /import firstPactStateHandler from '\.\/api\/first-pact\/state\.js'/);
    assert.match(server, /route\('\/first-pact\/state',\s+firstPactStateHandler\)/);
    assert.match(server, /route\('\/pet\/showdown',\s+petShowdownHandler\)/);
});

test("a lost campaign fight is answered by the opponent, not by silence", () => {
    // The shared battle component only renders an aftermath line if a mode
    // supplies one, so a mode has to hand it over at the mount site.
    const battleComponent = readFileSync(new URL("../components/PetShowdownBattle.tsx", import.meta.url), "utf8");
    assert.match(battleComponent, /resultNote\?: \(outcome: "win" \| "loss"\) => string \| null \| undefined;/);
    assert.match(battleComponent, /showdown-result-note/);
    const showdownCss = readFileSync(new URL("../screens/PetShowdown.css", import.meta.url), "utf8");
    assert.match(showdownCss, /\.showdown-result-note \{/);
});

test("the Court Arbiter stands in the High Court, off every door", () => {
    const arbiter = FIRST_PACT_NPCS.find((npc) => npc.id === "court-arbiter");
    assert.ok(arbiter, "the campaign's antagonist must exist as a person in the city");
    assert.equal(firstPactDistrictAt(arbiter.position), "high-court");
    assert.equal(isFirstPactWalkable(arbiter.position.x, arbiter.position.y), true);
    // Standing on a door hides the NPC and buries an enterable building.
    for (const interior of FIRST_PACT_INTERIORS) {
        const door = firstPactInteriorExit(interior);
        assert.ok(
            door.x !== arbiter.position.x || door.y !== arbiter.position.y,
            `the Arbiter is standing on ${interior.id}'s door`,
        );
    }
});

test("Court standing can no longer be spent: the finding route is closed", () => {
    const api = readFileSync(new URL("./first-pact-api.ts", import.meta.url), "utf8");
    assert.match(api, /"enter-finding", \{ writId \}/);
    // The Court campaign is closed (owner ruling 2026-12-06): the route refuses
    // the finding outright, so no endpoint can spend standing on it any more.
    const route = readFileSync(new URL("../../../api/first-pact/state.ts", import.meta.url), "utf8");
    const routeState = readFileSync(new URL("../../../api/first-pact/_state.ts", import.meta.url), "utf8");
    assert.match(routeState, /FIRST_PACT_COURT_CAMPAIGN_ACTIONS[^;]*"enter-finding"/);
    assert.match(route, /if \(FIRST_PACT_COURT_CAMPAIGN_ACTIONS\.has\(action\)\) \{\s*\r?\n\s*return res\.status\(410\)/);
    assert.doesNotMatch(route, /enterFirstPactFindingForPlayer/);
});

test("the Court's mirrored roster is built on the server, from pets it verified", () => {
    const showdown = readFileSync(new URL("../../../api/pet/showdown.ts", import.meta.url), "utf8");
    // Derived from `chosen`, which this handler has already proved the player
    // owns and is not busy with. A roster off the request body would let the
    // player choose what the Arbiter brings.
    assert.match(showdown, /firstPactMirrorRoster\(\s*\r?\n?\s*chosen as unknown/);
    assert.doesNotMatch(showdown, /firstPactMirrorRoster\(\s*body\./);
    assert.match(showdown, /expectedFirstPactStandingCourtRound\(progress\)/);
    // The one settlement that must run on a loss as well.
    assert.match(showdown, /settleBoundCourtOutcome\(playerName,[\s\S]*?session\.outcome/);
    const settlement = readFileSync(new URL("../../../api/first-pact/_pending-run-battle.ts", import.meta.url), "utf8");
    assert.match(settlement, /if \(sitting\) return settleFirstPactStandingCourtBattle\(playerName, sitting\.id, outcome, proof\)/);
    // And the sessions stay reward-ineligible like every other one here.
    assert.match(showdown, /rewardEligible: false/);
    const state = readFileSync(new URL("../../../api/first-pact/_state.ts", import.meta.url), "utf8");
    assert.match(state, /export async function settleFirstPactStandingCourtBattle/);
});
