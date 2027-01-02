import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import test from "node:test";
import { jutsuDetailDescription } from "../lib/jutsu-effects";
import { jsxElementsByTag } from "../../scripts/test-helpers/jsx-source";

const missionSource = readFileSync(new URL("./MissionArenaFight.tsx", import.meta.url), "utf8");
const missionCss = readFileSync(new URL("../styles/mission-arena-fight.css", import.meta.url), "utf8");
const battleSkinCss = readFileSync(new URL("../styles/battle-skin.css", import.meta.url), "utf8");
const towerTacticalCss = readFileSync(new URL("../styles/tower-tactical.css", import.meta.url), "utf8");
const combatRestoreCss = readFileSync(new URL("../styles/index/24-combat-mobile-restore.css", import.meta.url), "utf8");
const territoryCss = readFileSync(new URL("../styles/index/15-territory-panels.css", import.meta.url), "utf8");
const combatInstanceSource = readFileSync(new URL("../components/CombatInstance.tsx", import.meta.url), "utf8");
const combatDetailPortalSource = readFileSync(new URL("../components/CombatDetailPortal.tsx", import.meta.url), "utf8");
const shinobiCombatShellSource = readFileSync(new URL("../components/ShinobiCombatShell.tsx", import.meta.url), "utf8");
const combatHudSource = readFileSync(new URL("../components/CombatHudLayout.tsx", import.meta.url), "utf8");
const pvpSource = readFileSync(new URL("./PvpBattleScreen.tsx", import.meta.url), "utf8");
const towerSource = readFileSync(new URL("./BattleTowerFight.tsx", import.meta.url), "utf8");

test("mission ground highlights use the legal target set, including a buff tile under the caster", () => {
    assert.match(missionSource, /armedBuffTile && t === myPos/);
    assert.match(missionSource, /const isGroundTile = [^;]*tileTargets\.has\(i\);/);
    assert.doesNotMatch(missionSource, /const isGroundTile = [^;]*!unavailableGroundTiles\.has\(i\)/);
    for (const source of [missionSource, pvpSource, towerSource]) {
        assert.match(source, /Ground effects cannot be cleared/);
        assert.match(source, /Ground effects cannot be cleansed/);
    }
});

