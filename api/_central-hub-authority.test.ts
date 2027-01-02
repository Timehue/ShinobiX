import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const app = readFileSync("shinobij.client/src/App.tsx", "utf8");
const hub = readFileSync("shinobij.client/src/screens/CentralHub.tsx", "utf8");
const namedReveal = readFileSync("shinobij.client/src/components/NamedForgeRevealModal.tsx", "utf8");
const forgeCss = readFileSync("shinobij.client/src/styles/central-hub-forge.css", "utf8");
const globalCss = readFileSync("shinobij.client/src/styles/index/22-pet-battle-sprites.css", "utf8");
const council = readFileSync("shinobij.client/src/screens/ShinobiCouncilHall.tsx", "utf8");
const capabilities = readFileSync("api/player/_public-capabilities.ts", "utf8");
const liveNotice = readFileSync("shinobij.client/src/lib/live-capabilities.ts", "utf8");
const endlessActions = readFileSync("shinobij.client/src/lib/use-endless-tower-actions.ts", "utf8");
const endlessFight = readFileSync("shinobij.client/src/screens/EndlessTowerFight.tsx", "utf8");

describe("Central Hub release authority", () => {
    it("settles Awakening and Bloodline Forge on the server", () => {
        assert.match(hub, /rollAwakeningServer\(character\.name,\s*kind,\s*target\)/);
        assert.match(hub, /purchaseBloodlineForge\(character\.name,\s*rank,\s*resumeOnly\)/);
        assert.doesNotMatch(hub, /rollNewAwakeningElement|rollAwakeningElements/);
    });

    it("keeps every Crafter roll and material debit on the server", () => {
        assert.match(hub, /rollNamedForgeServer/);
        assert.match(hub, /forgeServer/);
        assert.doesNotMatch(hub, /Math\.random|function\s+\w+Local\(/);
        assert.match(hub, /NAMED_FORGE_FATE_SHARD_COST/);
        assert.match(hub, /namedForgeFateShardTotal\(character\)/);
        assert.match(hub, /canPayNamedForge\(character\)/);
        assert.doesNotMatch(hub, /boneCharms:\s*\d|auraStones:\s*\d/);
        // A named roll is paid and KEPT in one server write (owner ruling
        // 2026-10-15): no second forge call, no discard.
        assert.doesNotMatch(hub, /commitNamedForgeServer|Discard roll/);
        assert.match(hub, /namedForgeIngredients\(kind\)/, "the roll price is read from the shared recipe");

        const start = hub.indexOf("function keepNamedRoll(");
        assert.ok(start > 0, "both rolls keep their item through keepNamedRoll");
        const block = hub.slice(start, hub.indexOf("return item;", start));
        assert.ok(block.indexOf("commitServerCharacter(result.character") < block.indexOf("setCreatorItems((current)"),
            "the authoritative account/version must be accepted before projecting its forged item");
    });

    it("keeps the named-forge reveal truthful, accessible, and off the startup stylesheet", () => {
        assert.match(hub, /<NamedForgeRevealModal/);
        assert.match(namedReveal, /aria-live="polite"/);
        assert.match(namedReveal, /disableEscapeClose=\{rolling\}/);
        assert.match(namedReveal, /returnFocusRef=\{returnFocusRef\}/);
        assert.match(hub, /namedArmorRoll\.slot === "hand" \? \[\] : \[/);
        assert.match(hub, /namedArmorRoll\.slot !== "hand" &&/);
        assert.match(hub, /namedArmorSlot === "hand" \?/);
        assert.match(hub, /import "\.\.\/styles\/central-hub-forge\.css"/);
        assert.match(forgeCss, /html\.lite-fx \.nf/);
        assert.match(forgeCss, /prefers-reduced-motion: reduce/);
        assert.doesNotMatch(globalCss, /\.named-forge-roll-cinematic|\.nf(?:[\s:{.-]|$)/);
    });

    it("settles keyed dungeons and every Endless Tower mutation on the server", () => {
        const actions = readFileSync("shinobij.client/src/lib/dungeon-actions.ts", "utf8");
        assert.match(app, /useDungeonActions\(\{/);
        assert.match(app, /onClaimReward=\{completeDungeon\}[\s\S]{0,140}onLeave=\{leaveDungeon\}/);
        // Both solo and invited runs submit the chosen door to the same keyed start.
        assert.match(actions, /mutateDungeonRunServer\(character\.name,\s*"start",\s*'',\s*ELEMENTAL_DUNGEONS\[element\]\.id,\s*relayCode\)/,
            "the relay must accompany the selected element without replacing the server start");
        const dungeonApi = readFileSync("shinobij.client/src/lib/dungeon-api.ts", "utf8");
        assert.match(dungeonApi, /fetch\('\/api\/dungeon\/run',\s*\{\s*method:\s*'POST'/);
        assert.match(dungeonApi, /JSON\.stringify\(\{\s*playerName,\s*action,\s*token,\s*relayCode,\s*\.\.\.\(action === 'start' && presentationEventId \? \{ presentationEventId \}/);
        assert.match(actions, /mutateDungeonRunServer\(character\.name,\s*"settle",\s*token\)/);
        // Manual exit is server-owned. A Warden defeat settles with its fight.
        assert.match(actions, /mutateDungeonRunServer\([^,]+,\s*"abandon",\s*\w+\)/);
        assert.doesNotMatch(app + actions, /activeDungeonRun[^\n]*=\s*null;?\s*\/\/\s*local/i,
            "a dungeon run must never be closed out purely client-side");
        for (const action of ["start", "settle", "cashout"]) {
            assert.match(endlessActions, new RegExp(`mutateEndlessRun\\([^\\n]+,\\s*"${action}"`));
        }
        assert.match(endlessActions, /startEndlessWave\(/);
        assert.match(endlessFight, /soloPveArenaTransport/);
        assert.match(endlessFight, /MissionArenaFight/);
        assert.doesNotMatch(`${app}\n${endlessActions}\n${endlessFight}`, /payEndlessEntry\(|applyTowerCashOut\(|prepareOpponent|endlessSettlementPending/);
        assert.doesNotMatch(endlessActions, /aiFightToken|\bhp\s*:|\bchakra\s*:|\bstamina\s*:/);
        assert.doesNotMatch(`${app}\n${endlessActions}\n${endlessFight}`, /onEndless|endlessBattleWave/);
    });

    it("uses current war receipts for Council contributors", () => {
        assert.match(council, /Object\.values\(war\.contributions \?\? \{\}\)/);
        const reader = readFileSync("shinobij.client/src/lib/clan-war-read-api.ts", "utf8");
        const list = readFileSync("shinobij.client/src/lib/clan-war-list.ts", "utf8");
        assert.match(council, /const wars = await cwPollWars\(\)/);
        assert.match(council, /setClanWars\(wars\.filter\(war => !war\.endedAt\)\)/);
        assert.match(reader, /list\.listClanWars\(viewer\)/);
        assert.match(list, /fetch\(['"]\/api\/clan\/war\/list['"],\s*\{signal:AbortSignal\.timeout\(/);
        assert.doesNotMatch(council, /totalVillageRaids|clanContribTotal/);
    });

    it("keeps the Weekly Boss live by default and emits no static release warning", () => {
        assert.match(capabilities, /weeklyBossGuardEnabled\(env\) \? available/);
        assert.match(liveNotice, /capability\.state === "available"/);
        assert.doesNotMatch(liveNotice, /soft-launch|desktop-first|staffed beta/i);
    });
});
