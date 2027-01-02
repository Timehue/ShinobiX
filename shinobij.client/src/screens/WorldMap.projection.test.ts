import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const worldMapSource = readFileSync(new URL("./WorldMap.tsx", import.meta.url), "utf8");
const canvasSource = readFileSync(new URL("../components/WorldSectorCanvas.tsx", import.meta.url), "utf8");
const commandPanelBody = readFileSync(new URL("../components/WorldSectorCommandPanel.tsx", import.meta.url), "utf8");
// The panel's row/prop shapes live in a sibling module. BOTH halves are
// budgeted and BOTH are searched for authority, because the split did not
// remove lines — it moved them, and added a header plus imports on top. A
// single combined budget would have had to be LOOSER than the one it replaced;
// two tight ones cannot be dodged by moving code across the pair.
const commandPanelTypes = readFileSync(new URL("../components/WorldSectorCommandPanel.types.ts", import.meta.url), "utf8");
const commandPanelSource = commandPanelBody + "\n" + commandPanelTypes;
const frameSource = readFileSync(new URL("../components/SectorHudFrame.tsx", import.meta.url), "utf8");
const hudSource = readFileSync(new URL("../components/SectorHud.tsx", import.meta.url), "utf8");
const nearbySource = readFileSync(new URL("../components/SectorNearby.tsx", import.meta.url), "utf8");
const rowSource = readFileSync(new URL("../components/SectorPlayerRow.tsx", import.meta.url), "utf8");
const rosterSource = readFileSync(new URL("../lib/sector-player-roster.ts", import.meta.url), "utf8");
const overlaySource = readFileSync(new URL("../components/WorldSectorOverlayLayer.tsx", import.meta.url), "utf8");
const fieldMarkerSource = readFileSync(new URL("../components/SectorStoryFieldMarker.tsx", import.meta.url), "utf8");
const dialogSource = readFileSync(new URL("../components/WorldWandererDialog.tsx", import.meta.url), "utf8");
const ordinaryActionSource = readFileSync(new URL("../lib/ordinary-wanderer-actions.ts", import.meta.url), "utf8");
const storyFieldRouteBoundarySource = readFileSync(new URL("../components/StoryFieldRouteBoundary.tsx", import.meta.url), "utf8");

function lineCount(source: string): number {
    return source.trimEnd().split(/\r?\n/u).length;
}

function sliceBetween(source: string, startNeedle: string, endNeedle: string): string {
    const start = source.indexOf(startNeedle);
    const end = source.indexOf(endNeedle, start + startNeedle.length);
    assert.ok(start >= 0, `Missing source-contract start: ${startNeedle}`);
    assert.ok(end > start, `Missing source-contract end after ${startNeedle}: ${endNeedle}`);
    return source.slice(start, end);
}

function assertOrdered(source: string, needles: readonly string[], contract: string): void {
    let cursor = 0;
    for (const needle of needles) {
        const found = source.indexOf(needle, cursor);
        assert.ok(found >= cursor, `${contract}: expected ${needle} after offset ${cursor}`);
        cursor = found + needle.length;
    }
}