// The combat shell places its bands in a FIXED-track grid — `.combat-main-area`
// on desktop, `.combat-layout` on mobile (where `.combat-main-area` flattens to
// `display: contents`) — and orders them with `order` / explicit `grid-row`.
// A conditional extra child with the default `order: 0` sorts ahead of every
// band and takes row 1, pushing them all down one track: the terrain strip
// inherits the board's minmax(300px, 1fr) row and the hex board collapses into
// the command bar's `auto` row. Measured on this screen: 362px -> 30px, i.e. the
// board vanished the moment a jutsu was armed. `has-action-notice` is the class
// that reserves the extra track on every tier.
test("mission fight reserves desktop feedback space and removes the mobile hint row", () => {
    assert.match(
        missionSource,
        /<CombatHudLayout className="combat-log-wide" hasActionNotice=\{!mobileCombat\}>/,
        "only desktop reserves the persistent action-notice row",
    );
    assert.match(
        combatHudSource,
        /combat-layout\$\{hasActionNotice \? " has-action-notice" : ""\}/,
        "the shared layout must map the notice flag to the reserved-grid class",
    );

    // Every transient message lives inside one persistent fixed-height wrapper.
    // The next band after it is the phone action tray, which owns the command
    // bar; see the CombatActionTray coverage below.
    const wrapper = missionSource.match(
        /!mobileCombat && <div className="combat-action-notice">([\s\S]*?)<\/div>\}\s*\{\/\*[\s\S]*?\*\/\}\s*<CombatActionTray\b/,
    );
    assert.ok(wrapper, "the notices must be wrapped in a single .combat-action-notice grid child");
    assert.match(wrapper![1], /className=\{`combat-targeting-hint/, "the targeting hint belongs in the wrapper");
    assert.match(wrapper![1], /actionNotice \? <span>\{actionNotice\}<\/span>/, "action feedback takes precedence over Academy guidance");
    assert.match(wrapper![1], /: <span>\{"\\u00a0"\}<\/span>/, "the idle row must remain mounted");
    assert.match(missionSource, /mobileCombat && reject && <div className="combat-mobile-feedback" role="alert">/, "mobile still announces rejected actions inside the action tray");
    assert.match(missionCss, /#combat\.mission-arena-fight \.combat-action-notice\s*\{[^}]*background:\s*transparent\s*!important;[^}]*border-color:\s*transparent\s*!important;/, "action feedback must not paint a dark bar");

    // Nothing may render either notice as a direct child of .combat-main-area.
    assert.equal(
        (missionSource.match(/className=\{`combat-targeting-hint/g) ?? []).length,
        1,
        "exactly one targeting-hint element, and it must be the wrapped one",
    );

    // Mobile flattens .combat-main-area with display:contents and pins every band
    // to an explicit outer-grid row, so the wrapper needs its own pin there.
    assert.match(
        missionCss,
        /\.combat-layout\.has-action-notice \.combat-action-notice\s*\{[^}]*grid-row:\s*2\s*!important;/,
        "mobile must pin the notice to the reserved row below the fighter HUDs",
    );

    // ...and that pin must be gated on the SAME breakpoint as the sibling pins it
    // sits alongside. battle-skin's block was widened 800 -> 1023 to close the
    // responsive dead band; a stale bound here would silently leave the notice
    // unpinned in exactly that range, which is how this drifted the first time.
    const siblingPinBound = (() => {
        // Anchored on the BOARD's pin, which is the load-bearing one: reserving
        // the notice row only helps if the battlefield actually moves down into
        // the row after it. (This used to anchor on `.rookie-combat-tip`, an
        // element only the retired browser PvE reducer ever rendered.)
        const anchor = battleSkinCss.indexOf(".combat-layout.has-action-notice .hex-battlefield");
        assert.ok(anchor > 0, "battle-skin must still pin the battlefield below the reserved notice row");
        const bounds = [...battleSkinCss.slice(0, anchor).matchAll(/@media \(max-width:\s*(\d+)px\)\s*\{/g)];
        return bounds.length ? bounds[bounds.length - 1][1] : null;
    })();
    assert.ok(siblingPinBound, "could not read the sibling pins' breakpoint out of battle-skin.css");
    const noticeBound = (() => {
        const anchor = missionCss.indexOf(".combat-layout.has-action-notice .combat-action-notice");
        const bounds = [...missionCss.slice(0, anchor).matchAll(/@media \(max-width:\s*(\d+)px\)\s*\{/g)];
        return bounds.length ? bounds[bounds.length - 1][1] : null;
    })();
    assert.equal(
        noticeBound,
        siblingPinBound,
        `the notice pin is gated at max-width ${noticeBound}px but the sibling band pins it lines up with are gated at ${siblingPinBound}px — they must match`,
    );

    const mobileMissionCss = missionCss.slice(missionCss.indexOf("@media (max-width: 1023px)"));
    const missionTabRule = mobileMissionCss.match(
        /\.arena-fullscreen\.pvp-battle-layout\.mission-arena-fight \.battle-tab\s*\{([^}]*)\}/,
    );
    assert.ok(missionTabRule, "mobile tab sizing must remain scoped to mission combat");
    assert.match(
        missionTabRule![1],
        /min-height:\s*44px\s*!important/,
        "mission mobile tabs must preserve the minimum accessible touch target",
    );
    const missionTabAnchor = missionCss.indexOf(
        ".arena-fullscreen.pvp-battle-layout.mission-arena-fight .battle-tab",
        missionCss.indexOf("@media (max-width: 1023px)"),
    );
    const missionTabBounds = [
        ...missionCss.slice(0, missionTabAnchor).matchAll(/@media \(max-width:\s*(\d+)px\)\s*\{/g),
    ];
    assert.equal(
        missionTabBounds.at(-1)?.[1],
        siblingPinBound,
        "the mission touch-target correction must use the shared mobile boundary",
    );

    assert.match(
        missionCss,
        /@media \(max-width:\s*800px\) and \(max-height:\s*740px\)[\s\S]*?\.mission-arena-fight \.combat-layout > \.combat-side-hud\s*\{[^}]*padding-block:\s*0\s*!important;[\s\S]*?\.mission-arena-fight \.combat-side-hud \.resource-line--hp\s*\{[^}]*display:\s*none\s*!important;[\s\S]*?\.mission-arena-fight \.combat-side-hud \.resource-line\s*\{[^}]*row-gap:\s*0\s*!important;[\s\S]*?\.mission-arena-fight \.combat-side-hud \.hud-bar\s*\{[^}]*height:\s*4px\s*!important;[\s\S]*?\.mission-arena-fight \.combat-mobile-effects\s*\{[^}]*max-height:\s*12px\s*!important;/,
        "short mission viewports must keep non-duplicate resources and effects inside the compact fighter dossier",
    );
    assert.match(
        missionCss,
        /@media \(min-width:\s*801px\) and \(max-width:\s*1023px\) and \(max-height:\s*650px\)[\s\S]*?\.mission-arena-fight \.combat-layout > \.combat-side-hud\s*\{[^}]*padding-block:\s*0\s*!important;[^}]*row-gap:\s*0\s*!important;[\s\S]*?\.mission-arena-fight \.combat-side-hud \.hud-bar\s*\{[^}]*height:\s*4px\s*!important;[\s\S]*?\.mission-arena-fight \.combat-mobile-effects\s*\{[^}]*max-height:\s*12px\s*!important;[^}]*margin-block:\s*0\s*!important;[^}]*padding-top:\s*0\s*!important;[\s\S]*?\.mission-arena-fight \.shinobi-command-bar\s*\{[^}]*grid-template-columns:\s*repeat\(8, minmax\(0, 1fr\)\)\s*!important;[\s\S]*?\.mission-arena-fight \.shinobi-command-bar button\s*\{[^}]*min-height:\s*44px\s*!important;[\s\S]*?\.mission-arena-fight \.combat-jutsu-card-wrap\s*\{[^}]*aspect-ratio:\s*1\.05 \/ 1\s*!important;/,
        "zoom-equivalent mission viewports must retain resources and contain their effects strip",
    );
    assert.match(
        missionCss,
        /@media \(max-width:\s*360px\) and \(max-height:\s*600px\)[\s\S]*?\.mission-arena-fight \.combat-layout\s*\{[^}]*grid-template-rows:\s*auto auto minmax\(184px, 34dvh\) auto auto minmax\(88px, 1fr\)\s*!important;[\s\S]*?\.mission-arena-fight \.combat-layout\.has-action-notice\s*\{[^}]*grid-template-rows:\s*auto auto auto minmax\(184px, 34dvh\) auto auto minmax\(88px, 1fr\)\s*!important;[\s\S]*?\.mission-arena-fight \.combat-jutsu-card-wrap\s*\{[^}]*aspect-ratio:\s*1\.05 \/ 1\s*!important;/,
        "the smallest mission tier must keep the first jutsu card centre tappable without collapsing the board",
    );
    assert.match(
        missionCss,
        /@media \(max-width:\s*360px\) and \(max-height:\s*600px\)[\s\S]*?\.summon-pet-command > span\s*\{[^}]*font-size:\s*8\.5px\s*!important;[^}]*white-space:\s*nowrap\s*!important;/,
        "minimum-width mission combat must keep the short Summon title on one line",
    );
    assert.match(
        missionCss,
        /@media \(orientation:\s*landscape\) and \(min-width:\s*480px\) and \(max-width:\s*1023px\) and \(max-height:\s*500px\)[\s\S]*?grid-template-rows:\s*60px minmax\(0, 1fr\)\s*!important;[\s\S]*?"player opponent"\s*"main main"\s*!important;[\s\S]*?\.combat-main-area > \.hex-battlefield\s*\{[^}]*grid-area:\s*board\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(8, minmax\(0, 1fr\)\)\s*!important;[\s\S]*?\.mission-arena-fight \.combat-jutsu-card-wrap\s*\{[^}]*aspect-ratio:\s*1\.05 \/ 1\s*!important;/,
        "short landscape mission combat must use its width for compact dossiers and a contained board-left/control-right composition",
    );
    const compactHud = [...battleSkinCss.matchAll(/@container shinobi-combat \(min-width: 440px\) and \(max-height: 500px\) \{([\s\S]*?)\n\}/g)]
        .map(match => match[1]).find(block => block.includes(".combat-side-hud"));
    assert.ok(compactHud, "both mission and team fighters use the short combat container");
    assert.match(compactHud, /#combat \.combat-layout > \.combat-side-hud\s*\{[^}]*grid-template-rows:\s*13px 12px 12px minmax\(0, 1fr\)\s*!important;[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)\s*!important;[^}]*row-gap:\s*0\s*!important;/,
        "two resource rows must leave a fourth row for effects");
    assert.match(compactHud, /\.combat-side-hud > \.resource-line\s*\{[^}]*display:\s*grid\s*!important;[^}]*grid-area:\s*auto\s*!important;/,
        "all four resources must fit, including HP");
    assert.match(compactHud, /:is\(\.combat-mobile-effects, \.combat-pending-effects\)\s*\{[^}]*grid-area:\s*4 \/ 1 \/ 5 \/ -1\s*!important;[^}]*max-height:\s*none\s*!important;/,
        "the effects strip must fit its labels without the old 8px cap");
    assert.match(compactHud, /\.combat-mobile-effects:has\(\+ \.combat-pending-effects\)\s*\{\s*grid-column:\s*1\s*!important;\s*\}\s*#combat \.combat-mobile-effects \+ \.combat-pending-effects\s*\{\s*grid-column:\s*2\s*!important;/,
        "active and next-turn effects must be visible together");

    assert.match(
        missionCss,
        /@media \(orientation:\s*landscape\) and \(min-width:\s*480px\) and \(max-width:\s*1023px\) and \(max-height:\s*500px\)[\s\S]*?\.combat-layout\.has-action-notice > \.combat-main-area\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1\.55fr\) minmax\(203px, 0\.85fr\)\s*!important;/,
        "the 200%-zoom short-landscape board must retain its 280px tactical-width floor",
    );
    assert.match(
        missionCss,
        /@media \(orientation:\s*landscape\) and \(min-width:\s*480px\) and \(max-width:\s*1023px\) and \(max-height:\s*500px\)[\s\S]*?\.summon-pet-command > span\s*\{[^}]*font-size:\s*8px\s*!important;[^}]*white-space:\s*nowrap\s*!important;/,
        "short landscape must preserve the complete Summon label on one line",
    );

    // The fix is load-bearing on that class still reserving a track.
    assert.ok(
        (battleSkinCss.match(/\.combat-layout\.has-action-notice(?: \.combat-main-area)?\s*\{[^}]*grid-template-rows:[^}]*\}/g) ?? []).length >= 3,
        "battle-skin must still reserve the extra tip row on desktop, mobile, and short-mobile",
    );
    // Reserving the track is only half of it: the board itself has to MOVE into
    // the post-notice row, or it re-collapses under the notice on the flattened
    // mobile grid. (Inherited from the retired Arena.layout test — this screen is
    // now the one rendering .hex-battlefield under .has-action-notice.)
    assert.match(
        battleSkinCss,
        /\.combat-layout\.has-action-notice \.hex-battlefield\s*\{\s*grid-row:\s*4\s*!important;/,
        "mobile must move the battlefield to the reserved post-notice row",
    );
});

