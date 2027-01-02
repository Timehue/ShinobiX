import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const hint = readFileSync(new URL("./ScreenHint.tsx", import.meta.url), "utf8");
const combatCss = readFileSync(new URL("../styles/battle-skin.css", import.meta.url), "utf8");

test("ambient screen hints collapse to an operable combat-safe help control", () => {
    assert.match(hint, /onboarding-coach-banner screen-hint-banner screen-hint-collapsed screen-hint-\$\{screen\}/);
    assert.match(hint, /className="screen-hint-battle-trigger"[\s\S]*?aria-label=\{`Review \$\{subject\} tip`\}[\s\S]*?aria-haspopup="dialog"[\s\S]*?aria-expanded=\{detailsOpen\}/);
    assert.match(hint, /<Modal[\s\S]*?backdropClassName="screen-hint-modal-backdrop"[\s\S]*?<p className="screen-hint-dialog-copy">\{text\}<\/p>/);
    assert.match(hint, /className="start-primary-btn" onClick=\{dismiss\}>Got it<\/button>/);

    assert.match(combatCss, /body:has\(> \.combat-instance\) > \.screen-hint-banner\s*\{[\s\S]*?top:[^;]+!important;[\s\S]*?right:[^;]+!important;[\s\S]*?bottom:\s*auto\s*!important;/);
    assert.match(combatCss, /body:has\(> \.combat-instance\) > \.screen-hint-banner > \.screen-hint-inline\s*\{[\s\S]*?display:\s*none\s*!important;/);
    const triggerRule = combatCss.match(/body:has\(> \.combat-instance\) > \.screen-hint-banner > \.screen-hint-battle-trigger\s*\{([\s\S]*?)\}/);
    assert.ok(triggerRule, "combat hint trigger needs a dedicated responsive rule");
    assert.match(triggerRule[1], /display:\s*inline-flex\s*!important/);
    assert.match(triggerRule[1], /min-width:\s*44px/);
    assert.match(triggerRule[1], /min-height:\s*44px/);
    assert.match(triggerRule[1], /pointer-events:\s*auto/);
});

test("ambient screen hints stand down for the tactical board, whose exit owns that corner", () => {
    const shell = readFileSync(new URL("./ShinobiCombatShell.tsx", import.meta.url), "utf8");
    const tower = readFileSync(new URL("../screens/BattleTowerFight.tsx", import.meta.url), "utf8");
    assert.match(shell, /shinobi-combat-shell--\$\{mode\}/);
    assert.match(tower, /<ShinobiCombatShell\s+mode="tactical"/);
    assert.match(combatCss, /body:has\(> \.combat-instance\.shinobi-combat-shell--tactical\) > \.screen-hint-banner\s*\{\s*display:\s*none\s*!important;\s*\}/);
});

test("expanded combat help uses the canonical trapped modal above the combat HUD", () => {
    assert.match(hint, /import \{ Modal \} from "\.\/ui\/Modal"/);
    assert.match(combatCss, /\.screen-hint-modal-backdrop\s*\{[\s\S]*?z-index:\s*9100\s*!important;/);
});

test("Mission and Jutsu Hall help occupy header space away from actions and filters", () => {
    const missions = readFileSync(new URL("../screens/Missions.tsx", import.meta.url), "utf8");
    const training = readFileSync(new URL("../screens/Training.tsx", import.meta.url), "utf8");
    assert.match(hint, /\(screen === "missions" \|\| screen === "jutsuTraining"\) && placement === "floating"\) return null/);
    assert.match(hint, /placement === "inline" \? content : createPortal\(content, document.body\)/);
    assert.match(missions, /className="mh-header-copy"[\s\S]*?<ScreenHint screen="missions"[^>]*placement="inline"/);
    assert.match(training, /className="jutsu-hall-actions"[\s\S]*?<ScreenHint screen="jutsuTraining"[^>]*placement="inline"/);
});

test("ambient screen hints cannot block gameplay controls beneath the notice", () => {
    assert.match(hint, /const bannerStyle:[\s\S]*?pointerEvents:\s*"none"/);
    assert.match(hint, /className="screen-hint-inline" style=\{\{ display:\s*"none" \}\}/);
    assert.match(hint, /const triggerStyle:[\s\S]*?minWidth:\s*44[\s\S]*?minHeight:\s*44[\s\S]*?pointerEvents:\s*"auto"/);
    assert.match(hint, /className="screen-hint-battle-trigger"[\s\S]*?style=\{triggerStyle\}/);
});