test("WorldMap and its selected-sector leaves keep the projection line-budget ratchets", () => {
    // 5,258 RAISED from 5,190 at the origin/main merge. This screen was 5,176
    // on this branch and gained ~84 lines of main's own World Map work (the
    // sealed hunt launch carrying enemyAvatar, the relic-survey walkthrough,
    // quest-metric labelling). None of that is a retired overview layer coming
    // back, which is what this ratchet actually guards — the structural
    // assertions in this file still hold (one exhaustive chest flow, no
    // unreachable overview fallback, live charting before sector markers), and
    // the wanderer dialog stayed extracted in WorldWandererDialog.tsx instead of
    // returning inline. Set to the exact achieved count with no buffer.
    assert.ok(
        // 5,264: the accessible scrim extraction paid back 2 lines, and two
        // encounter fixes spent 8 — Escape/role/label on the one dialog that can
        // open unbidden, and a Fight button that no longer swallows the click
        // when admission is closed. The budget guards re-inlining retired map
        // layers, not bug fixes; it is the exact achieved count, with no buffer.
        // 5,333 (+66): the shared daily pool is now legible on the board, and the
        // day's posted contracts sit on it. The last +7 is a PERFORMANCE fix, not
        // growth: the tier and the contract were being recomputed inside the
        // className and the title of every one of ~67 markers, so each render did
        // hundreds of 66-element board sorts and territory reads. They are now
        // resolved once per marker into locals. Markers
        // carry a rich/worked/spent tier, and a drained sector's Explore becomes
        // "Find richer ground", which walks the road graph for the nearest sector
        // that still pays. The projection itself lives in lib/sector-richness.ts;
        // what landed here is the owner resolver, the tier read, and the one
        // handler — screen-level wiring the ratchet has never guarded. This is a
        // new signal on the overview, not a retired layer coming back. Exact
        // achieved count, no buffer.
        // 5,355 (+22): 214815c8f highlights the tutorial's click targets, so a new
        // player can see WHICH thing on the board the Academy is asking them to
        // press. That is onboarding affordance on the existing overview, not a
        // retired drawing layer coming back — which is the only thing this number
        // guards. The structural assertions below still hold unchanged: one
        // exhaustive chest flow, no unreachable overview fallback, live charting
        // before sector markers, and the wanderer dialog still extracted. Exact
        // achieved count, no buffer, per the convention above.
        // 5,365 (+10): an ambush the player rolled and never fought is now an
        // OBLIGATION the server names on the next exploration
        // (`pending-battle-discovery`, api/world/_pending-battle.ts), and both
        // explore result paths resume that exact sealed encounter through the
        // existing launchResolvedExploreBattle — plus the board initializer
        // reading the server-persisted arrival tile on a reload. Behavior wiring
        // on the existing flows, not a retired drawing layer coming back; the
        // structural assertions below hold unchanged. Exact achieved count, no
        // buffer, per the convention above.
        // 5,392 (+27): §17.2's per-type attack wiring, which was specified and
        // never built. A sector whose war is fought with decks or pets now routes
        // an attack to THAT table instead of silently opening a shinobi fight the
        // server scored at zero, and the sector carries its own entry to the
        // contest so the war is reachable from the ground it is fought over
        // rather than only from the War Map menu. The decision itself is pure and
        // lives in lib/sector-war-engagement.ts (with its own tests); what landed
        // here is the poll field, one narrowing const, the branch and one handler
        // — screen-level wiring, not a retired drawing layer coming back. The
        // structural assertions below hold unchanged. Exact achieved count, no
        // buffer, per the convention above.
        // 5,393 (+1): the sector garrison entry rides the contest handler that
        // was already here, as one extra argument and one extra prop pair.
        // 5,279: retain main's contest/garrison wiring and the refactor's
        // extracted sector art, ambience and gate menu. Exact merged count.
        // 5,280 (+1): the Sector Stronghold walk-up prompt names the structure in
        // its heading and moved the owning village and sector number to a subtitle
        // line, so the heading stops wrapping as "<Village> Sector Stronghold".
        // One <p> of presentation inside a prompt that was already here — no map
        // layer, retired or otherwise. Exact achieved count, no buffer.
        // 5,281 (+1): the overlay is handed `sector={selectedSector}` so it can look
        // up the Rift and Sector Stronghold's per-sector placements itself. One prop
        // line; the placement data and the lookup live outside this file, in
        // data/sector-structure-placements.ts. Exact achieved count, no buffer.
        // 5,296 (+10): accepted mission outposts are independent of village war,
        // and location-sensitive actions wait for the existing server travel
        // lease to confirm arrival. These handlers add the mission target and
        // confirmed-location gate without restoring a retired map layer.
        // The Find adds resume/settlement wiring; its VN, choice UI and claim logic remain separate.
        // 5,306 (-12): sector traces loading moved to lib/use-sector-traces.ts.
        // 5,352 (+53 on main's 5,299): road ambushes became a priced choice (owner requests,
        // 2026-10-08/09). Contract hunters, war mercenaries and exploration
        // ambushes now stop the player in the existing encounter dialog instead
        // of starting a fight on contact, the Weekly Boss prompt became the same
        // blocking, priced choice, a second hostile waits for the first, and Flee
        // is charged by the server (fleeWanderer/fleeBoss).
        // The cost rule, the client call and the ambusher's identity live outside
        // this file (shared/road-flee.ts, lib/road-flee-api.ts). Behavior wiring on
        // the existing encounter flow, not a retired map layer coming back. Exact
        // achieved count, no buffer.
        // Shrine room state/presentation and vault marker selection remain in
        // feature leaves. Tighten the achieved count instead of growing this screen.
        // Encounter mode mapping now lives in world-ai-presentation-modes.ts.
        // Chest reward presentation now lives in AncientChestRewards.tsx.
        // The public building book adds one atlas callback and still fits the
        // existing 5,310-line guard after main's chest presentation extraction.
        // Scout Network polling and dot projection now belong to their feature hook.
        // The Academy bear ambush adds one import and one hook call; its logic
        // lives in lib/use-academy-bear-on-map.ts. Exact achieved count.
        // 5,260 (-2): walking out of a village gate added its opening-trip wait; the
        // hunt card's state types moved to HuntEncounterCard.tsx to pay for it.
        lineCount(worldMapSource) <= 5260,
        `WorldMap.tsx grew past 5,260 lines; retired overview layers must stay retired.`,
    );
    assert.ok(
        lineCount(canvasSource) <= 220,
        `WorldSectorCanvas.tsx grew past 220 lines; overlays and controllers must remain separate.`,
    );
    assert.ok(
        // 249 (+2): the explicit presence projection makes scouting read-only.
        // 247 (+14): Explore no longer switches off on a drained pool — it changes
        // verb to "Find richer ground" — and the day's posted contract gets a card.
        // Presentation only: the richer-ground search, the contract fetch and the
        // claim all stayed in WorldMap behind onFindRicherGround/onClaimContract,
        // and the card itself is its own leaf (SectorContractCard.tsx).
        // 277 (+28): the sector-war contest plate. A Card/Pet war on this sector
        // is now visible where it is fought, says plainly that a shinobi fight
        // scores nothing for it, and carries the button that opens the table.
        // Presentation only — WorldMap still decides who may enter (it owns the
        // viewer's village) and hands the panel an already-narrowed contest.
        // 296 (+19): the garrison affordance. A Card/Pet war whose defence never
        // answers can now be pressed instead of running the clock out at 0-0, and
        // the plate says plainly that it scores less than beating a real defender.
        // 295 (+1): the sky forecast, which is MANDATORY WIRING only — one import.
        // Weather now turns three times per in-world day instead of once per real
        // day (shared/sector-weather), so "what is coming" became worth printing;
        // the readout is its own leaf (SectorSkyForecast.tsx) and holds its own
        // tick, and it renders INSIDE the existing sky-name span rather than as a
        // third child, so the kicker's space-between layout is untouched.
        lineCount(commandPanelBody) <= 295,
        `WorldSectorCommandPanel.tsx grew past 294 lines; commands and authority must remain in WorldMap.`,
    );
    assert.ok(
        // 92 (+2): the explicit presence prop keeps remote scouting read-only.
        // 90 (+8): two more command callbacks (onFindRicherGround, onClaimContract)
        // and the posted-contract row shape, with their doc lines.
        // 101 (+9): the sector-war contest row, its entry command, and the
        // per-target resolved engagement the Attack button reads its wording from.
        // 106 (+5): the garrison-ready flag and its command, with their doc lines.
        lineCount(commandPanelTypes) <= 106,
        `WorldSectorCommandPanel.types.ts grew past 106 lines; it holds row/prop shapes only — logic belongs in the panel, and commands in WorldMap.`,
    );
    assert.ok(
        // 166 (+1): the Rift and the Sector Stronghold stopped wearing
        // .atlas-landmark — the world atlas' label-card chrome — and became board
        // structures like the shrine standee beside them: art as the marker, a
        // nameplate pill at the foot, and (the rift) a rimmed aperture, since no
        // rift landmark has an alpha channel to cut out. Most of the +19 gross is
        // the two comment blocks recording WHY the atlas class must not come back;
        // the only logic added is one boolean that steps the stronghold aside when
        // a shrine's per-sector position would collide with its fixed one (sector
        // 23, measured 58x49px). Presentation only — no portal, no workflow, no
        // authority moved out of WorldMap. Exact achieved count, no buffer.
        // 162 (-4): per-sector placements (data/sector-structure-placements.ts)
        // replaced the one-position-plus-shrine-step-aside stopgap, which was longer
        // than the lookup that superseded it. Tightened to lock the win in.
        // 160: the cairn art and nameplate live in the separately budgeted marker.
        lineCount(overlaySource) <= 160,
        `WorldSectorOverlayLayer.tsx grew past 160 lines; portals and workflows must remain in WorldMap.`,
    );
    assert.ok(lineCount(fieldMarkerSource) <= 30, "SectorStoryFieldMarker must stay a small presentation leaf.");
    assert.ok(
        lineCount(dialogSource) <= 375,
        `WorldWandererDialog.tsx grew past 375 lines; workflows and authority must remain in WorldMap.`,
    );
    assert.ok(
        lineCount(storyFieldRouteBoundarySource) <= 20,
        `StoryFieldRouteBoundary.tsx grew past 20 lines; it owns only lazy content readiness and fallback presentation.`,
    );
});