// The marker fits inside its orb anchor. Full-body art can extend above
// the anchor, so its HP badge needs additional headroom.
test("fighter HP badges clear their full-body sprites", () => {
    for (const side of ["player", "enemy"]) {
        const badge = missionSource.match(new RegExp(`key="${side}-hp"[\\s\\S]*?/>`));
        assert.ok(badge, `mission combat must render the ${side} HP badge`);
        assert.match(badge[0], /top=\{top \+ HEX_H \* 0\.85 - ORB - 16 - headroom\}/);
        assert.match(missionSource, new RegExp(`battlefieldSpriteHeadroom\\(ORB, ${side}BattleSprite\\)`));
    }
    const petBadge = missionSource.match(/key="pet-hp"[\s\S]*?\/>/);
    assert.ok(petBadge);
    assert.doesNotMatch(petBadge[0], /headroom/);
});

test("the mission summon command contains its icon and long lock copy", () => {
    assert.match(missionSource, /className=\{`summon-pet-command/);
    assert.equal((missionSource.match(/armBasicAction\("summon"\)/g) ?? []).length, 1, "mission combat must render one summon control that arms targeting");
    assert.match(missionSource, /<CombatHudLayout className="combat-log-wide" hasActionNotice=\{!mobileCombat\}>/);
    assert.doesNotMatch(missionSource, /combat-companion-panel|combat-companion-summon/);
    assert.match(
        battleSkinCss,
        /#combat\.mission-arena-fight \.shinobi-command-bar\s*\{[^}]*grid-template-columns: repeat\(8, minmax\(0, 1fr\)\) !important/s,
        "desktop PvE must keep Summon beside Cleanse in its eight-command strip",
    );
    assert.match(
        battleSkinCss,
        /#combat\.shinobi-combat-shell--solo \.combat-main-area \.combat-jutsu-bar,\s*#combat\.shinobi-combat-shell--solo \.combat-main-area \.combat-text-log\s*\{[^}]*grid-column: 1 \/ -1 !important;[^}]*grid-row: 6 !important;[^}]*width: calc\(50% - 3px\) !important;[^}]*max-width: calc\(50% - 3px\) !important;/s,
        "desktop PvE must divide the complete chat-free command deck equally between jutsu and log",
    );
    assert.match(
        battleSkinCss,
        /#combat\.shinobi-combat-shell--solo \.combat-main-area \.combat-jutsu-bar\s*\{[^}]*justify-self: start !important;[^}]*\}[\s\S]*?#combat\.shinobi-combat-shell--solo \.combat-main-area \.combat-text-log\s*\{[^}]*justify-self: end !important;/s,
        "the equal PvE panels must anchor to opposite edges with the normal desktop gap between them",
    );
    assert.match(
        missionCss,
        /\.summon-pet-command\s*\{[^}]*grid-template-rows:\s*14px 12px 11px\s*!important;[^}]*overflow:\s*hidden\s*!important;/s,
    );
    assert.match(
        missionCss,
        /\.summon-pet-command > \.cmd-icon > svg\s*\{[^}]*max-width:\s*100%;[^}]*max-height:\s*100%;/s,
    );
    assert.match(
        missionCss,
        /\.summon-pet-command > span\s*\{[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap\s*!important;/s,
    );
    assert.match(
        missionCss,
        /\.summon-pet-command > small\s*\{[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap\s*!important;/s,
    );
});

test("the enemy sprite faces its nearest living opponent without moving its anchor", () => {
    const enemyActor = missionSource.match(/<BattlefieldActor key="enemy-orb"[\s\S]*?<\/BattlefieldActor>/);
    assert.ok(enemyActor, "mission combat must still render the enemy BattlefieldActor");
    assert.match(
        enemyActor![0],
        /facing=\{spriteFacing\}/,
        "the sprite direction must derive from the authoritative actor positions",
    );
    assert.match(
        missionSource,
        /const spriteFacing = enemyBattleSprite[\s\S]{0,180}?battlefieldFacingTowardNearest\(enemy, session\.actors, w\)/,
        "portrait fallbacks must not pay for unused sprite-facing work",
    );
    assert.match(enemyActor![0], /transition: "left 280ms ease, top 280ms ease"/);
});

test("PvE enemy movement replays every server-authored tile instead of teleporting", () => {
    assert.match(
        missionSource,
        /session\.movements[\s\S]{0,260}?step\.actorId === "enemy"[\s\S]{0,260}?step\.seq > last/,
        "the board must consume only fresh authoritative enemy movement events",
    );
    assert.match(
        missionSource,
        /enemyMovementQueueRef\.current\.push\(\.\.\.freshSteps\)/,
        "all steps from one server-resolved AI turn must be queued in order",
    );
    assert.ok(
        (missionSource.match(/towerHexPixel\(displayEnemyPos, w\)/g) ?? []).length >= 2,
        "the enemy sprite and its HP badge must visit the same replayed tile",
    );
    assert.match(
        missionSource,
        /prefers-reduced-motion: reduce/,
        "the cosmetic replay must respect the player's reduced-motion preference",
    );
});

test("mission jutsu cards expose the same accessible detail dialog as PvP", () => {
    assert.match(missionSource, /className="combat-jutsu-help"/);
    assert.match(missionSource, /aria-label={`View \$\{j\.name\} jutsu details`}/);
    assert.match(missionSource, /<span className="combat-help-glyph" aria-hidden="true">\?<\/span>/);
    assert.match(missionSource, /<CombatDetailPortal/);
    assert.match(missionSource, /<JutsuEffectCards/);
    assert.match(
        missionSource,
        /\.\.\.\(jutsuCatalogById\[String\(inspectedJutsu\.id \?\? ""\)\] \?\? \{\}\),\s*\.\.\.inspectedJutsu/s,
        "the dialog must show trusted sealed mechanics while retaining authored descriptions",
    );
});

// The Tower dialog also serves the Catacombs, raids and 2v2. It once listed the
// stats without the tags, so a 0-power support jutsu looked like it did nothing.
test("every combat jutsu dialog lists the jutsu's tags at the fighter's mastery", () => {
    for (const source of [pvpSource, missionSource, towerSource]) {
        assert.match(source, /<div className="combat-jutsu-effects-list">\s*<JutsuEffectCards\s[^>]*masteryLevel=/);
    }
    assert.match(towerSource, /battleMastery\(character, myActor\?\.character/,
        "the Tower must use the sealed fighter's mastery, not the live save's");
});

// The Bloodline Maker writes its battle line into `description` too, and the
// server keeps it, so a player-authored jutsu can carry `%target` there. Printed
// raw, the token showed up verbatim in every combat inspect dialog. All three
// now fill it through the helper the Training Hall and Profile panels use, and
// a jutsu with no prose at all still renders no paragraph.
test("every combat jutsu dialog fills battle tokens instead of printing the description raw", () => {
    for (const [name, source, jutsuVar, proseVar, level] of [
        ["pvp", pvpSource, "inspectedJutsu", "detailDescription", "combatMasteryLevel"],
        ["mission", missionSource, "detailJutsu", "detailDescription", "mastery.level"],
        ["tower", towerSource, "inspectedLoadoutJutsu", "inspectedLoadoutDescription", "inspectedMastery.level"],
    ] as const) {
        const assignment = source.split(`const ${proseVar} =`)[1]?.split(";")[0];
        assert.ok(assignment?.includes(`jutsuDetailDescription(${jutsuVar}, ${level})`),
            `${name} must build its dialog prose with jutsuDetailDescription and current mastery`);
        assert.match(source, new RegExp(`\\{${proseVar} && <p className="combat-jutsu-detail-desc">\\{${proseVar}\\}</p>\\}`),
            `${name} must render the filled prose, and nothing when it is empty`);
        assert.doesNotMatch(source, new RegExp(`${jutsuVar}\\.description\\b`),
            `${name} must not print the jutsu's raw description`);
    }

    // The Tower's session jutsu is loosely typed: every field optional, and the
    // target a plain string. It must pass to the helper as it is.
    assert.equal(
        jutsuDetailDescription({ description: "Iron dust hardens around %target.", target: "OPPONENT" }),
        "Iron dust hardens around the target.",
    );
    assert.equal(jutsuDetailDescription({}), "", "a jutsu with no prose leaves the guard nothing to render");
});

// PvE lost its whole targeting telegraph when the browser reducer was retired:
// the CSS survived but no screen applied it, so an armed AOE showed nothing and
// the enemy hex was the only in-range tile with no fill. Both halves are easy to
// drop again silently — the classes are strings and the CSS is an !important
// ladder — so pin them.
test("PvE telegraphs where a tile-targeted cast lands and what it catches", () => {
    assert.match(
        missionSource,
        /isFootprintTile \? `ground-affected-tile mission-ground-preview-tile\$\{armedBuffTile \? " mission-ground-preview-sanctuary" : ""\}` : ""/,
        "the hovered cast must paint the tiles it would damage (gold for a buff tile)",
    );
    assert.match(
        missionSource,
        /isHittingTarget \? "jutsu-aoe-tile" : ""/,
        "legal centres whose blast reaches the enemy must be marked — touch never hovers",
    );
    // The preview must be derived from the shared impact helper, which
    // jutsu-impact-preview.contract.test.ts pins against the server planner.
    // Reimplementing the footprint locally is how a telegraph starts lying.
    assert.match(missionSource, /jutsuImpactPreviewTiles\(/, "the footprint must come from the shared helper");
    assert.doesNotMatch(
        missionSource,
        /const hittingTargets[\s\S]{0,400}?towerNeighbors\(enemyPos/,
        "the hit test must go through the helper, not a hand-rolled neighbour check",
    );
    // Hover is scoped to legal centres so mousing over the board can't re-render it.
    assert.match(missionSource, /onMouseEnter=\{tileTargets\.has\(i\) \?/);
    assert.match(missionSource, /onFocus=\{tileTargets\.has\(i\) \?/, "keyboard aiming must reach the same preview");
    assert.match(
        missionSource,
        /function resetTargeting\(\)[^}]*setHoverTile\(null\)/,
        "disarming must clear the preview or a stale ring outlives its jutsu",
    );

    // The enemy hex: battle-skin withholds the blue range wash from it, so the
    // target rule has to supply a fill of its own or it renders like an
    // unhighlighted tile. Measured before the fix: rgba(51,65,85,0.35), the
    // no-highlight default, while every other in-range tile was solid blue.
    const targetRule = territoryCss.match(/body \.arena-fullscreen \.hex-tile\.jutsu-target-tile\s*\{([^}]*)\}/);
    assert.ok(targetRule, "the target-tile rule must survive");
    assert.match(targetRule![1], /background:\s*rgba\([^)]*\)\s*!important/, "the target hex needs a fill, not just a ring");
    assert.match(targetRule![1], /outline:\s*3px solid var\(--gold\)\s*!important/, "…and must keep its gold ring");

    // The "this landing catches them" marker shares tiles with .dash-target-tile /
    // .ground-target-tile, which set outline with !important at equal specificity.
    // CSS resolves that by source order, so the marker MUST come after them or it
    // is inert — exactly how .dash-target-tile itself was once invisible.
    const dashAnchor = battleSkinCss.lastIndexOf(".arena-fullscreen .hex-tile:is(.hex-enemy, .hex-player).dash-target-tile");
    const hitAnchor = battleSkinCss.indexOf(".arena-fullscreen .hex-tile:is(.dash-target-tile, .ground-target-tile).jutsu-aoe-tile");
    assert.ok(dashAnchor > 0, "the dash-target rules must still exist");
    assert.ok(hitAnchor > 0, "the blast-connects marker must be styled over landing tiles");
    assert.ok(
        hitAnchor > dashAnchor,
        "the .jutsu-aoe-tile marker must be declared AFTER the dash/ground rules it shares !important specificity with, or it never paints",
    );
    assert.match(
        battleSkinCss.slice(hitAnchor, battleSkinCss.indexOf("}", hitAnchor)),
        /outline:\s*3px solid rgba\(250, 204, 21[^)]*\)\s*!important/,
        "the connects-marker must override the landing tile's own outline",
    );
    assert.match(
        battleSkinCss,
        /\.arena-fullscreen \.hex-tile\.ground-affected-tile\s*\{[^}]*background:\s*rgba\([^)]*\)\s*!important/,
        "the blast footprint needs a fill to read over the painted arena art",
    );
});

