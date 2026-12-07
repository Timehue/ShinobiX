import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";
import { BATTLE_SCREENS, RESTORABLE_SCREENS, isUnresolvedBattle } from "./screen-guards";
import { FIRST_PACT_NPCS, isFirstPactWalkable } from "./first-pact-world.js";
import { FIRST_PACT_INTERIORS, firstPactInteriorExit } from "./first-pact-interiors.js";
import { firstPactDistrictAt } from "../../../shared/first-pact-contract.js";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const hub = readFileSync(new URL("../screens/CentralHub.tsx", import.meta.url), "utf8");
const firstPact = ["../screens/FirstPact.tsx", "../screens/first-pact/narrative.ts", "../screens/first-pact/FirstPactCrossingPanel.tsx"]
    .map((path) => readFileSync(new URL(path, import.meta.url), "utf8")).join("\n");
const preview = readFileSync(new URL("../firstpactpreview.tsx", import.meta.url), "utf8");
const criticCapture = readFileSync(new URL("../../scripts/capture-first-pact-critic.mjs", import.meta.url), "utf8");
const highCourtReliability = readFileSync(new URL("../../scripts/capture-first-pact-high-court-reliability.mjs", import.meta.url), "utf8");
const visualVerification = readFileSync(new URL("../../scripts/verify-first-pact-visual.mjs", import.meta.url), "utf8");
const server = readFileSync(new URL("../../../server-api-routes.ts", import.meta.url), "utf8");