test("field content readiness stays in its route boundary", () => {
    assert.match(worldMapSource, /<StoryFieldRouteBoundary onReturn=/u);
    assert.match(storyFieldRouteBoundarySource, /readStoryFieldContent\(\)/u);
    assert.match(storyFieldRouteBoundarySource, /<StoryFieldContentBoundary onReturn=\{onReturn\}>[\s\S]*<Suspense/u);
    assert.doesNotMatch(storyFieldRouteBoundarySource, /\bfetch\s*\(|\b(?:localStorage|sessionStorage)\b/u);
});

test("WorldMap keeps one exhaustive early chest flow and no unreachable overview fallback", () => {
    const chestVnBranch = "if (activeChest && !chestVnDone) {";
    const chestRevealBranch = "if (activeChest && chestVnDone) {";
    const travelingBranch = "if (isTraveling) {";

    assert.equal(worldMapSource.split(chestVnBranch).length - 1, 1);
    assert.equal(worldMapSource.split(chestRevealBranch).length - 1, 1);
    assertOrdered(worldMapSource, [chestVnBranch, chestRevealBranch, travelingBranch], "early chest returns before travel");

    const overviewStart = worldMapSource.indexOf('<div className="card world-atlas-card">');
    assert.ok(overviewStart > worldMapSource.indexOf(travelingBranch), "final overview must follow the traveling return");
    const finalOverview = worldMapSource.slice(overviewStart);
    assert.doesNotMatch(finalOverview, /\bactiveChest\b/u);
});

test("world overview keeps live charting before sector markers without retired drawing layers", () => {
    const overviewStart = worldMapSource.indexOf('<div className="card world-atlas-card">');
    assert.ok(overviewStart >= 0, "missing final world overview");
    const finalOverview = worldMapSource.slice(overviewStart);

    assertOrdered(finalOverview, ["<WorldRoadsOverlay ", "<WorldPoiPlates ", "{sectorPoints.map"], "world overview charting order");
    assert.doesNotMatch(finalOverview, /\b(?:sea-label|atlas-landmass|atlas-region-label)\b/u);
});

test("village visits use the connected sector and defenses keep the same location", () => {
    const entry = sliceBetween(worldMapSource, "function enterLandmark(", "// Warm the destination");
    assert.match(entry, /const destination = home \? 0 : outskirts;/u);
    assert.match(entry, /setSelectedSector\(home \? null : destination\);/u);
    const defenses = sliceBetween(worldMapSource, "const villageRaidDialog =", "if (selectedSector &&");
    assert.match(defenses, /const raidSector = villageOutskirtsSector\(loc.name\);/u);
    assert.match(defenses, /<Modal open onClose=\{close\}/u);
    assert.doesNotMatch(worldMapSource, /virtualSector|villageOuterTerritoryMap|village-outskirts-instance/u);
});

test("WorldSectorCanvas stays hook-free, network-free, and persistence-free", () => {
    assert.doesNotMatch(canvasSource, /\buse(?:State|Effect|LayoutEffect|Reducer|Ref|Memo|Callback|ImperativeHandle)\s*\(/u);
    assert.doesNotMatch(canvasSource, /\bfetch\s*\(/u);
    assert.doesNotMatch(canvasSource, /\b(?:localStorage|sessionStorage)\b/u);
    assert.doesNotMatch(canvasSource, /\bDate\.now\s*\(/u);
    assert.doesNotMatch(canvasSource, /\bcreatePortal\s*\(/u);
});

test("WorldSectorCommandPanel stays hook-free, network-free, persistence-free, and authority-free", () => {
    assert.doesNotMatch(commandPanelSource, /\buse(?:State|Effect|LayoutEffect|Reducer|Ref|Memo|Callback|ImperativeHandle)\s*\(/u);
    assert.doesNotMatch(commandPanelSource, /\bfetch\s*\(/u);
    assert.doesNotMatch(commandPanelSource, /\b(?:localStorage|sessionStorage)\b/u);
    assert.doesNotMatch(commandPanelSource, /\bcreatePortal\s*\(/u);
    assert.doesNotMatch(commandPanelSource, /\bDate\.now\s*\(|\b(?:setInterval|setTimeout)\s*\(/u);
    assert.doesNotMatch(commandPanelSource, /\b(?:mutationAvailability|capabilityAdmissionAllowed|launchAiGuardRaid|startPvpRaid)\b/u);
});

test("WorldSectorOverlayLayer stays wrapper-free, hook-free, network-free, persistence-free, and authority-free", () => {
    // Include the extracted field marker so moving code cannot bypass this guard.
    const presentation = [overlaySource, fieldMarkerSource].join('\n');
    assert.doesNotMatch(presentation, /\buse(?:State|Effect|LayoutEffect|Reducer|Ref|Memo|Callback|ImperativeHandle)\s*\(/u);
    assert.doesNotMatch(presentation, /\bfetch\s*\(/u);
    assert.doesNotMatch(presentation, /\b(?:localStorage|sessionStorage)\b/u);
    assert.doesNotMatch(presentation, /\bcreatePortal\s*\(/u);
    assert.doesNotMatch(presentation, /\bDate\.now\s*\(|\b(?:setInterval|setTimeout)\s*\(/u);
    assert.doesNotMatch(presentation, /\b(?:mutationAvailability|capabilityAdmissionAllowed|loadSectorTerritory|isSectorTracesEnabled|isWeeklyBossRoamEnabled|weeklyBossRoamState)\b/u);
    assert.match(overlaySource, /return \(\s*<>/u);
    assert.doesNotMatch(overlaySource, /return \(\s*<(?:div|main|section|aside)\b/u);
});

test("WorldWandererDialog stays hook-free, network-free, persistence-free, portal-free, and authority-free", () => {
    assert.doesNotMatch(dialogSource, /\buse(?:State|Effect|LayoutEffect|Reducer|Ref|Memo|Callback|ImperativeHandle)\s*\(/u);
    assert.doesNotMatch(dialogSource, /\bfetch\s*\(/u);
    assert.doesNotMatch(dialogSource, /\b(?:localStorage|sessionStorage)\b/u);
    assert.doesNotMatch(dialogSource, /\bcreatePortal\s*\(/u);
    assert.doesNotMatch(dialogSource, /\bDate\.now\s*\(|\bnew Date\s*\(|\b(?:setInterval|setTimeout)\s*\(/u);
    assert.doesNotMatch(dialogSource, /\b(?:mutationAvailability|capabilityAdmissionAllowed|postWandererService|engageMerc|coolWanderer)\b/u);
    assert.match(dialogSource, /return \(\s*<div className="card world-wanderer-dialog"/u);
    assert.doesNotMatch(dialogSource, /position:\s*"fixed"|inset:\s*0|zIndex:\s*9999/u);
});

test("WorldWandererDialog prices the bandit toll and the other hostile flee choices", () => {
    assert.match(dialogSource, /const toll = offersBanditToll\(wandererDialog\);/u);
    // ⚖ OWNER RULING (2026-10-08): a hostile that catches you in a sector stops
    // you with Fight/Flee, bounty hunters included, and fleeing costs half your
    // HP plus part of the ryo you carry (shared/road-flee.ts). Only a bandit
    // that lets you "Pass in peace" is free. Which hostiles stop you is
    // lib/road-cast wandererForcesChoice, shared with WorldMap's dismissal guard:
    // a patrol of a village at war with yours stops you too, and its Fight is
    // the patrol fight.
    const hostileChoices = sliceBetween(dialogSource,
        "wandererForcesChoice(w) ? (",
        ') : !msg && ordinary');
    assertOrdered(hostileChoices, [
        'onClick={dismissWandererDialog}>Pass in peace</button>',
        'onClick={() => startWandererAttack(w, false)}',
        '>Fight anyway</button>',
        'roadFleePriceLine(character)}',
        'onClick={() => w.verb === "patrol" ? startPatrolFight(w) : startWandererAttack(w, !!nemesis)}>Fight</button>',
        "onClick={() => fleeWanderer(w)}>{toll ? `Pay ${BANDIT_TOLL_RYO} ryo` : 'Flee'}</button>",
    ], "hostile encounter choice order");
    assert.match(worldMapSource, /function requiresWandererChoice\(d: WorldWandererDialogState \| null\) \{\s*return !!d && !d\.msg && wandererForcesChoice\(d\.w\);/u,
        "the dialog's Fight/Flee and WorldMap's no-free-Escape guard read the same rule");
    assert.doesNotMatch(hostileChoices, /onClick=\{dismissWandererDialog\}>Flee/u, "the paid flee must not route through the free dismissal");
    assert.doesNotMatch(dialogSource, /Combat is starting/u, "a contract hunter no longer starts its fight on contact");
    assert.match(ordinaryActionSource,/merchant:\[work\('Buy bone charms',tradeWithWanderer\),rumor,leave\]/u);
    assert.match(ordinaryActionSource,/leave=action\('Leave',closeWandererDialog\)/u,'ordinary merchants retain free departure through the shared action model');
});

test("WorldMap charges a flee on the server and never lets Escape or the backdrop run for free", () => {
    assert.match(worldMapSource, /function dismissWandererDialog\(\) \{\s*const d = wandererDialog;\s*if \(requiresWandererChoice\(d\) && !d\?\.peace\) return;/u);
    const flee = sliceBetween(worldMapSource, "async function fleeWanderer", "const { traces: sectorTraces");
    assertOrdered(flee, [
        "fleeRoadAmbush(character.name, asked.fleeId,",
        "if (!fled.ok) {",
        "setWandererDialog((current) => current?.w.id === w.id ? null : current);",
        "coolWanderer(w.id, toll ? undefined : WANDERER_FLEE_COOLDOWN_MS);",
        "onServerVersion?.(fled._saveVersion)",
    ], "flee settles on the server before the hostile backs off");
    assert.doesNotMatch(flee, /ryo: [^f]|hp: [^f]/u, "the client adopts the server's totals and never computes its own");
    const engage = sliceBetween(worldMapSource, "function handleWandererEngage", "async function engageRoamingMerc");
    assert.match(engage, /if \(isMercAiId\(w\.id\) \|\| w\.verb === "bountyHunter"\) \{ setWandererDialog\(\{ w \}\); return; \}/u,
        "a war mercenary and a contract hunter stop you before their fight");
    const fight = sliceBetween(worldMapSource, "function startWandererAttack", "function roadRumorFor");
    assert.match(fight, /if \(isMercAiId\(w\.id\)\) \{ void engageRoamingMerc\(w\); return; \}/u, "Fight is what starts the merc's clash");
    // The Weekly Boss is a roaming attacker too: blocking dialog, priced flee, no free Escape.
    const boss = sliceBetween(worldMapSource, "async function fleeBoss", "const mercWanderers");
    assertOrdered(boss, ["fleeRoadAmbush(character.name, asked.fleeId, { kind: \"road\" })", "if (!fled.ok)", "setBossDialog(null);", "adoptFleeTotals(fled);"], "boss flee");
    const bossPortal = sliceBetween(worldMapSource, "{bossDialog && createPortal(", "document.body,");
    assertOrdered(bossPortal, ["<ModalDialogScrim label={`${bossDialog.name} — encounter`} onBackdrop={() => undefined} onEscape={() => undefined}>",
        "{roadFleePriceLine(character)}", "onClick={standBossFight}", "onClick={() => void fleeBoss()}>Flee</button>"], "boss encounter dialog");
    assert.doesNotMatch(bossPortal, /free, no attempt spent/u);
    assert.match(bossPortal, /maxHeight: "88dvh", overflowY: "auto"/u, "the boss card scrolls on a short phone like the wanderer card");
    // One hostile at a time, and the one held back is DEFERRED, not dropped: a
    // refused engage returns false so the actor asks again once the choice ends.
    assert.match(engage, /if \(requiresWandererChoice\(wandererChoiceRef\.current\) \|\| bossDialog \|\| worldBossQueueOpen\) return false;/u);
    assertOrdered(engage, ['if (wandererForcesChoice(w)) {', 'onEntryEncounterActiveChange?.(true);',
        'wandererChoiceRef.current = { w };', 'rememberWanderer(w);'],
        'the first hostile cancels entry and reserves the choice before React commits, so a second arrival cannot replace it');
    assert.match(sliceBetween(worldMapSource, "function handleBossEngage", "function standBossFight"),
        /if \(!roamingBoss\?\.aiId \|\| requiresWandererChoice\(wandererDialog\) \|\| worldBossQueueOpen\) return false;/u);
    // The world boss queue sheet and its raid open over the live sector board,
    // where wanderers keep stalking. A hostile reaching a queued player would
    // pull them into another fight, and a member left incapacitated makes the
    // server refuse the whole team's raid (api/world-boss-event/_encounter.ts).
    // Movement is held too while the queue owns the screen.
    assert.match(worldMapSource, /worldMovementBlocked=\{\(\) => [^}]*\|\| worldBossQueueOpen\}/u);
    // The robber streak's gang gauntlet belongs to the bandits (the server counts
    // only the daytime roll toward it): Fight on a night ninja, a rift creature,
    // a rival miner or Kagero is that one opponent.
    assert.match(fight, /if \(!nemesis && w\.archetype === "bandit" && banditAmbushReady\(character\.robberStreak\)\)/u);
    // Every exploration result path presents the ambush; only Fight starts it.
    assert.doesNotMatch(worldMapSource, /launchResolvedExploreBattle/u);
    assert.equal(worldMapSource.split("startExploreAmbushFight(").length - 1, 3, "declared once, used by Fight and the non-wild fallback");
});

test("WorldSectorOverlayLayer preserves direct-grid actor and marker order", () => {
    assertOrdered(overlaySource, [
        "wanderers.map",
        'className="sector-rift-standee"',
        'key="sector-hush-vault-structure"',
        "<SectorTraceMarkers",
        "<SectorShrineStandee",
        "<SectorWeeklyBossActor",
    ], "selected-sector overlay order");
});

test("selected-sector canvas preserves stage and stacking order", () => {
    assert.match(canvasSource, /const GRID_SIZE = 12;/u);
    assert.match(canvasSource, /const TILE_COUNT = GRID_SIZE \* GRID_SIZE;/u);
    assertOrdered(canvasSource, [
        '<section className="tile-scene sector-stage-panel">',
        "<RegionSplash",
        "<SectorMap",
        "<SceneAmbience",
        "<SceneCritters",
        "Array.from({ length: TILE_COUNT })",
        "<SectorPeersLive",
        "<SectorAvatar",
        "{overlayLayer}",
        "{encounterLayer}",
    ], "selected-sector stage order");
    assertOrdered(canvasSource, [
        "if (roadExit && isCurrent) onCrossExit(roadExit);",
        "else onSelectTile(nearestWalkableTile(sector, index, obstacles));",
    ], "one-click road crossing before ordinary movement");
    // Every visual that belongs to a tile must stay nested in that tile button.
    // An explicitly placed sibling grid item reserves its cell before the 144
    // auto-placed buttons are laid out, shifting every later button away from
    // its index. The result is both visual (gates drift inward) and functional
    // (clicking a square moves to a different tile).
    assert.doesNotMatch(canvasSource, /SectorGatePlate|gate-plate|gridColumn|gridRow/u);
    assert.doesNotMatch(canvasSource, /SectorGateMarker|sector-road-exit-ready/u);
    assert.match(canvasSource, /onArrive=\{onWalkArrive\}/u);
});

test("WorldMap retains controller and portal ownership around the canvas slots", () => {
    const projection = sliceBetween(worldMapSource, "<WorldSectorCanvas", "if (selectedLandmark) {");
    assertOrdered(projection, [
        "onSelectTile={roadWalk.selectTile}",
        "onCrossExit={roadWalk.requestExit}",
        "onWalkArrive={roadWalk.arriveAtTile}",
        "overlayLayer={",
        "<WorldSectorOverlayLayer",
        "createPortal(",
        "encounterLayer={",
    ], "WorldMap canvas projection");
    assert.doesNotMatch(projection, /<(?:RegionSplash|SectorGateMarker|SectorPeersLive|SectorWanderer|SectorTraceMarkers|SectorShrineStandee|SectorWeeklyBossActor)\b/u);
    assert.match(projection, /vaultRaid && createPortal\([\s\S]*<HushVaultRaid/u);
    assert.match(projection, /<HushVaultRaid[\s\S]*onAttackPlayer=\{handleSelectedSectorPlayerAttack\}/u,
        'interior attacks must share the outdoor Combat/Card/Pet war routing');
    assert.match(projection, /<HushVaultRaid[\s\S]*sectorContest=\{sectorWarContest\}[\s\S]*onOpenSectorContest=[\s\S]*onFightSectorGarrison=/u,
        'the parent sector contest and garrison remain accessible inside');
    assert.match(projection, /<HushVaultRaid[^>]*initialCampaign=\{villageCampaign\}/u,
        'entry starts from the World Map campaign reading instead of waiting on a second request');
    assert.match(projection, /bossDialog && createPortal\([\s\S]*onClick=\{standBossFight\}/u);
    assert.match(projection, /<SageOfferModal/u);
    assert.doesNotMatch(overlaySource, /\b(?:HushVaultRaid|SageOfferModal|standBossFight|createPortal)\b/u);
});

test("WorldMap projects overlay time, storage, and capability decisions before rendering", () => {
    const projection = sliceBetween(worldMapSource, "const sectorOverlayBoss", "<WorldSectorCanvas");
    assert.match(projection, /const sectorOverlayBoss[\s\S]*isWeeklyBossRoamEnabled\(\)[\s\S]*weeklyBossRoamState\(roamingBoss, serverNow\(\)\)/u);
    assert.match(projection, /capSectorWanderers\([\s\S]*sectorOverlayBoss \? 1 : 0\)/u);
    assert.match(projection, /const sectorOverlayWanderers = \[\.\.\.cappedSectorWanderers, \.\.\.mercWanderers\]/u);
    assert.match(projection, /const sectorOverlayRift/u);
    assert.match(projection, /const sectorOverlayVault[\s\S]*hushViewOpen[\s\S]*territory\.ownerVillage/u);
    assert.match(projection, /const sectorOverlayShrine[\s\S]*isSectorTracesEnabled\(\)[\s\S]*shrineForSector/u);
});

test("WorldMap owns the wanderer portal, backdrop policy, actions, and projected contextual decisions", () => {
    const projections = sliceBetween(worldMapSource, "const wandererDialogEmissary", "return (");
    assert.match(projections, /const wandererLegacyTrial = legacyAvailable && character\.legacy && wandererDialogEmissary \? \([\s\S]*<EmissaryTrialPanel[\s\S]*onVersionedCharacter=\{onVersionedCharacter\}/u);
    assert.match(projections, /const wandererDialogNow[\s\S]*Date\.now\(\)/u);
    assert.match(projections, /const wandererDialogDayBucket[\s\S]*currentWandererDayBucket\(\)/u);
    assert.match(projections, /const wandererDialogAtWar[\s\S]*activeVillageWarsFor\(character\.village\)/u);

    const portal = sliceBetween(worldMapSource, "{encounterDialog && createPortal(", "document.body,");
    assertOrdered(portal, [
        "onBackdrop={handleWandererBackdropClick}",
        "<WorldWandererDialog",
        "wandererDialog={encounterDialog}",
        "now={wandererDialogNow}",
        "emissaryDayBucket={wandererDialogDayBucket}",
        "atWar={wandererDialogAtWar}",
        "legacyTrial={wandererLegacyTrial}",
        "dismissWandererDialog={dismissWandererDialog}",
        "handleStoryReckoningAbandon={handleStoryReckoningAbandon}",
    ], "wanderer portal projection");
    assert.match(worldMapSource, /function handleWandererBackdropClick\(\)[\s\S]*requiresWandererChoice\(wandererDialog\)[\s\S]*dismissWandererDialog\(\)/u);
    // The encounter dialog is the ONLY one in the game that can open with no
    // player action (a pursuer arms itself and walks to you), so it must not go
    // back to being a bare div: announced and focusable, with Escape delegated
    // to the encounter's dismissal policy.
    assert.match(portal, /<ModalDialogScrim label=\{`\$\{encounterDialog\.w\.name\}/u,
        "the wanderer portal must render through the accessible scrim, labelled with the wanderer");
    assert.match(portal, /onEscape=\{dismissWandererDialog\}/u,
        "Escape must follow the owning encounter's dismissal policy");
    assert.doesNotMatch(portal, /zIndex:\s*9999/u,
        "the scrim's own styling belongs in ModalDialogScrim, not inline here");
    assert.match(worldMapSource, /async function tradeWithWanderer[\s\S]*postWandererService/u);
    const questService = readFileSync(new URL("../lib/questbook-service.ts", import.meta.url), "utf8");
    assert.match(worldMapSource, /postQuestbook\(character, updateCharacter, onServerVersion, action, key\)/u);
    assert.match(worldMapSource, /async function acceptEpic[\s\S]*submitEpic\("accept", questId\)/u);
    assert.match(questService, /fetch\("\/api\/sector\/questbook"/u);
    assert.doesNotMatch(worldMapSource, /fetch\("\/api\/sector\/questbook"/u);
});

test("sector details retain all secondary content while the HUD owns primary actions", () => {
    assertOrdered(commandPanelSource, ['{territory && (', '<SectorContractCard', '<SectorIntelCard', '<SectorOrderCard', '<SectorTracesCard', '{sectorContest && (', '{hunt && ('], "complete sector details");
    assert.doesNotMatch(commandPanelBody, /players\.map|onClick=\{onExplore\}|onClick=\{onLeave\}/u);
    assert.match(hudSource, /onClick=\{gatherDepleted \? onFindRicherGround : onExplore\}/u);
    assert.match(hudSource, /disabled=\{!gatherDepleted && \(!present \|\| dailyCapped \|\| props\.exploreBusy\)\}/u);
    assert.match(hudSource, /onClick=\{onHunt\}/u);
    assert.doesNotMatch(hudSource, /Players Here|onRecover|onLeave/u);
    assert.match(hudSource, /<SectorHudFrame/u);
    assert.match(frameSource, /Sector Info/u);
    assert.match(hudSource, /<SectorNearby/u);
    assert.match(hudSource, /<WorldSectorCommandPanel/u);
    assert.match(rowSource, /'Strike down' : 'Attack'/u);
    assert.match(rowSource, /sectorContestLabel\(contest\.winCondition\)[\s\S]*\{mode && <span>\{mode\}<\/span>\}/u);
    assert.match(rowSource, /title=\{mode\}/u);
    assert.match(canvasSource, /!suspended && hudLayer/u);
    assert.ok(lineCount(hudSource) <= 120, 'HUD presentation stays bounded');
    for (const source of [hudSource, rowSource]) {
        assert.doesNotMatch(source, /\bfetch\s*\(|\b(?:localStorage|sessionStorage|mutationAvailability)\b/u);
    }
});

test("the sector HUD stays mounted across sectors and resets what a remount reset", () => {
    // A HUD keyed by sector remounted at every crossing: its layout hook dropped
    // the board-size variables, forced a layout at the default size and measured
    // again, in the crossing's longest task. Each piece of state the remount
    // reset is now reset per sector instead.
    const projection = sliceBetween(worldMapSource, "<WorldSectorCanvas", "if (selectedLandmark) {");
    assert.match(projection, /<SectorHud\s/u);
    assert.doesNotMatch(projection, /<SectorHud key=/u, "a key remounts the whole HUD at every crossing");
    assert.match(frameSource, /if \(sheetSector !== sector\) \{ setSheetSector\(sector\); setSheet\(null\); \}/u, "an open sheet closes on crossing");
    assert.match(hudSource, /useLayoutEffect\(\(\) => \(\) => \{ originVersion\.current \+= 1; \}, \[sector\]\)/u,
        "leaving a sector retires its read-only navigation");
    assert.match(frameSource, /<SectorChat key=\{sector\}/u, "chat draft, notice and read position stay per sector");
    assert.match(nearbySource, /<SectorPlayerList key=\{sector\}/u, "each sector's roster batches in from the top");
});

test("WorldMap keeps live Village War admission checks around command-panel async work", () => {
    const raidController = sliceBetween(
        worldMapSource,
        "async function handleSelectedSectorVillageWarRaid",
        "function handleSelectedSectorPlayerAttack",
    );
    assertOrdered(raidController, [
        'mutationAvailability("villageWar")',
        "await challengeVillageGuard",
        "const canStart =",
        'mutationAvailability("villageWar")',
        "if (!canStart()) return",
        "await askVillageGuardPost",
        "if (!canStart()) return",
        'if (post.kind === "refused")',
        'if (post.kind === "duel")',
        "await startPvpRaid",
        "await launchAiGuardRaid",
        "function handleSelectedSectorControlledRaid",
        'mutationAvailability("villageWar")',
        "void launchAiGuardRaid",
    ], "selected-sector Village War authority");
    assert.match(worldMapSource, /onRaidEnemyVillage=\{handleSelectedSectorVillageWarRaid\}/u);
    assert.match(worldMapSource, /attack: handleSelectedSectorPlayerAttack, strike: handleSelectedSectorSleeperAttack/u);
});

test("selected-sector scouting is read-only and never impersonates travel", () => {
    const launch = sliceBetween(worldMapSource, "function launchWorldMapFight", "async function launchAiGuardRaid");
    assertOrdered(launch, ["captureSectorAction(sector)()", "capabilityAdmissionAllowed", "requestAiFight"], "World fight location guard");
    assert.doesNotMatch(launch, /setCurrentSector\(/u);

    const projection = sliceBetween(worldMapSource, "<WorldSectorCanvas", "if (selectedLandmark) {");
    assert.match(projection, /wanderers=\{sectorIsCurrent \? sectorOverlayWanderers : \[\]\}/u);
    assert.match(projection, /rift=\{sectorIsCurrent \? sectorOverlayRift : null\}/u);
    assert.match(projection, /vault=\{sectorIsCurrent \? sectorOverlayVault : null\}/u);
    assert.match(projection, /encounterLayer=\{sectorIsCurrent \? \(/u);
    assert.match(projection, /<SectorHud[\s\S]*present=\{sectorIsCurrent\}/u);

    assert.match(canvasSource, /disabled=\{!isCurrent\}[\s\S]*onClick/u);
    assert.match(canvasSource, /const walkable = isWalkableTile\(sector, index, obstacles\);/u);
    assert.match(canvasSource, /\{isCurrent && \(\s*<SectorAvatar/u);
    assert.match(commandPanelSource, /disabled=\{!present \|\| !villageWarAdmissionOpen/u);
    assert.match(rowSource, /disabled=\{busy \|\| \(spectating \? player\.spectateDisabled : player\.actionDisabled\)\}/u);
    assert.match(rosterSource, /!sameSector\(currentSector, sector\)\) return \[\]/u);
    assert.match(hudSource, /disabled=\{!present \|\| !!props\.huntRequest\} aria-busy=\{!!props\.huntRequest\} onClick=\{onHunt\}/u);

    const keyboard = sliceBetween(worldMapSource, "// ── WASD / E keyboard controls", "// Clear the edge-crossing slide class");
    assertOrdered(keyboard, ["!sameSector(currentSector, selectedSector)", "const activeSector = selectedSector", "void exploreSector(activeSector)", "roadWalk.selectTile"], "remote scouting keyboard guard");
    const combatEnvironment = sliceBetween(worldMapSource, "function selectedSectorCombatEnvironment", "function focusSectorCombat");
    assert.match(combatEnvironment, /!sameSector\(currentSector, sector\)/u);
    assert.match(worldMapSource, /function handleExploreSelectedSector\(\)[\s\S]*sameSector\(currentSector, selectedSector\)[\s\S]*exploreSector\(selectedSector\)/u);
    assertOrdered(worldMapSource, ["async function handleClaimContract()", "selectedSector !== contract.sector",
        "!captureSectorAction(contract.sector)()) return;", "await claimSectorContract(character.name, contract.sector)"], "posted contract location guard");
    assert.match(worldMapSource, /captureSectorAction \} = useWorldTravelPresentation\(character\.name,[\s\S]*?\{ sector: currentSector, traveling: isTraveling \}\)/u);
    const travel = readFileSync(new URL("../lib/use-world-travel-presentation.ts", import.meta.url), "utf8");
    assert.match(travel, /const captureSectorAction = useCallback\(\(sector: number\) => createSectorActionGuard\(\s*travelPresentation\.current, getWorldPosition, \(\) => travelRequestInFlight\.current, sector,/u);
});

test("the village Outskirts control uses authoritative travel", () => {
    const outskirts = sliceBetween(worldMapSource, "const outskirtsSector = villageOutskirtsSector", "Outskirts");
    assert.match(outskirts, /triggerTravelPoint\(outskirtsSector\)/u);
    assert.doesNotMatch(outskirts, /set(?:CurrentSector|SelectedSector|CurrentBiome|CurrentWeather)\(/u);
});

test("stronghold projection delegates ordinary and war admission to the shared entry policy", () => {
    const policy = readFileSync(new URL('../features/villageWar/sector-vault-marker.ts', import.meta.url), 'utf8');
    const entrance = readFileSync(new URL('../features/villageWar/WarStrongholdEntrance.tsx', import.meta.url), 'utf8');
    const start = worldMapSource.indexOf("const sectorOverlayVault = sectorVaultMarker(");
    assert.ok(start >= 0);
    const block = worldMapSource.slice(start, worldMapSource.indexOf("const sectorOverlayShrine", start));
    assert.match(block, /level: character\.level \?\? 0, hushViewOpen, ownerVillage: territory\.ownerVillage/u);
    assertOrdered(policy, ['if (!hushViewOpen)', 'isDeathsGateStronghold(sector)', 'ownerVillage || homeVillageForSector(sector)'], 'shared stronghold capability policy');
    assert.match(policy, /if \(!strongholdLevelEligible\(level\)\) return null/u);
    assert.match(entrance, /disabled=\{!admissionOpen \|\| !entryEligible\}/u);
    assert.doesNotMatch(policy, /level[^\n]*100/u);
});

test("a completed road approach crosses only its current shared exit", () => {
    const crossing = sliceBetween(worldMapSource, "function crossSectorExit", "// ── WASD / E keyboard controls");
    assertOrdered(crossing, [
        "sameSector(currentSector, exit.sector)",
        "sectorPlayerPos !== exit.tile",
        "beginSectorTravel(exit.destinationSector",
        'mode: "edge"',
        "originSector: exit.sector",
        "originTile: exit.tile",
        "exitId: exit.id",
    ], "completed road approach");
    assert.match(worldMapSource, /roadWalk\.requestExit\(roadExit\)/u);
    assert.match(canvasSource, /title=\{roadExit[\s\S]*\? `\$\{isCurrent \? "Cross" : "Road"\}/u);
    assert.doesNotMatch(canvasSource, /SectorGateMarker/u);
});