test("soft action rejections retain Solo and Tower targeting selection", () => {
    const missionSend = missionSource.slice(
        missionSource.indexOf("async function send("),
        missionSource.indexOf("function onTileClick", missionSource.indexOf("async function send(")),
    );
    assert.match(missionSend, /if \(!res\.applied\)[\s\S]*?setReject\([\s\S]*?\}\s*else\s*\{\s*resetTargeting\(\);/);

    const towerSend = towerSource.slice(
        towerSource.indexOf("async function send("),
        towerSource.indexOf("function onTileClick", towerSource.indexOf("async function send(")),
    );
    assert.match(towerSend, /if \(res\.applied\) \{[\s\S]*?clearTargeting\(\);[\s\S]*?\} else \{[\s\S]*?phase: "error"/);

    for (const [name, sendSource] of [["mission", missionSend], ["tower", towerSend]] as const) {
        const finallyBlock = sendSource.match(/finally\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? "";
        assert.doesNotMatch(finallyBlock, /setMode\("idle"\)|setSelJutsu\(null\)|setSelWeaponId\(""\)/,
            `${name} finally block must not discard a softly rejected action`);
    }
});

test("Solo and Tower mirror PvP's legacy self-buff targeting classifier", () => {
    for (const source of [missionSource, towerSource]) {
        assert.match(source, /!isMoveJutsu\(j\)/);
        assert.match(source, /target !== "EMPTY_GROUND"/);
        assert.match(source, /!pvpAffectsOpponent/);
    }
});

test("Solo and Tower submit highlighted movement-jutsu tiles through the jutsu path", () => {
    for (const [name, source, rangeSet] of [
        ["mission", missionSource, "rangeTiles"],
        ["tower", towerSource, "jutsuRangeTiles"],
    ] as const) {
        const moveNeedle = `if (mode === "jutsu" && selJutsu?.id && isMoveJutsu(selJutsu) && ${rangeSet}.has(tile))`;
        const moveBranch = source.indexOf(moveNeedle);
        const groundBranch = source.indexOf('if (mode === "jutsu" && selJutsu?.id && selJutsu.target === "EMPTY_GROUND"');
        assert.ok(moveBranch >= 0, `${name} must submit a highlighted movement-jutsu destination`);
        assert.ok(groundBranch > moveBranch, `${name} must classify movement before generic ground targeting`);
        assert.match(
            source.slice(moveBranch, groundBranch),
            /send\(\{ type: "jutsu", jutsuId: selJutsu\.id, tile \}\)/,
            `${name} movement must retain its jutsu id and destination tile`,
        );
    }
});

test("Tower removes the action guidance strip and disables off-turn actions semantically", () => {
    assert.doesNotMatch(towerSource, /className="[^"]*tower-action-guidance/, "the removed guidance panel must not occupy the controls area");
    assert.match(towerSource, /id="tower-action-guidance" className="tower-sr-only"/, "guidance remains available to screen readers without adding a visible strip");
    assert.ok(towerSource.includes('id="tower-action-guidance" className="tower-sr-only"')
        && towerSource.includes('Choose an action.'),
        "the action hint remains accessible without returning as a visible strip");
    assert.match(towerTacticalCss, /\.tower-sr-only \{[^}]*clip: rect\(0, 0, 0, 0\)/s,
        "the guidance remains visually hidden while available to assistive technology");
    assert.doesNotMatch(towerTacticalCss, /\.tower-action-guidance\s*\{/);
    assert.doesNotMatch(towerTacticalCss, /\.tower-action-state\s*\{/,
        "the removed guidance panel must not retain layout geometry");
    assert.ok(towerSource.indexOf('className="tower-resource-rail tower-header-resource-rail"') < towerSource.indexOf('className="tower-action-dock"'),
        "the compact combat-resource rail must be in the fight header");
    assert.match(towerSource, /function armJutsuCard[\s\S]*?if \(busy \|\| !myTurn\) return;/,
        "Tower's handler must reject keyboard/programmatic off-turn arming");
    assert.ok((towerSource.match(/disabled=\{!myTurn \|\|/g) ?? []).length >= 9,
        "Tower action buttons must be natively disabled off turn");
    assert.ok((towerSource.match(/aria-pressed=\{/g) ?? []).length >= 6,
        "Tower toggle actions must expose their armed state");
    assert.match(towerSource, /const adjustedActionAp = \(base: number\) => adjustedCombatApCost/,
        "Tower cards and commands must mirror canonical Lag/Overclock costs");
    assert.doesNotMatch(towerSource, /session\.activeAp < (?:30|40|60)/,
        "Tower controls must not gate paid actions with raw AP constants");
    assert.match(towerSource, /isElementallySealedForDisplay/,
        "Tower jutsu affordance must mirror the canonical Elemental Seal gate");
});

test("combat detail focus never scrolls the contained action tray", () => {
    const focusCalls = combatDetailPortalSource.match(/\.focus\(([^)]*)\)/g) ?? [];
    assert.ok(focusCalls.length >= 4, "the portal must still manage open, trap, and return focus");
    for (const call of focusCalls) {
        assert.match(call, /preventScroll:\s*true/, `${call} must opt out of browser scroll restoration`);
    }
});

test("mission desktop restores the dossier-board-dossier composition and full-width battlefield", () => {
    assert.match(
        missionSource,
        /<ShinobiCombatShell[\s\S]*?mode="solo"/,
        "mission combat must opt into the shared solo shell so its layout and log contracts are active",
    );
    assert.doesNotMatch(missionSource, /<CombatBoardStage(?:\s|>)/);

    assert.match(
        missionCss,
        /html\[data-vp="xl"\][\s\S]*?html\[data-vp="lg"\][\s\S]*?\.combat-side-hud:first-child\s*\{[^}]*display:\s*flex\s*!important;/,
        "the in-grid player dossier must remain visible on wide mission combat",
    );
    assert.match(
        missionCss,
        /grid-template-columns:\s*clamp\(180px, 13vw, 190px\) minmax\(0, 1fr\) clamp\(180px, 13vw, 190px\)\s*!important;/,
        "wide mission combat must keep slimmer player/opponent dossiers around a dominant battlefield column",
    );
    assert.match(
        missionCss,
        /grid-template-areas:\s*"player main opponent"\s*!important;/,
        "mission desktop must preserve all three shell regions in one row",
    );
    assert.match(
        missionCss,
        /grid-template-areas:\s*"player main opponent"\s*!important;[\s\S]*?height:\s*100%\s*!important;/,
        "mission desktop must fill the framed shell content box without creating a hidden scroll range",
    );
    assert.match(
        missionCss,
        /@media \(min-width:\s*1024px\) and \(max-width:\s*1279px\),\s*\(min-width:\s*1024px\) and \(max-height:\s*719px\)[\s\S]*?grid-template-rows:\s*clamp\(84px, 14dvh, 104px\) minmax\(0, 1fr\)\s*!important;[\s\S]*?"player opponent"\s*"main main"\s*!important;[\s\S]*?minmax\(160px, 1fr\)/,
        "compact desktop and zoom-equivalent fights must give the complete tactical HUD its own full-width row",
    );
    assert.match(
        missionCss,
        /\.combat-layout\.has-action-notice > \.combat-main-area\s*\{[\s\S]*?grid-template-rows:\s*clamp\(64px, 8dvh, 72px\)\s*26px\s*minmax\(240px, 1fr\)\s*52px\s*64px\s*clamp\(108px, 14dvh, 124px\)\s*!important;/,
        "desktop mission combat must reserve the flexible majority of its height for the tactical board and a real lower panel",
    );
    assert.match(
        missionCss,
        /grid-template-areas:\s*"ap"\s*"terrain"\s*"board"\s*"tabs"\s*"commands"\s*"panel"\s*!important;/,
        "desktop mission combat must not inherit a phantom seventh named row from the shared shell",
    );

    assert.match(
        missionCss,
        /\.combat-main-area\.bt-log \.combat-text-log:not\(\.is-expanded\)\s*\{[^}]*display:\s*block\s*!important;[^}]*grid-row:\s*5 \/ 7\s*!important;[^}]*min-height:\s*178px\s*!important;/s,
        "desktop mission combat must expose a dedicated scroll-owned battle-log panel",
    );
    assert.doesNotMatch(
        missionCss,
        /\.combat-main-area\.bt-log \.combat-text-log\s*\{[^}]*height:\s*100%\s*!important;/s,
        "the collapsed log sizing rule must not override the expanded safe-area dialog",
    );
    assert.match(missionCss, /\.combat-main-area\.bt-actions \.combat-text-log/,
        "the collapsed header-only log must not remain under the action tray");
    assert.match(missionCss, /\.mission-arena-fight \.battle-tab\s*\{[^}]*min-height:\s*44px/s,
        "desktop battle tabs must remain full-size touch targets at the 1024px boundary");
    assert.match(missionCss, /\.mission-arena-fight \.hex-battlefield\s*\{[^}]*grid-column:\s*1 \/ -1\s*!important;[^}]*grid-row:\s*3\s*!important;/s,
        "the desktop battlefield must fill the center grid instead of auto-placing into an implicit sliver");
    assert.match(missionCss, /\.mission-arena-fight \.combat-action-notice\s*\{[^}]*grid-column:\s*1 \/ -1\s*!important;[^}]*grid-row:\s*3\s*!important;/s,
        "the desktop notice must overlay the full-width battlefield cell without creating an implicit column");
    assert.match(missionSource, /const ORB = 68;/,
        "solo battlefield combatants must retain the larger readable actor anchor");

    const desktopBoardRule = battleSkinCss.match(
        /\.arena-fullscreen\.pvp-battle-layout \.hex-battlefield,[\s\S]*?\{([^}]*)\}/,
    );
    assert.ok(desktopBoardRule, "desktop combat must retain its battlefield sizing rule");
    assert.match(desktopBoardRule![1], /height:\s*100%\s*!important/);
    assert.match(desktopBoardRule![1], /width:\s*100%\s*!important/);

    const desktopTabsRule = battleSkinCss.match(
        /\.arena-fullscreen\.pvp-battle-layout \.battle-tabbar\s*\{([^}]*)\}/,
    );
    assert.ok(desktopTabsRule, "desktop combat must retain its tab-bar rule");
    assert.match(desktopTabsRule![1], /display:\s*none\s*!important/,
        "the shared PvP desktop default stays unchanged; mission combat overrides it with its dedicated panel switch");
});

