import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { jsxElementsByTag } from "../../scripts/test-helpers/jsx-source";

const source = readFileSync(new URL("./BattleTowerFight.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles/battle-skin.css", import.meta.url), "utf8");
const tacticalCss = readFileSync(new URL("../styles/tower-tactical.css", import.meta.url), "utf8");
const combatCoreCss = readFileSync(new URL("../styles/index/06-combat-core.css", import.meta.url), "utf8");

describe("Tower narrow combat composition", () => {
    it("keeps the phone action tray and both team rosters independently scrollable", () => {
        assert.match(
            tacticalCss,
            /@media \(max-width: 640px\) \{[\s\S]*?#combat\.tower-tactical-combat \.tower-fight-grid \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\) !important/,
            "phone grid must override the older important two-column layout",
        );
        assert.match(tacticalCss, /#combat\.tower-tactical-combat \.tower-roster-list \{[\s\S]*?overflow-y: auto;[\s\S]*?touch-action: pan-y/);
        assert.match(tacticalCss, /\.combat-action-tray\.tower-action-dock \{[\s\S]*?overflow: hidden auto !important;[\s\S]*?touch-action: pan-y/);
        assert.match(source, /className="tower-roster-rail tower-squad-rail"/);
        assert.match(source, /className="tower-roster-rail tower-enemy-rail"/);
    });

    it("reserves a usable portrait board and contains both action bands", () => {
        assert.match(css, /@media \(max-width: 979px\) \{/,
            "portrait tablets through 979px must keep the same explicit board/rail containment as phones");
        assert.match(css, /grid-template-rows: minmax\(0, 1fr\) 82px !important/);
        assert.match(css, /\.tower-board-area \{[\s\S]*?min-height: 90px !important/);
        assert.match(source, /className="tower-action-dock"/);
        assert.match(source, /<BattleTabBar tab=\{battleTabs\.tab\}/,
            "compact Tower combat must expose the same Actions/Battle Log switch as the PvP HUD");
        assert.match(tacticalCss, /\.combat-action-tray\.tower-action-dock > \.shinobi-command-bar \{[\s\S]*?display: grid !important;[\s\S]*?grid-template-columns: repeat\(7, minmax\(0, 1fr\)\) !important;/);
        assert.equal(jsxElementsByTag(source, 'CombatActionTray').filter(tray => tray.className === 'tower-action-dock').length, 1);
        assert.match(
            tacticalCss,
            /@media \(max-width: 979px\) \{[\s\S]*?\.tower-action-dock \.combat-equipped-jutsu-grid \{[\s\S]*?grid-template-columns: repeat\(auto-fill, minmax\(100px, 1fr\)\) !important;[\s\S]*?grid-auto-flow: row !important;[\s\S]*?overflow: visible !important;/,
            "compact Tower loadouts must wrap into rows in the shared vertical tray",
        );
        assert.match(
            css,
            /html body > \.arena-fullscreen\.shinobi-combat-shell \.combat-equipped-jutsu-grid \{[\s\S]*?grid-template-columns: repeat\(auto-fill, minmax\(clamp\(100px, 12cqw, 132px\), 1fr\)\) !important;/,
            "compact Tower loadouts must inherit the same responsive card floor as PvP and PvE",
        );
    });

    it("keeps real turn order while omitting removed briefing and threat chrome", () => {
        assert.doesNotMatch(tacticalCss, /#combat\.tower-tactical-combat \.tower-turn-queue[\s\S]{0,180}?display: none !important;/);
        assert.match(source, /remainingTurnActors\.length > 0 && \([\s\S]{0,120}?className="tower-turn-queue"/);
        assert.doesNotMatch(source, /tower-threat-summary|buildTowerThreatSummary/);
        assert.doesNotMatch(source, /tower-mechanics-details|Mission briefing &amp; battle rules/);
        assert.doesNotMatch(tacticalCss, /tower-mechanics-details/);
        assert.doesNotMatch(source, /tower-field-tools|tower-board-toolbar|tower-board-controls|tower-header-stat/,
            "the fitted battlefield must not mount view controls or duplicate fighter vitals in its header");
        assert.match(
            tacticalCss,
            /#combat\.tower-tactical-combat \.tower-action-dock > \.shinobi-command-bar \{[\s\S]*?grid-template-columns: repeat\(auto-fit, minmax\(64px, 1fr\)\) !important;[\s\S]*?overflow: hidden !important;/,
            "desktop basic actions must fit the available main column without a clipped horizontal rail",
        );
    });

    it("keeps the narrow enemy-rail battle log header inside its bounds", () => {
        assert.match(
            tacticalCss,
            /\.tower-rail-battle-log:not\(\.is-expanded\) \.combat-log-turn,[\s\S]*?\.tower-rail-battle-log:not\(\.is-expanded\) \.combat-log-expand-label \{\s*display: none;/,
        );
        assert.match(
            tacticalCss,
            /\.tower-rail-battle-log:not\(\.is-expanded\) \.combat-log-expand \{[\s\S]*?width: 36px;[\s\S]*?min-width: 36px;/,
        );
        assert.match(
            tacticalCss,
            /\.tower-rail-battle-log:not\(\.is-expanded\) \.combat-log-title \{[\s\S]*?flex-direction: column;[\s\S]*?overflow: hidden;/,
        );
    });

    it("spends the compact action dock on commands and the shared loadout scale", () => {
        assert.match(
            tacticalCss,
            /@media \(max-width: 979px\) \{[\s\S]*?\.tower-action-dock > \.shinobi-command-bar \{[\s\S]*?height: 48px;[\s\S]*?\.tower-action-dock > \.combat-jutsu-bar \{[\s\S]*?height: auto !important/,
            "compact layouts must leave the card grid at its natural height inside the tray",
        );
        assert.match(css, /@media \(max-width: 979px\) and \(max-height: 500px\) \{/);
        assert.match(css, /\.tower-fight-grid > aside \{\s*display: none !important/);
        assert.match(css, /@media \(max-width: 979px\) and \(max-height: 500px\) \{[\s\S]*?\.tower-fight-header \{[\s\S]*?flex: 0 0 44px/);
        assert.match(css, /\.tower-fight-header > button \{[\s\S]*?height: 44px;[\s\S]*?min-height: 44px/);
        assert.match(source, /id="tower-action-guidance" className="tower-sr-only"/,
            "action guidance must remain available to screen readers without a visible strip");
        assert.match(tacticalCss, /\.tower-sr-only \{[\s\S]*?position: absolute;[\s\S]*?width: 1px;[\s\S]*?height: 1px;[\s\S]*?overflow: hidden;/);
    });

    it("gives the battlefield the compact 960 by 600 browser-zoom tier", () => {
        assert.match(css, /@media \(max-width: 979px\) \{/);
        assert.match(css, /@media \(max-width: 979px\) and \(max-height: 500px\) \{[\s\S]*?\.tower-fight-grid > aside \{\s*display: none/);
        assert.match(source, /id="tower-action-guidance" className="tower-sr-only"/);
        assert.match(
            tacticalCss,
            /@media \(max-width: 979px\) and \(max-height: 640px\) \{[\s\S]*?grid-template-rows: minmax\(0, 1fr\) !important;[\s\S]*?\.tower-fight-grid > aside \{[\s\S]*?display: none !important/,
            "short compact layouts must spend the roster row on the tactical canvas",
        );
    });

    it("keeps short-landscape board tiles reachable and the first technique tappable", () => {
        assert.match(
            tacticalCss,
            /@media \(max-width: 979px\) and \(max-height: 500px\) \{[\s\S]*?\.tower-board-stage > \.tower-board-area \{[\s\S]*?flex-basis: 90px !important;[\s\S]*?height: 90px !important;[\s\S]*?min-height: 90px !important;/,
            "short landscape keeps the board at its usable floor with the guidance band removed",
        );
        assert.match(source, /session\.partySize > 1 \? " tower-party-pve-fight"/);
        assert.doesNotMatch(source, /tower-mechanics-details/);
    });

    it("keeps a full tap target visible in short three-rail desktop layouts", () => {
        assert.match(
            tacticalCss,
            /\.tower-action-dock \{[\s\S]*?flex: 0 0 244px;[\s\S]*?min-height: 244px;[\s\S]*?max-height: 244px;/,
            "the desktop action dock must reclaim the removed guidance row",
        );
        assert.match(
            tacticalCss,
            /@media \(min-width: 980px\) \{[\s\S]*?\.tower-action-dock > \.combat-jutsu-bar \{[\s\S]*?display: block !important;[\s\S]*?height: 192px !important;[\s\S]*?\.tower-action-dock > \.combat-jutsu-bar::before \{[\s\S]*?content: none !important;[\s\S]*?\.tower-action-dock \.combat-equipped-jutsu-grid \{[\s\S]*?grid-auto-flow: row !important;[\s\S]*?grid-auto-columns: auto !important;[\s\S]*?grid-auto-rows: 86px !important;[\s\S]*?height: 100% !important;[\s\S]*?overflow-y: auto !important;[\s\S]*?\.tower-action-dock \.combat-jutsu-card-wrap \{[\s\S]*?height: 86px !important;[\s\S]*?max-height: 86px !important;[\s\S]*?\.tower-action-dock \.combat-jutsu-thumb \{[\s\S]*?position: absolute !important;[\s\S]*?height: 100% !important;[\s\S]*?\.tower-action-dock \.combat-jutsu-name \{[\s\S]*?position: absolute !important;[\s\S]*?inset: auto 0 17px !important;/,
            "desktop Tower cards must use PvP/PvE card rows with vertical loadout scrolling",
        );
        assert.match(
            tacticalCss,
            /@media \(min-width: 1024px\) and \(max-height: 900px\) \{[\s\S]*?\.tower-action-dock \.basic-action-bar button \{[\s\S]*?height: 44px !important;[\s\S]*?max-height: 44px !important;/,
            "1024x768 must not leave the first technique clipped below the fixed combat viewport",
        );
    });

    it("keeps a first technique tappable on the smallest portrait", () => {
        assert.match(
            tacticalCss,
            /@media \(max-width: 360px\) and \(max-height: 600px\) \{[\s\S]*?\.tower-fight-grid > aside \{[\s\S]*?display: none !important;[\s\S]*?\.tower-turn-queue \{[\s\S]*?display: none;/,
        );
        assert.match(
            tacticalCss,
            /@media \(max-width: 360px\) and \(max-height: 600px\) \{[\s\S]*?\.tower-board-area \{[\s\S]*?flex-basis: clamp\(224px, 40dvh, 240px\);[\s\S]*?min-height: clamp\(224px, 40dvh, 240px\) !important;/,
            "the shortest portrait must reserve a complete first-technique tap target",
        );
        assert.match(source, /className="tower-fight-turn-pill"[\s\S]*?className="tower-fight-turn-label" aria-live="polite"/,
            "the compact header must retain the authoritative current-turn announcement when the duplicate queue is hidden");
    });

    it("names every tile and gives targetable actors one same-hex semantic button", () => {
        assert.match(source, /const tileLabel = buildTowerTileLabel\(\{/);
        assert.match(source, /aria-label=\{tileLabel\}/);
        assert.match(source, /data-combat-tile=\{pos\}/);
        assert.match(source, /tabIndex=\{tileActionable \? 0 : -1\}/);
        assert.match(source, /aria-hidden=\{!tileActionable\}/);
        assert.match(source, /inert=\{!tileActionable \? true : undefined\}/);
        assert.match(source, /const targetable = enemiesInRange\.has\(a\.id\)[\s\S]*?!isSelfCastJutsu\(selJutsu\)[\s\S]*?!isMoveJutsu\(selJutsu\)[\s\S]*?selJutsu\.target !== "EMPTY_GROUND"/,
            "movement and empty-ground jutsu must not expose occupied actors as selectable targets");
        assert.match(source, /<button key=\{a\.id\} type="button" className="tower-board-actor" onClick=\{\(\) => onTileClick\(a\.pos\)\}/);
        assert.match(source, /const inspectable = mode === "idle" \|\| !myTurn;/,
            "inspection must yield to movement and ground-target aiming");
        assert.match(source, /const actorActionable = targetable \|\| selfTargetable \|\| allyTargetable \|\| inspectable;/);
        assert.match(source, /tabIndex=\{!busy && actorActionable \? 0 : -1\}/);
        assert.match(source, /aria-hidden=\{busy \|\| !actorActionable\}/);
        assert.match(source, /inert=\{busy \|\| !actorActionable \? true : undefined\}/);
        assert.match(source, /onMouseEnter=\{a\.side === "enemy" \? \(\) => setHoverEnemyPos\(a\.pos\) : undefined\}/);
        assert.match(source, /<BattlefieldActor[\s\S]*?label=\{a\.name\}/);
    });

    it("keeps targeting feedback while omitting replay and score chrome", () => {
        assert.match(source, /className="tower-action-forecast"/);
        assert.doesNotMatch(source, /className="tower-last-action"/);
        assert.match(source, /className=\{`tower-impact-floater/);
        assert.doesNotMatch(source, /className="tower-score-dossier"/);
        assert.match(source, /towerEnemyIntent\(inspectedActor, session\)/);
        assert.match(tacticalCss, /\.tower-action-forecast \{[\s\S]*?position: absolute;[\s\S]*?pointer-events: none;/,
            "target previews must overlay the map temporarily instead of shrinking it");
        assert.doesNotMatch(tacticalCss, /tower-last-action/);
        assert.doesNotMatch(source, /party intent marker/i,
            "this pass explicitly excludes party intent markers");
    });

    it("submits highlighted movement-jutsu destinations through the jutsu action path", () => {
        const moveBranch = source.indexOf('if (mode === "jutsu" && selJutsu?.id && isMoveJutsu(selJutsu) && jutsuRangeTiles.has(tile))');
        const groundBranch = source.indexOf('if (mode === "jutsu" && selJutsu?.id && selJutsu.target === "EMPTY_GROUND"');
        assert.ok(moveBranch >= 0, "movement jutsu must have a tile submit branch");
        assert.ok(groundBranch > moveBranch, "movement jutsu must resolve before generic ground targeting");
        assert.match(source.slice(moveBranch, groundBranch), /send\(\{ type: "jutsu", jutsuId: selJutsu\.id, tile \}\)/);
        assert.match(source, /isJutsuMoveTarget[\s\S]*?"jutsu move destination"/);
        assert.match(source, /TOWER_SPIRE_PORTRAITS\[spireMeta\.boss\.key\]/);
        assert.match(source, /resolveTowerCombatantArt\(visual, sharedImages\)\.src/);
    });

    it("uses the stable versioned retry transport for default Tower MPvE actions", () => {
        assert.match(source, /submitTowerActionWithLostResponseRetry/);
        assert.match(source, /submitTowerActionWithLostResponseRetry\(runId, me, action, session\.actionVersion\)/);
        assert.match(source, /actionFn\s*\?\s*await actionFn\(runId, me, action\)/);
    });

    it("announces authoritative phase and log updates without changing layout", () => {
        assert.match(source, /<ShinobiCombatShell[\s\S]*?mode="tactical"[\s\S]*?className=\{`screen-battleTowerFight pvp-battle-layout tower-tactical-combat\$\{variant === "team-pvp" \? " tower-team-pvp-fight" : session\.partySize > 1 \? " tower-party-pve-fight" : ""\}`\}/,
            "Tower must preserve the shared shell and distinct authoritative PvP/party MPvE variants");
        assert.match(source, /session\.runId === previous\.run && triggeredCount > previous\.count/);
        assert.match(source, /setAnnouncedPhase\(phaseKey\);[\s\S]*?announcedPhase === phaseKey && !transforming && !showIntro\s*\? buildTowerPhaseBanner\(session, bossActor,/);
        assert.match(source, /className="spire-phase-banner tower-phase-banner"[\s\S]*?role="status"[\s\S]*?aria-live="polite"[\s\S]*?aria-atomic="true"/);
        assert.equal((source.match(/<PlainCombatBattleLog/g) ?? []).length, 2,
            "desktop and compact Tower layouts must share the structured battle log");
        assert.match(source, /ariaLive=\{isTeamPvp \? "off" : "polite"\}/);
        assert.match(source, /<CombatJutsuMeta[\s\S]*?sealedResourceCosts=\{\{ chakraCost: ck, staminaCost: st \}\}/,
            "Tower techniques must retain the PvP card metadata contract");
        assert.match(source, /className="jutsu-layout-card combat-jutsu-bar" role="region" aria-label="Jutsu, weapons, and items"/);
        assert.match(source, /className="combat-jutsu-help"[\s\S]*?aria-haspopup="dialog"[\s\S]*?<CombatDetailPortal/,
            "Tower techniques must retain the PvP/PvE details affordance and shared detail surface");
        assert.match(source, /const itemArt = \(it: ItemLike\)[\s\S]{0,220}\(typeof it\.image === "string" && it\.image\)[\s\S]{0,220}sharedImages\?\.\[`item:\$\{it\.id\}`\][\s\S]{0,220}starterItemArtworkFor\(it\.id \?\? ""\)/,
            "sealed Tower items must resolve direct art, then the shared cache, then canonical catalog art");
        assert.match(source, /combat-item-button rarity-\$\{wp\.rarity \?\? "common"\}/);
        assert.match(source, /combat-item-button rarity-\$\{cs\.rarity \?\? "common"\}/);
        assert.match(source, /className="tower-sr-only" role="status" aria-live="polite" aria-atomic="true"/);
        assert.match(tacticalCss, /\.tower-sr-only \{[\s\S]*?position: absolute;[\s\S]*?clip: rect\(0, 0, 0, 0\)/);
        assert.match(source, /className=\{`tower-fight-header tower-fight-statusbar\$\{canCancelAction \? " has-cancel" : ""\}`\}[\s\S]*?session\.status === "active"[\s\S]*?<button[\s\S]*?type="button"[\s\S]*?className="tower-fight-leave"[\s\S]*?Forfeit[\s\S]*?Leave view/);
        assert.ok(source.indexOf('className="tower-resource-rail tower-header-resource-rail"') < source.indexOf('className="tower-action-dock"'),
            "AP belongs in the header, above the command deck");
        assert.doesNotMatch(source, /className="tower-action-topline"/);
        assert.match(tacticalCss, /\.tower-fight-statusbar > button \{ min-height: 44px; \}/);
        assert.match(
            combatCoreCss,
            /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.spire-phase-banner \{ animation: none !important; opacity: 1; transform: none; \}/,
            "reduced motion must keep the mounted phase cue visible instead of fast-forwarding it to transparent",
        );
    });
});

it("reserves a full cancel target beside the compact phone header", () => {
    assert.match(tacticalCss, /grid-template-rows: 22px 22px 20px;/);
    assert.match(tacticalCss, /\.tower-fight-header > button \{ width: 44px; min-width: 44px; height: 44px; min-height: 44px;/);
    assert.match(tacticalCss, /\.tower-header-cancel \{ grid-column: 3; grid-row: 1 \/ 3;/);
});

it("keeps desktop cancellation in the existing header rows", () => {
    assert.match(tacticalCss, /grid-template-columns: minmax\(0, 1fr\) auto auto auto 32px auto;/);
    assert.match(tacticalCss, /grid-template-rows: 16px 16px;/);
    assert.doesNotMatch(tacticalCss, /\.tower-fight-statusbar \.tower-header-cancel \{[^}]*grid-row: [34];/);
});