test("The Six Shrines is lazy-mounted from the Celestial Tower at its shared entry level", () => {
    assert.match(app, /const FirstPact = lazyWithRetry\(\(\) => import\("\.\/screens\/FirstPactJourney"\)/);
    assert.match(app, /screen === "firstPact"[\s\S]{0,500}<FirstPact/);
    assert.match(app, /<FirstPact[\s\S]{0,500}onExit=\{\(\) => setScreen\("centralHub"\)\}/);
    assert.match(app, /<FirstPact[\s\S]{0,500}onBattleActiveChange=\{setPetBattleActive\}/);
    assert.match(app, /<FirstPact[\s\S]{0,500}onVersionedCharacter=\{commitVersionedCharacter\}/,
        "completion must adopt its authoritative reward character and version together");
    assert.match(firstPact, /applyGrantCharacter\(result, requestAccount\)/);
    assert.match(firstPact, /!mountedRef\.current[\s\S]{0,240}accountNameRef\.current[\s\S]{0,240}result\.character\.name/,
        "late or foreign completion responses must not cross an account boundary");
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

test("the lower kennel court closes obsolete ground cutouts beneath the boulevard layer", () => {
    const lowerCourt = firstPact.match(/function drawLowerKennelCivicCourt[\s\S]*?function drawBondingCedar/)?.[0];
    assert.ok(lowerCourt, "the lower kennel court draw pass must remain present");
    assert.match(lowerCourt, /court\.rect\(sx\(17\.2\), sy\(41\.95\), 2\.85 \* size, 1\.72 \* size\)/);
    assert.match(lowerCourt, /court\.rect\(sx\(22\.95\), sy\(41\.95\), 3\.05 \* size, 2 \* size\)/);
    assert.match(lowerCourt, /drawWesternWardCobbles\(context, camera, court, \{ x: 12\.15, y: 41\.8, width: 13\.85, height: 8\.55 \}\)/);
    assert.match(firstPact, /drawLowerKennelCivicCourt\(context, camera\);\s*drawKennelBoulevardJunctions\(context, camera\);/);
});

test("the infirmary service court covers the boulevard lip without replacing its route", () => {
    const infirmaryGround = firstPact.match(/function drawKennelInfirmaryGround[\s\S]*?function drawKennelFootpaths/)?.[0];
    assert.ok(infirmaryGround, "the infirmary ground pass must remain present");
    assert.match(infirmaryGround, /serviceCourt\.moveTo\(sx\(9\.55\), sy\(45\.28\)\)/);
    assert.match(infirmaryGround, /serviceCourt\.lineTo\(sx\(15\.08\), sy\(46\.2\)\)/);
    assert.match(infirmaryGround, /connector\.rect\(sx\(8\), sy\(45\.25\), 2 \* size, 6\.75 \* size\)/);
    assert.match(infirmaryGround, /tile !== FirstPactTile\.Road && tile !== FirstPactTile\.Kennel/);
    assert.match(firstPact, /drawKennelInfirmaryGround\(context, camera\)[\s\S]*?drawKennelBoulevardJunctions\(context, camera\);/);
});

test("the handler lodge uses a localized substrate that architecture overpaints", () => {
    const lodgeLot = firstPact.match(/function drawHandlerLodgeLotGround[\s\S]*?function drawCentralKennelLotFields/)?.[0];
    assert.ok(lodgeLot, "the localized handler-lodge substrate must remain present");
    assert.match(lodgeLot, /lodgeLot\.moveTo\(sx\(10\.68\), sy\(38\.58\)\)/);
    assert.match(lodgeLot, /lodgeLot\.lineTo\(sx\(9\.85\), sy\(42\.22\)\)/);
    assert.match(lodgeLot, /lodgeLot\.lineTo\(sx\(15\.92\), sy\(43\.06\)\)/);
    assert.match(lodgeLot, /tile !== FirstPactTile\.Kennel && tile !== FirstPactTile\.Road/);
    assert.doesNotMatch(lodgeLot, /isFirstPactWalkable/);
    assert.doesNotMatch(firstPact, /lots\.moveTo\(sx\(10\.86\), sy\(35\.2\)\)/);
    assert.match(firstPact, /drawCentralKennelLotFields\(context, camera\);\s*drawHandlerLodgeLotGround\(context, camera\);/);
    assert.match(firstPact, /drawKennelFootpaths\(context, camera\);[\s\S]*?drawArchitecture\(context, camera,/);
});

test("the lower Aqueduct render follows bridge, bank, minimap, and proof truth", () => {
    const crossingDispatch = firstPact.match(/function isCanalCrossingTile[\s\S]*?const KENNEL_BOULEVARD_SHOULDER/)?.[0];
    assert.ok(crossingDispatch, "the canal crossing dispatch must remain present");
    assert.match(crossingDispatch, /firstPactTileAt\(x, y\) === FirstPactTile\.Bridge/);
    assert.doesNotMatch(crossingDispatch, /if \(x < 28|return y >= 27|y >= 43|y <= 46/, "Aqueduct decks cannot return to coordinate-only bridge paint");

    const boulevard = firstPact.match(/function drawKennelBoulevardJunctions[\s\S]*?const WESTERN_WARD_COBBLES/)?.[0];
    assert.ok(boulevard, "the boulevard render must remain present");
    assert.match(boulevard, /const aqueductNonRoute = new Path2D\(\)/);
    assert.match(boulevard, /\(aqueduct\.deck\.y - aqueduct\.control\.y\) \* size/);
    assert.match(boulevard, /aqueduct\.westBankSouth\.y \+ aqueduct\.westBankSouth\.height - deckBottom/);
    assert.match(boulevard, /globalCompositeOperation = "destination-out"/);
    assert.doesNotMatch(firstPact, /drawAqueductCivicBoulevardPavers/, "the deck cannot be reconstructed as a rectangular paver plate");
    assert.match(firstPact, /drawKennelFootpaths\(context, camera\);\s*drawBellQuarterPlantings\(context, camera\);/);

    const infrastructure = firstPact.match(/function drawAqueductCivicBoulevardInfrastructure[\s\S]*?function drawGardensAqueductEmbankment/)?.[0];
    assert.ok(infrastructure, "the lower Aqueduct needs a dedicated infrastructure pass");
    assert.match(infrastructure, /FIRST_PACT_AQUEDUCT_CIVIC_CROSSING/);
    assert.match(infrastructure, /const bankSegments/);
    assert.match(infrastructure, /Dark, chamfered mouths show the water continuing beneath the deck/);
    assert.match(infrastructure, /discrete low parapet blocks alone identify the bridge silhouette/);
    assert.match(
        firstPact,
        /drawGardensAqueductEmbankment\(context, camera\);\s*drawAqueductCentralCivicCrossing\(context, camera\);\s*drawAqueductCivicBoulevardInfrastructure\(context, camera\);\s*drawMarketCanalInfrastructure\(context, camera\);/,
    );

    const minimap = firstPact.match(/function renderMinimap[\s\S]*?function firstPactEpilogue/)?.[0];
    assert.ok(minimap, "the minimap render must remain present");
    assert.match(minimap, /tile === FirstPactTile\.Water[\s\S]{0,100}TILE_PALETTE\[FirstPactTile\.Water\]\.base[\s\S]{0,100}!isFirstPactWalkable/);
    for (const layer of ["civic-boulevard-deck", "collision-backed-banks", "banked-sluice-control"]) {
        assert.match(firstPact, new RegExp(`"${layer}"`), `${layer} must be represented in post-render proof`);
        assert.match(criticCapture, new RegExp(`"${layer}"`), `${layer} must be required by the Aqueduct capture gate`);
    }
    assert.match(firstPact, /aqueductLayers,/);
});

test("the central Aqueduct capture proves the real bridge without hiding the adjacent world", () => {
    const bridgeDeck = firstPact.match(/function drawBridgeDeck[\s\S]*?function drawCanalWater/)?.[0];
    assert.ok(bridgeDeck, "the shared bridge-deck renderer must remain present");
    assert.match(bridgeDeck, /FIRST_PACT_AQUEDUCT_CENTRAL_CROSSING\.deck/);
    assert.match(bridgeDeck, /drawRoadPavers\(context, x, y, screenX, screenY, architectureScope\)/);

    const infrastructure = firstPact.match(/function drawAqueductCentralCivicCrossing[\s\S]*?function drawAqueductCivicBoulevardInfrastructure/)?.[0];
    assert.ok(infrastructure, "the central bridge needs a dedicated infrastructure pass");
    assert.match(infrastructure, /FIRST_PACT_AQUEDUCT_CENTRAL_CROSSING/);
    assert.match(infrastructure, /const mouths = \[/);
    assert.match(infrastructure, /for \(const abutment of crossing\.abutments\)/);
    assert.match(infrastructure, /Low segmented curbs identify the span/);
    assert.doesNotMatch(infrastructure, /fillRect\(deckLeft, bridgeTop/, "the central bridge cannot be rebuilt as a giant render-only plate");

    for (const layer of [
        "tile-authoritative-central-deck",
        "continuous-central-water-mouths",
        "four-central-bank-abutments",
        "two-low-central-curbs",
        "world-aligned-central-boulevard",
        "open-central-avatar-clearance",
    ]) {
        assert.match(firstPact, new RegExp(`"${layer}"`), `${layer} must be represented in post-render proof`);
        assert.match(criticCapture, new RegExp(`"${layer}"`), `${layer} must be required by the central capture gate`);
    }
    assert.match(preview, /variant === "aqueduct-central"\s*\? \{ x: 29, y: 29 \}/);
    assert.match(preview, /variant === "aqueduct-central"\s*\? \{ x: 23, y: 29, district: "kennel-ward" \}/);
    assert.match(preview, /variant === "aqueduct-central-west"\s*\? \{ x: 24, y: 29 \}/);
    assert.match(preview, /variant === "aqueduct-central-west"\s*\? \{ x: 18, y: 29, district: "kennel-ward" \}/);
    assert.match(firstPact, /!\(visualQaPreview && qaCameraFocus\)[\s\S]{0,120}firstPactDistrictAt\(player\) === "kennel-ward"/);
    assert.match(firstPact, /cameraCenterWorld:/);
    assert.match(criticCapture, /expectedFocusX = state === "aqueduct-central" \? 29 : 24/);
    assert.match(criticCapture, /cameraCenterX - expectedFocusX/);
    assert.match(criticCapture, /proof\.architectureScope !== null/);
    assert.match(criticCapture, /approachJointDeltaPx > 3/);
    assert.match(criticCapture, /sharp\(path\)\.resize\(\{ width: 360, height: 225/);
});

test("High Court critic captures wait for a decoded, settled, layout-painted canvas", () => {
    const imagePreparation = firstPact.match(/const prepareImage = \([\s\S]*?prepareImage\(propsAtlas,[\s\S]*?\);/)?.[0];
    assert.ok(imagePreparation, "world art must share one decode-aware preparation path");
    assert.match(imagePreparation, /image\.onload = load;\s*image\.src = source;\s*if \(image\.complete\) load\(\);/);
    assert.match(imagePreparation, /void image\.decode\(\)\.then\(commit, commit\)/);
    assert.match(firstPact, /useLayoutEffect\(\(\) => \{[\s\S]*?renderWorld\(canvas, camera,[\s\S]*?canvas\.dataset\.fpRenderProof = JSON\.stringify\(proof\);\s*canvas\.dataset\.fpRenderReady/);
    for (const layer of ["high-court-archive", "west-record-hall", "east-council-annex", "archive-gardens", "archive-notice"]) {
        assert.match(firstPact, new RegExp(`"${layer}"`), `${layer} must be represented in the post-render proof`);
        assert.match(highCourtReliability, new RegExp(`"${layer}"`), `${layer} must be required by the repeated-capture gate`);
    }
    assert.match(preview, /criticCapture && \(variant === "world" \|\| variant === "full-campus"\)[\s\S]*?\? "high-court"/);
    assert.match(firstPact, /architectureScope !== "high-court"[\s\S]{0,120}architectureScope !== "gardens-north"[\s\S]{0,120}architectureScope !== "gardens-full"[\s\S]{0,120}colosseum/);
    assert.match(firstPact, /highCourtV3: highCourtMainArchiveReady && highCourtRecordHallReady && highCourtCouncilAnnexReady && highCourtGardensReady/);
    assert.match(preview, /variant === "full-campus"\s*\? \{ x: 42, y: 9 \}/);
    assert.match(preview, /variant === "bell"\s*\? \{ x: 68, y: 13 \}/);
    assert.match(preview, /qaCameraFocus=\{qaCameraFocus\}/);
    assert.match(highCourtReliability, /const runsPerState = 10;/);
    assert.match(highCourtReliability, /if \(!stats\.isOpaque\)/);
    assert.match(highCourtReliability, /high-court-reliability-contact-sheet-1440x720\.png/);
    assert.match(criticCapture, /data-fp-render-ready/);
    assert.match(visualVerification, /data-fp-render-ready/);
    assert.doesNotMatch(criticCapture, /waitForTimeout\(200\)/);
    assert.doesNotMatch(visualVerification, /waitForTimeout\(120\)/);
});

test("a lost campaign fight is answered by the opponent, not by silence", () => {
    // The shared battle component only renders an aftermath line if a mode
    // supplies one, so the campaign has to hand it over at the mount site.
    assert.match(firstPact, /resultNote=\{battleResultNote\}/);
    assert.match(firstPact, /if \(outcome !== "loss"\) return null;/);
    assert.match(firstPact, /firstPactEncounter\(battle\?\.encounterId\)\?\.defeat/);
    const battleComponent = readFileSync(new URL("../components/PetShowdownBattle.tsx", import.meta.url), "utf8");
    assert.match(battleComponent, /resultNote\?: \(outcome: "win" \| "loss"\) => string \| null \| undefined;/);
    assert.match(battleComponent, /showdown-result-note/);
    const showdownCss = readFileSync(new URL("../screens/PetShowdown.css", import.meta.url), "utf8");
    assert.match(showdownCss, /\.showdown-result-note \{/);
});

test("the Court has a face, a portrait, and a square of its own to stand in", () => {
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
    // Every other named face in this cast is a painted portrait, so this one is
    // too. A letter tile for the antagonist would read as unfinished.
    assert.match(firstPact, /import arbiterPortrait from "\.\.\/assets\/first-pact\/portraits\/court-arbiter\.webp";/);
    assert.match(firstPact, /"court-arbiter": arbiterPortrait,/);
    assert.match(firstPact, /if \(npc\.id === "court-arbiter"\) \{/);
    // Orin explains the threshold. The Arbiter must not repeat him.
    assert.doesNotMatch(firstPact, /Go and be expensive[\s\S]{0,4000}Go and be expensive/);
});

test("everyone indoors has a painted face, on the room token and in the dialogue frame", () => {
    // The six interiors shipped with letter tiles while every street face beside
    // them was painted, so walking through a door downgraded the art. Art is
    // keyed on the npc id, which is what makes one map serve both surfaces.
    for (const interior of FIRST_PACT_INTERIORS) {
        for (const npc of interior.npcs) {
            assert.match(
                firstPact,
                new RegExp(`"${npc.id}": \\w+Portrait,`),
                `${npc.id} stands in ${interior.id} with no portrait in NPC_PORTRAITS`,
            );
            const art = new URL(`../assets/first-pact/portraits/${npc.id}.webp`, import.meta.url);
            assert.ok(statSync(art).size > 4096, `${npc.id}.webp is missing or too small to be a portrait`);
        }
    }
    // Both interior surfaces must read that map. Room observations use the
    // narrator's portrait instead of borrowing the keeper's identity.
    assert.match(firstPact, /portrait: NPC_PORTRAITS\[npc\.id\],/);
    assert.match(firstPact, /<img src=\{interiorSpeech\.portrait\} alt=\{interiorSpeech\.portraitAlt\}/);
    assert.match(firstPact, /<span className="fp-npc-body">\s*\r?\n?\s*\{NPC_PORTRAITS\[npc\.id\]/);
    assert.doesNotMatch(firstPact, /<span className="fp-npc-body"><i>\{npc\.name\.slice\(0, 1\)\}<\/i><\/span>/);
});

test("every First Pact NPC resolves a distinct, present portrait for their identity", () => {
    const imports = new Map([...firstPact.matchAll(/import (\w+Portrait) from "(\.\.\/assets\/first-pact\/portraits\/[^"]+)";/g)]
        .map((match) => [match[1], match[2]]));
    const mappings = new Map([...firstPact.matchAll(/"([a-z-]+)": (\w+Portrait),/g)]
        .map((match) => [match[1], imports.get(match[2])]));
    const streetIdentities: Record<string, string> = {
        "keeper-sena": "sena-vale", "registrar-orin": "registrar-orin", "court-arbiter": "court-arbiter",
        "scribe-vey": "scribe-vey", "engineer-tam": "engineer-tam", "bellwarden-isu": "bellwarden-isu",
        "garden-keeper": "old-kaio", "market-rho": "feed-merchant-rho", "kennel-hand": "stable-hand-pell",
        "court-courier": "court-courier-nemi", "market-runner": "market-runner-yori",
    };
    const cast = [...FIRST_PACT_NPCS, ...FIRST_PACT_INTERIORS.flatMap((room) => room.npcs)];
    const paths = new Set<string>();
    for (const npc of cast) {
        const portrait = mappings.get(npc.id);
        assert.ok(portrait, `${npc.name} has no portrait mapping`);
        assert.equal(portrait, `../assets/first-pact/portraits/${streetIdentities[npc.id] ?? npc.id}.webp`, `${npc.name} has the wrong portrait`);
        assert.ok(statSync(new URL(portrait, new URL("../screens/", import.meta.url))).size > 4096, `${npc.name}'s portrait is missing`);
        assert.ok(!paths.has(portrait), `${npc.name} is borrowing another NPC's face`);
        paths.add(portrait);
    }
    assert.ok(statSync(new URL("../../public/portraits/narrator.webp", import.meta.url)).size > 4096);
});

test("a room is walked by clicking it, the same way the street is", () => {
    // Indoors the screen was keyboard-only: the street's pointer handler bails on
    // movementLocked, and `interior` is one of that lock's terms, so every tap on
    // a floor tile was refused by the fact that you were standing in a room.
    assert.match(firstPact, /const interiorMovementLocked = /);
    const lock = firstPact.match(/const interiorMovementLocked = [^;]+;/)?.[0] ?? "";
    assert.ok(lock.includes("interiorSpeech"), "a room's dialogue frame must still stop the walk");
    assert.doesNotMatch(lock, /!!interior\b/, "the room lock must not be tripped by being in the room");
    // The tap is read through the room's camera, not the city's.
    assert.match(firstPact, /if \(interior && interiorCamera\) \{[\s\S]{0,400}walkInteriorTo\(\{/);
    assert.match(firstPact, /interiorCamera\.x\) \/ FIRST_PACT_TILE_SIZE/);
    // A queue and a stepper, and a refused step drops the rest of the path.
    assert.match(firstPact, /const \[interiorPath, setInteriorPath\] = useState<FirstPactPoint\[\]>\(\[\]\);/);
    assert.match(firstPact, /if \(!next \|\| !moveInterior\(next\)\) return \[\];/);
    assert.match(firstPact, /const moveInterior = useCallback\(\(next: FirstPactPoint\): boolean =>/);
    assert.match(firstPact, /findFirstPactInteriorPath\(room, interiorSpotRef\.current, goal, firstPactInteriorOccupied\(room\)\)/);
    // Leaving, entering, keying and talking all end a queued walk.
    for (const site of ["setInteriorSpeech(null);\r\n            setInteriorPath([]);", "setInteriorPath([]);\r\n            setPlayerPath([]);"]) {
        assert.ok(firstPact.includes(site) || firstPact.includes(site.replace(/\r\n/g, "\n")), `a queued indoor walk outlives ${site.split("\n")[0]}`);
    }
    assert.match(firstPact, /if \(next\) \{ setInteriorPath\(\[\]\); moveInterior\(next\); \}/);
});

test("a face is spoken to by clicking it, from anywhere in the city", () => {
    // Every NPC tile is blocked to the pathfinder and the token covers the
    // ground under it, so a distant face used to swallow the click and do
    // nothing: the city was clickable everywhere except on its people.
    assert.match(firstPact, /const approachNpc = useCallback\(\(npc: FirstPactNpcDefinition\) => \{/);
    assert.match(firstPact, /for \(const cell of firstPactApproaches\(spot, here, blocked\)\) \{/);
    assert.match(firstPact, /const path = findFirstPactPath\(here, cell, blocked\);/);
    // The button now answers a click at any distance, and is reachable by tab.
    const token = firstPact.match(/className=\{`fp-actor fp-npc fp-palette-\$\{npc\.palette\}\$\{near \? " is-near" : ""\}`\}[\s\S]{0,1400}?aria-label=/)?.[0] ?? "";
    assert.ok(token, "the street token must still be the button this test is reading");
    assert.ok(token.includes("approachNpc(npc)"), "a distant face must walk the player over rather than ignore the click");
    assert.ok(token.includes("if (near) { speakTo(npc); return; }"), "a face within reach still just talks");
    assert.doesNotMatch(token, /tabIndex=\{near \? 0 : -1\}/, "a face you can walk to must be reachable by keyboard too");
    // A click nobody can be reached through stops the walk instead of leaving
    // the player crossing the square to whoever they asked for before it.
    assert.match(firstPact, /cancelApproach\(\);\s*\r?\n\s*setPlayerPath\(\[\]\);\s*\r?\n\s*\}, \[cancelApproach, speakTo\]\);/);
    // Arriving beside them opens the conversation the click asked for.
    assert.match(firstPact, /if \(!approachNpcId \|\| playerPath\.length \|\| movementLocked\) return;/);
    assert.match(firstPact, /if \(isFirstPactWithinReach\(here, spot, 2\)\) \{ speakTo\(npc\); return; \}/);
    // A wanderer holds still while it is being approached, and the errand is
    // bounded, so a click can never turn into a chase across the district.
    assert.match(firstPact, /if \(definition\.id === approachRef\.current\) continue;/);
    assert.match(firstPact, /if \(approachTriesRef\.current >= FIRST_PACT_APPROACH_RETRIES\)/);
    // Steering by hand, or a tap on open ground, drops the errand.
    assert.match(firstPact, /if \(next\) \{ cancelApproach\(\); setPlayerPath\(\[\]\); movePlayer\(next\); \}/);
    assert.match(firstPact, /const walkTo = useCallback\(\(goal: FirstPactPoint\) => \{\s*\r?\n\s*if \(movementLockedRef\.current\) return;\s*\r?\n\s*cancelApproach\(\);/);
    // Every street walk goes through it, so a route drawn onto somebody's tile
    // ends beside them instead of stalling wherever the stepper refused a step.
    assert.match(firstPact, /walkTo\(\{\s*\r?\n\s*x: Math\.floor\(\(event\.clientX - rect\.left \+ camera\.x\)/);
    assert.match(firstPact, /onClick=\{\(\) => walkTo\(mainQuest\.target!\)\}>Guide me<\/button>/);
    assert.match(firstPact, /walkTo\(\{ x: 42, y: 34 \}\); \}\}>Colosseum<\/button>/);
    assert.match(firstPact, /approachNpc\(nextAftermathNpc\);/);
    assert.doesNotMatch(firstPact, /setPlayerPath\(findFirstPactPath\(playerRef\.current, [^)]*\)\)/,
        "a street walk that skips the blockers the stepper enforces is a walk that stops halfway");
    // Indoors the same click carries the same promise through to the frame.
    assert.match(firstPact, /setInteriorApproachId\(npc\.id\);\s*\r?\n\s*walkInteriorTo\(approach\);/);
    assert.match(firstPact, /if \(npc && adjacent\) speakToInteriorNpc\(npc\);/);
});

test("standing is spent through the server, and the screen only reports the result", () => {
    assert.match(firstPact, /const enterFinding = async \(writId: string\): Promise<boolean> => \{/);
    assert.match(firstPact, /await enterFirstPactFinding\(character\.name, writId\)/);
    // The screen must never do the arithmetic itself.
    assert.doesNotMatch(firstPact, /courtStanding: [\s\S]{0,40}- FIRST_PACT_FINDING_COST/);
    const api = readFileSync(new URL("./first-pact-api.ts", import.meta.url), "utf8");
    assert.match(api, /"enter-finding", \{ writId \}/);
    // The Court campaign is closed (owner ruling 2026-12-06): the route refuses
    // the finding outright, so no endpoint can spend standing on it any more.
    const route = readFileSync(new URL("../../../api/first-pact/state.ts", import.meta.url), "utf8");
    const routeState = readFileSync(new URL("../../../api/first-pact/_state.ts", import.meta.url), "utf8");
    assert.match(routeState, /FIRST_PACT_COURT_CAMPAIGN_ACTIONS[^;]*"enter-finding"/);
    assert.match(route, /if \(FIRST_PACT_COURT_CAMPAIGN_ACTIONS\.has\(action\)\) \{\s*\r?\n\s*return res\.status\(410\)/);
    assert.doesNotMatch(route, /enterFirstPactFindingForPlayer/);
    // Spending has to be visible somewhere the player will see it drop.
    assert.match(firstPact, /Findings entered/);
    // And the harness has to exercise the same reducer the endpoint does.
    assert.match(preview, /body\.action === "enter-finding"/);
});

test("the crossing is not silent, and its ambience follows the player", () => {
    assert.match(firstPact, /primeGameAudio\(FIRST_PACT_AUDIO_CUES\)/);
    assert.match(firstPact, /startGameAmbience\("ambience-hollow"/);
    assert.match(firstPact, /startGameAmbience\(interior \? "ambience-interior" : "ambience-village"/);
    // A mounted battle owns the audio, and an ambience voice outlives its
    // component unless the screen stops it on the way out.
    assert.match(firstPact, /if \(battle\) \{\s*\r?\n\s*stopGameAmbience\(400\);/);
    assert.match(firstPact, /useEffect\(\(\) => \(\) => stopGameAmbience\(320\), \[\]\);/);
    for (const cue of ["omen", "decision", "chapter-seal", "battle-transition", "paper"]) {
        assert.ok(firstPact.includes(`playGameSfx("${cue}"`), `the ${cue} cue is declared but never played`);
    }
    // Declared cues must all be real, or priming throws on an unknown path.
    const declared = firstPact.match(/const FIRST_PACT_AUDIO_CUES[^=]*= \[([\s\S]*?)\];/)?.[1] ?? "";
    const cues = [...declared.matchAll(/"([a-z-]+)"/g)].map((match) => match[1]);
    assert.ok(cues.length >= 8);
    const audio = readFileSync(new URL("./game-audio.ts", import.meta.url), "utf8");
    for (const cue of cues) assert.ok(audio.includes(`"${cue}"`), `${cue} is not a cue game-audio knows`);
});


test("the Standing Court is reachable, tracked, and only ever entered in order", () => {
    // Entry is the Arbiter, not a menu: the rerun exists because the Court lost
    // to this player, so the Court is what offers it.
    assert.match(firstPact, /const standingRound = expectedFirstPactStandingCourtRound\(progress\);/);
    assert.match(firstPact, /encounterId: standingRound\.id,/);
    assert.match(firstPact, /Open the docket: \$\{standingRound\.title\}/);
    // A lost sitting resets the run, so the rematch button has to re-ask where
    // the docket stands rather than replay the sitting that was just lost.
    assert.match(firstPact, /expectedFirstPactStandingCourtRound\(progress\)\?\.id[\s\S]{0,120}expectedFirstPactMainEncounter\(progress\)\?\.id/);
    assert.match(firstPact, /<span>The Standing Court<\/span>/);
    assert.match(preview, /state=standing-court|standingCourtVariant/);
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

test("the Court adopts concession progress before clearing its recovery handle", () => {
    const callback = firstPact.slice(firstPact.indexOf("const forfeitBattle ="), firstPact.indexOf("const rematch ="));
    assert.match(callback, /await forfeitFirstPactShowdown\(requestAccount, battle\.state\.sessionId\)/);
    assert.match(callback, /if \(!mountedRef\.current \|\| accountNameRef\.current !== requestAccount\) return;/);
    assert.match(callback, /if \("error" in result\) \{\s*setBattleError\(result\.error\);\s*return;/);
    assert.match(callback, /applyGrantCharacter\(result, requestAccount\)/);
    assert.match(callback, /setProgress\(result\.progress\);\s*closeBattle\(\);/);
});