test("every live shinobi fight uses the shared viewport-level combat instance", () => {
    assert.match(
        combatInstanceSource,
        /createPortal\(combat, document\.body\)/,
        "the shared fight boundary must mount directly under body, outside every menu and page layout",
    );

    assert.match(
        shinobiCombatShellSource,
        /<CombatInstance(?:\s|>)/,
        "the shared PvP/Solo presentation shell must retain the viewport-level combat boundary",
    );

    assert.match(towerSource, /<ShinobiCombatShell(?:\s|>)/, "tower PvE/PvP must render through the shared shell");
    assert.match(missionSource, /<ShinobiCombatShell(?:\s|>)/, "mission PvE must render through the shared solo shell");
    assert.match(pvpSource, /<ShinobiCombatShell(?:\s|>)/, "session PvP must render through ShinobiCombatShell");

    assert.ok(
        (pvpSource.match(/<(?:CombatInstance|ShinobiCombatShell)(?:\s|>)/g) ?? []).length >= 2,
        "PvP must use the instance boundary while connecting and the shared shell after the session loads",
    );

    const cssWithoutComments = battleSkinCss.replace(/\/\*[\s\S]*?\*\//g, "");
    const rootRule = cssWithoutComments.match(/html body > \.arena-fullscreen\.combat-instance\s*\{([^}]*)\}/);
    assert.ok(rootRule, "the shared combat instance must own a direct-body viewport rule");
    assert.match(rootRule![1], /position:\s*fixed\s*!important/, "responsive arena rules must not put a fight back in document flow");
    assert.match(rootRule![1], /inset:\s*0\s*!important/, "the fight must begin at the visible viewport edge");
    assert.match(rootRule![1], /height:\s*100dvh\s*!important/, "generic desktop height:auto must not make the fight page-sized");
    assert.match(rootRule![1], /max-height:\s*100dvh\s*!important/, "the fight must remain bounded to one viewport");
    assert.match(rootRule![1], /overflow:\s*hidden\s*!important/, "combat bands must stay inside the viewport-owned shell");

    assert.match(
        cssWithoutComments,
        /body:has\(> \.combat-instance\)\s*\{[^}]*overflow:\s*hidden\s*!important/,
        "the covered app page must not scroll underneath any active fight",
    );
});

// The combat mobile/desktop boundary is duplicated across THREE stylesheets. The
// test above only compared two of them, which is how 24-combat-mobile-restore.css
// sat at 800/801 unnoticed while the other two moved to 1023/1024.
//
// A specificity accident masked the drift: battle-skin's compact rules are keyed on
// `.arena-fullscreen.pvp-battle-layout` (two classes) and outrank the plain
// `.arena-fullscreen` selectors in the restore file, so Arena, PvP and mission
// fights — all of which add `pvp-battle-layout` — looked right. Battle Towers
// renders a bare `.arena-fullscreen`, so tower fights alone flipped to the desktop
// 3-column grid at 801px while every other fight stayed compact until 1024px: the
// same window width, two different combat shells.
test("all three combat stylesheets share one mobile/desktop boundary", () => {
    // `.arena-fullscreen .combat-layout` is the grid definition that actually
    // switches shells, so read the bound off the block that contains it.
    const restoreMobileBound = (() => {
        const anchor = combatRestoreCss.indexOf(".arena-fullscreen .combat-layout {");
        assert.ok(anchor > 0, "combat restore must still define the mobile .combat-layout grid");
        const bounds = [...combatRestoreCss.slice(0, anchor).matchAll(/@media \(max-width:\s*(\d+)px\)\s*\{/g)];
        assert.ok(bounds.length, "the mobile .combat-layout grid must live inside a max-width block");
        return Number(bounds[bounds.length - 1][1]);
    })();

    const battleSkinMobileBound = (() => {
        const anchor = battleSkinCss.indexOf(".combat-layout.has-action-notice .hex-battlefield");
        assert.ok(anchor > 0, "battle-skin must still pin the battlefield on the flattened mobile grid");
        const bounds = [...battleSkinCss.slice(0, anchor).matchAll(/@media \(max-width:\s*(\d+)px\)\s*\{/g)];
        return Number(bounds[bounds.length - 1][1]);
    })();

    assert.equal(
        restoreMobileBound,
        battleSkinMobileBound,
        `24-combat-mobile-restore.css switches the combat grid at max-width ${restoreMobileBound}px but ` +
        `battle-skin.css uses ${battleSkinMobileBound}px — Battle Towers (no .pvp-battle-layout class) would ` +
        `get a different combat shell than Arena at the same window width`,
    );

    // The desktop half must be exactly one pixel above the mobile half, or the
    // boundary either overlaps (both apply) or gaps (neither does).
    const restoreDesktopBound = (() => {
        const opener = /@media \(min-width:\s*(\d+)px\)\s*\{/g;
        const found: number[] = [];
        for (let m = opener.exec(combatRestoreCss); m !== null; m = opener.exec(combatRestoreCss)) {
            found.push(Number(m[1]));
        }
        assert.ok(found.length, "combat restore must still carry a desktop min-width block");
        return Math.max(...found);
    })();

    assert.equal(
        restoreDesktopBound,
        restoreMobileBound + 1,
        `the desktop combat block opens at min-width ${restoreDesktopBound}px but the mobile block ends at ` +
        `${restoreMobileBound}px — they must be adjacent`,
    );
});

// The phone HUD used to frame the basic commands and the jutsu/weapon/item
// loadout as two separate bands. On a 412x680 phone that spent ~150px of chrome
// above an 86px loadout slot, which showed one clipped card row. Both surfaces
// now live inside one `.combat-action-tray`, which is `display: contents`
// everywhere except phone portrait — where it is the single bordered scrollport.
test("both shell fights merge commands and loadout into one phone action tray", () => {
    assert.match(
        combatHudSource,
        /export function CombatActionTray\([\s\S]*?classNames\("combat-action-tray", className\)/,
        "the shared layout must own the tray element",
    );

    for (const [name, source] of [["solo", missionSource], ["PvP", pvpSource]] as const) {
        const trays = jsxElementsByTag(source, 'CombatActionTray');
        assert.equal(trays.length, 1, `${name} combat must render exactly one action tray`);
        const tray = trays[0].body;
        assert.match(tray, /<CombatCommandBar/, `${name} basic commands belong inside the tray`);
        assert.match(
            tray,
            /className="jutsu-layout-card combat-jutsu-bar"/,
            `${name} jutsu, weapons and items belong inside the same tray`,
        );
        // The log is a peer of the tray, not a child: the tab switch swaps the
        // whole tray out for it, and nesting would make the log inherit the
        // tray's scrollport.
        assert.doesNotMatch(tray, /<PlainCombatBattleLog/, `${name} battle log must stay outside the tray`);
    }
});

test("the action tray is inert outside phone portrait and the sole scrollport inside it", () => {
    // Desktop, compact desktop and short landscape place every band with an
    // explicit grid-area; an extra box with the default `order: 0` would sort
    // ahead of all of them and take row 1. `display: contents` keeps the tray
    // out of every layout it does not own.
    assert.match(
        battleSkinCss,
        /\.combat-action-tray \{ display: contents; \}/,
        "the tray must default to display: contents so non-phone tiers are untouched",
    );

    const phoneTray = battleSkinCss.match(
        /#combat \.combat-action-tray \{([^}]*)\}/,
    );
    assert.ok(phoneTray, "phone portrait must promote the tray to a real element");
    assert.match(phoneTray![1], /display: flex !important/);
    assert.match(phoneTray![1], /grid-row: 5 \/ span 2 !important/,
        "the tray spans the commands and loadout tracks so the six-track phone grid keeps its count");
    assert.match(phoneTray![1], /overflow: hidden auto !important/,
        "the tray owns the scroll so commands and cards scroll as one list");
    assert.match(
        battleSkinCss,
        /#combat \.combat-action-tray > \.combat-jutsu-bar \{[^}]*overflow: visible !important;/s,
        "the loadout must hand its overflow up to the tray instead of scrolling separately",
    );
    assert.match(
        battleSkinCss,
        /#combat \.combat-main-area\.bt-log \.combat-action-tray \{\s*display: none !important;/,
        "the log tab replaces the tray rather than painting a second empty frame",
    );

    // `.combat-main-area > .shinobi-command-bar` stopped matching the moment the
    // tray wrapped it, which handed placement to the legacy has-action-notice
    // row pins and collapsed the short-landscape board to 0px.
    assert.doesNotMatch(
        battleSkinCss,
        /\.combat-main-area > \.(?:shinobi-command-bar|combat-jutsu-bar)\b/,
        "grid-area pins for the wrapped surfaces must use a descendant combinator",
    );
});

test("the compact command chip keeps its cost readable and its full copy announced", () => {
    for (const [name, source] of [["solo", missionSource], ["PvP", pvpSource]] as const) {
        const bar = source.slice(source.indexOf("<CombatCommandBar"), source.indexOf("</CombatCommandBar>"));
        assert.ok(bar.length > 0, `${name} must still render a command bar`);
        assert.ok(
            (bar.match(/<span className="cmd-detail">/g) ?? []).length >= 6,
            `${name} command costs must split the AP figure from the rest so a 51px chip can show the number`,
        );
        assert.match(bar, /AP<span className="cmd-detail">/,
            `${name} must keep the AP value outside the collapsible remainder`);
    }

    // Clipped, not display:none — the range, secondary resource and cooldown
    // stay in the button's accessible name on a phone.
    assert.match(
        battleSkinCss,
        /#combat \.combat-action-tray > \.shinobi-command-bar > button > small > \.cmd-detail \{[^}]*clip-path: inset\(50%\) !important;/s,
        "the hidden half of the cost line must stay in the accessibility tree",
    );
    assert.doesNotMatch(
        battleSkinCss,
        /\.cmd-detail \{[^}]*display: none/s,
        "removing the detail from the a11y tree would drop range and cooldown for screen readers",
    );

    // 44px stays the touch floor for both the chips and the tab switch; only
    // the frames and the 15px display type were reclaimed.
    assert.match(
        battleSkinCss,
        /#combat \.combat-action-tray > \.shinobi-command-bar > button \{[^}]*min-height: 44px !important;/s,
    );
    assert.match(
        battleSkinCss,
        /#combat \.battle-tab \{[^}]*min-height: 44px !important;/s,
    );
});

test("mobile rejection feedback stays inside the loadout instead of adding an outer combat grid item", () => {
    const tray = jsxElementsByTag(missionSource, 'CombatActionTray')[0]?.body;
    assert.ok(tray);
    assert.match(tray, /^\s*<CombatCommandBar/);
    const loadout = tray.indexOf('className="jutsu-layout-card combat-jutsu-bar"');
    const feedback = tray.indexOf('className="combat-mobile-feedback"');
    assert.ok(loadout >= 0 && feedback > loadout, "the live alert belongs to the existing loadout scroll surface on portrait and short landscape");
    assert.equal((tray.match(/className="combat-mobile-feedback"/g) ?? []).length, 1);
});
