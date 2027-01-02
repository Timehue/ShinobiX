import { strict as assert } from "node:assert";
import test from "node:test";
import { readFileSync } from "node:fs";
import { huntTrailSector } from "./hunt-trail";
import { huntSignFor } from "./hunt-encounter";
import { playerSlug } from "./utils";
import {
    WANDERER_PENDING_KEY,
    clearWandererFightPending,
    stampWandererFightSettlement,
    readPendingWorldFight,
    settledWandererPresentation,
    ensureWandererFightPending,
    recoverWandererFightAvatar,
    wandererFightPresentationFromContext,
    worldFightNeedsDurableFollowUp,
} from "./wanderer-fight";
import { serverHuntSign, serverHuntTrailSector } from "../../../api/missions/_hunt-trail";

const mission = {
    id: "hunt-punctuated-name",
    targetSector: 41,
    exploreCount: 4,
};

test("punctuated display names hash to the same hunt trail and sign as safeName", () => {
    const displayName = "Rill O'Neil!";
    const safe = playerSlug(displayName);
    assert.equal(safe, "rilloneil");
    for (let progress = 0; progress < 64; progress += 1) {
        assert.equal(
            huntTrailSector(mission as never, progress, safe),
            serverHuntTrailSector(mission as never, progress, safe),
        );
        const clientSign = huntSignFor(mission as never, progress, safe);
        const serverSign = serverHuntSign(mission.id, progress, safe);
        assert.equal(clientSign.id, serverSign.id);
        assert.equal(clientSign.kicker, serverSign.kicker);
        assert.equal(clientSign.prose, serverSign.prose);
        assert.deepEqual(
            clientSign.choices,
            serverSign.choices,
            `choice copy/outcomes drifted for ${clientSign.id}`,
        );
    }
});

test("hunt leads stay on authored contract ground while general World encounters retain sectors 61-66", () => {
    const candidates = Array.from({ length: 20 }, (_, progress) => huntTrailSector(
        { ...mission, exploreCount: 21 } as never,
        progress,
        "rill",
    ));
    assert.ok(candidates.every((sector) => sector >= 1 && sector <= 60));
    const serverWorld = readFileSync(new URL("../../../api/missions/_world-ai-fight.ts", import.meta.url), "utf8");
    assert.match(serverWorld, /const MAX_WORLD_SECTOR = MAX_WILD_SECTOR/,
        "general World encounter validation must retain the full shared 1..66 range");
    assert.match(serverWorld, /finiteInt\(value\.sector, 1, MAX_WORLD_SECTOR\)/);
});

test("server-sealed context reconstructs private-mode callback presentation", () => {
    const presentation = wandererFightPresentationFromContext("Rill", {
        kind: "hunt-pack",
        sourceId: "hunt-wolf",
        missionId: "hunt-wolf",
        sector: 17,
        stage: 2,
        chainId: "chain_12345678",
        decisionId: "hunt_decision",
        displayName: "Wolf Packmate",
        finalStage: true,
    });
    assert.deepEqual(
        {
            playerName: presentation.playerName,
            mode: presentation.mode,
            sourceId: presentation.sourceId,
            missionId: presentation.missionId,
            sector: presentation.sector,
            stage: presentation.stage,
        },
        {
            playerName: "Rill",
            mode: "huntPack",
            sourceId: "hunt-wolf",
            missionId: "hunt-wolf",
            sector: 17,
            stage: 2,
        },
    );
});

function withWorldMarker(run: () => void) {
    const values = new Map<string, string>();
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
            get length() { return values.size; },
            clear: () => values.clear(),
            getItem: (key: string) => values.get(key) ?? null,
            key: (index: number) => [...values.keys()][index] ?? null,
            removeItem: (key: string) => values.delete(key),
            setItem: (key: string, value: string) => values.set(key, value),
        } satisfies Storage,
    });
    try {
        run();
    } finally {
        if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
        else Reflect.deleteProperty(globalThis, "localStorage");
    }
}

test("a sealed wandering encounter keeps its painted portrait across combat refresh", () => {
    withWorldMarker(() => {
        const context = {
            kind: "questbook-boss" as const,
            sourceId: "bandit-captain-goro",
            sector: 31,
            stage: 1,
            displayName: "Goro Two-Blades",
            finalStage: true,
        };
        ensureWandererFightPending("Rill", context, "/assets/bandit-captain-goro.webp");
        assert.equal(recoverWandererFightAvatar("Rill", context), "/assets/bandit-captain-goro.webp");
        assert.equal(recoverWandererFightAvatar("Another Player", context), undefined);
        assert.equal(recoverWandererFightAvatar("Rill", { ...context, sector: 32 }), undefined);
        ensureWandererFightPending("Rill", context);
        assert.equal(recoverWandererFightAvatar("Rill", context), "/assets/bandit-captain-goro.webp",
            "refresh repair must not replace an existing portrait with initials");
    });
});

test("a late result or quest callback cannot stamp or clear another tab's encounter", () => {
    withWorldMarker(() => {
        const context = {
            kind: "questbook-boss" as const, sourceId: "caravan", sector: 31, stage: 1,
            displayName: "Caravan guard", finalStage: true,
        };
        ensureWandererFightPending("Rill", context, "/assets/guard.webp");
        const fresh = localStorage.getItem(WANDERER_PENDING_KEY);
        assert.ok(fresh);
        const win = { outcome: "win" as const, playerName: "Rill", worldContext: context, _saveVersion: 42 };
        for (const stale of [
            { ...win, playerName: "Brook" },
            { ...win, worldContext: { ...context, kind: "story-reckoning" as const } },
            { ...win, worldContext: { ...context, stage: 0 } },
            { ...win, worldContext: { ...context, sourceId: "refuge" } },
            { ...win, worldContext: { ...context, sector: 29 } },
        ]) {
            stampWandererFightSettlement(stale);
            assert.equal(localStorage.getItem(WANDERER_PENDING_KEY), fresh);
            clearWandererFightPending(stale.playerName, stale.worldContext);
            assert.equal(localStorage.getItem(WANDERER_PENDING_KEY), fresh);
        }
        stampWandererFightSettlement({ ...win, playerName: " rILL " });
        const saved = localStorage.getItem(WANDERER_PENDING_KEY)!;
        assert.equal(JSON.parse(saved).settlement._saveVersion, 42);
        assert.equal(JSON.parse(saved).result, "win");
        stampWandererFightSettlement({ ...win, outcome: "loss", _saveVersion: 41 });
        assert.equal(localStorage.getItem(WANDERER_PENDING_KEY), saved);
        clearWandererFightPending(" rill ", context);
        assert.equal(localStorage.getItem(WANDERER_PENDING_KEY), null);
    });
});

test("world portraits do not cross a change of hunt, encounter mode or invalid timestamp", () => {
    withWorldMarker(() => {
        const pack = {
            kind: "hunt-pack" as const, sourceId: "wolf", sector: 21, stage: 1,
            missionId: "wolves", displayName: "Pack leader",
        };
        ensureWandererFightPending("Rill", pack, "/wolf.webp");
        assert.equal(recoverWandererFightAvatar("Rill", { ...pack, kind: "hunt-target" }), undefined);
        assert.equal(recoverWandererFightAvatar("Rill", { ...pack, missionId: "other-trail" }), undefined);
        const record = JSON.parse(localStorage.getItem(WANDERER_PENDING_KEY)!);
        for (const at of ["?", null, Date.now() - 31 * 60_000, Date.now() + 60 * 60_000]) {
            localStorage.setItem(WANDERER_PENDING_KEY, JSON.stringify({ ...record, at }));
            assert.equal(recoverWandererFightAvatar("Rill", pack), undefined);
        }
    });
});

test("the same quest on a new attempt survives a late settlement or cleanup", () => {
    withWorldMarker(() => {
        const context = {
            kind: "story-reckoning" as const, sourceId: "courier", sector: 9, stage: 0, displayName: "Courier",
        };
        const at = ensureWandererFightPending("Rill", context);
        assert.ok(at);
        const pending = readPendingWorldFight()!;
        const old = { outcome: "win" as const, playerName: "Rill", worldContext: context, presentationAt: at - 1000 };
        stampWandererFightSettlement(old);
        clearWandererFightPending("Rill", context, old.presentationAt);
        assert.deepEqual(readPendingWorldFight(), pending);
        assert.equal(settledWandererPresentation("Rill", old, pending), null);
        const result = { ...old, presentationAt: at };
        stampWandererFightSettlement(result);
        const saved = readPendingWorldFight()!;
        const reload = saved.settlement!;
        assert.deepEqual(reload, { outcome: "win", worldContext: context });
        assert.equal(settledWandererPresentation("Rill", reload, saved), saved);
        assert.equal(settledWandererPresentation("Brook", reload, saved), null);
        assert.equal(settledWandererPresentation("Rill", reload, { ...saved, at: at - 31 * 60_000 }), null);
        assert.equal(settledWandererPresentation("Rill", reload, { ...saved, mode: "questboss" }), null);
        assert.equal(settledWandererPresentation("Rill", result, saved), saved);
        clearWandererFightPending("Rill", context, at);
        assert.equal(readPendingWorldFight(), null);
    });
});

test("a live result can finish without storage or a character snapshot and never borrows a different player's details", () => {
    const context = {
        kind: "wanderer" as const, sourceId: "scout", sector: 7, stage: 0, displayName: "Scout",
    };
    const live = { outcome: "forfeit" as const, playerName: "Rill", worldContext: context };
    assert.equal(settledWandererPresentation("Rill", live, null)?.name, "Scout");
    assert.equal(settledWandererPresentation("Brook", live, null), null);
    assert.equal(settledWandererPresentation("Rill", { ...live, playerName: undefined }, null), null);
    const other = { ...wandererFightPresentationFromContext("Brook", context), name: "Other scout", enemyAvatar: "other.webp" };
    const resolved = settledWandererPresentation("Rill", live, other);
    assert.equal(resolved?.name, "Scout");
    assert.equal(resolved?.enemyAvatar, undefined);
    const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    try {
        Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("Storage blocked"); } });
        assert.equal(readPendingWorldFight(), null);
        assert.equal(ensureWandererFightPending("Rill", context), undefined);
        assert.doesNotThrow(() => stampWandererFightSettlement(live));
    } finally {
        if (storage) Object.defineProperty(globalThis, "localStorage", storage);
        else Reflect.deleteProperty(globalThis, "localStorage");
    }
});

test("server-proved progression callbacks retain a post-report recovery marker", () => {
    const base = { outcome: "win" as const, character: null };
    assert.equal(worldFightNeedsDurableFollowUp({ ...base, worldContext: {
        kind: "questbook-boss", sourceId: "qb-caravan", sector: 20, stage: 1,
        displayName: "Captain Goro — Wave 1", finalStage: true,
    } }), true);
    assert.equal(worldFightNeedsDurableFollowUp({ ...base, worldContext: {
        kind: "story-reckoning", sourceId: "reckoning-rill", sector: 20, stage: 0,
        displayName: "Rill's Reckoning", finalStage: true,
    } }), true);
    assert.equal(worldFightNeedsDurableFollowUp({ ...base, worldContext: {
        kind: "wanderer-ambush", sourceId: "wanderer-ambush", sector: 20, stage: 3,
        displayName: "Bandit Warlord", finalStage: true, chainId: "chain_12345678",
    } }), true);
    assert.equal(worldFightNeedsDurableFollowUp({ outcome: "loss", character: null, worldContext: {
        kind: "questbook-boss", sourceId: "qb-caravan", sector: 20, stage: 1,
        displayName: "Captain Goro — Wave 1", finalStage: true,
    } }), false);
});

test("hunt calls always slug deterministic display-name hashes and honor authoritative sectors", () => {
    const worldMap = readFileSync(new URL("../screens/WorldMap.tsx", import.meta.url), "utf8");
    const board = readFileSync(new URL("../screens/HunterBoard.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(worldMap, /hunt(?:TrailSector|SignFor)\([^\n]*,\s*character\.name\s*\)/);
    assert.doesNotMatch(board, /huntTrailSector\([^\n]*,\s*character\.name\s*\)/);
    assert.match(worldMap, /huntTrailSector\([^\n]*playerSlug\(character\.name\)\)/);
    assert.match(board, /result\.state\?\.sector \?\? result\.nextSector/);
});

test("accepted legacy hunts reconcile through authoritative state before any sign or fight", () => {
    const worldMap = readFileSync(new URL("../screens/WorldMap.tsx", import.meta.url), "utf8");
    const hunt = worldMap.slice(worldMap.indexOf("async function huntSector"), worldMap.indexOf("async function resolveHuntChoice"));
    assert.match(hunt, /action: "state"/);
    const sync = readFileSync(new URL("./use-hunt-trails.ts", import.meta.url), "utf8");
    assert.match(hunt, /authoritative\.ok && !adoptHuntTrail\(activeHuntMission\.id, authoritative\)/);
    assert.match(sync, /owner\.setAcceptedMissionIds\(ids\)/);
    assert.match(sync, /owner\.setMissionProgress\(state\?\.claimable/);
    assert.match(hunt, /authoritative\.migrated/);
    assert.match(hunt, /Trail recalibrated/);
});

test("WorldMap markers adopt the authoritative pending-pack decision sector across refresh", () => {
    const worldMap = readFileSync(new URL("../screens/WorldMap.tsx", import.meta.url), "utf8");
    const sync = readFileSync(new URL("./use-hunt-trails.ts", import.meta.url), "utf8");
    assert.match(worldMap, /const \{ authoritativeHuntStates, adoptHuntTrail, clearHuntTrail \} = useHuntTrails/);
    assert.match(worldMap, /sector: authoritative\?\.sector \?\? huntTrailSector/);
    assert.match(worldMap, /action: "state"/);
    assert.match(sync, /adoptHuntTrail\(missionId, result\)/);
    assert.match(sync, /return \{ \.\.\.current, \[missionId\]: trail \}/);
    assert.match(sync, /revision !== revisions\.current\.get\(missionId\)/);
    assert.match(worldMap, /trailState\.packPending && !trailState\.packSettled/);
    assert.match(worldMap, /launchHuntPackStage\(activeHuntMission, huntAi, 0, sector/);
});

test("sealed hunt target win unlocks explicit Guild turn-in while loss remains rematchable", () => {
    const worldMap = readFileSync(new URL("../screens/WorldMap.tsx", import.meta.url), "utf8");
    const target = worldMap.slice(worldMap.indexOf('if (p.mode === "huntTarget")'), worldMap.indexOf('if (p.mode === "questboss")'));
    assert.match(target, /if \(won && mission\)/);
    assert.match(target, /\[mission\.id\]: mission\.exploreCount/);
    assert.match(target, /Return to the Shinobi Outpost and turn in the contract/);
    assert.match(target, /else if \(!won\)/);
    assert.match(target, /final trail stays hot for a rematch/);
    const board = readFileSync(new URL("../screens/HunterBoard.tsx", import.meta.url), "utf8");
    assert.match(board, /progress < mission\.exploreCount/);
    assert.match(board, /postClaimMission\(character\.name, "hunt", mission\.id\)/);
});

test("pack settlement syncs the next authoritative lead and cannot replay a settled decision", () => {
    const worldMap = readFileSync(new URL("../screens/WorldMap.tsx", import.meta.url), "utf8");
    const pack = worldMap.slice(worldMap.indexOf('if (p.mode === "huntPack")'), worldMap.indexOf('if (p.mode === "huntTarget")'));
    assert.match(pack, /!won[\s\S]{0,180}syncHuntTrailAfterPack\(missionId\)/);
    assert.match(pack, /Guild still has the trail/);
    assert.match(pack, /last of the pack[\s\S]{0,280}trail reopens/);
    const choice = worldMap.slice(worldMap.indexOf("async function resolveHuntChoice"), worldMap.indexOf("function advanceHuntTrail"));
    assert.match(choice, /decision\.state\?\.packPending && !decision\.state\.packSettled/);
});

test("three-win quest boss stages expose each server-proved next wave", () => {
    const worldMap = readFileSync(new URL("../screens/WorldMap.tsx", import.meta.url), "utf8");
    const quest = worldMap.slice(worldMap.indexOf('if (p.mode === "questboss")'), worldMap.indexOf('if (p.mode === "storyReckoning")'));
    assert.match(quest, /worldContextWinProofCount\(settlement\.character \?\? character/);
    assert.match(quest, /sealVersion: context\.sealVersion/);
    assert.match(quest, /current\.id !== context\.sourceId \|\| current\.stage !== context\.stage/);
    assert.match(worldMap, /questbookBossWins\(character, epic, pending\.at\)/);
    assert.match(quest, /waveWins < Math\.max\(1, stage\.count\)/);
    assert.match(quest, /Boss wave recorded:/);
    assert.match(quest, /clearPendingWorldFollowUp\(context, p\)/);
    assert.match(worldMap, /clearWandererFightPending\(character.name, context, pending.at\)/);
});

test("creator-event VN combat uses canonical practice without a second generic payout", () => {
    const worldMap = readFileSync(new URL("../screens/WorldMap.tsx", import.meta.url), "utf8");
    const start = worldMap.indexOf("function launchCreatorEventFight");
    const launch = worldMap.slice(start, worldMap.indexOf("if (activePetEncounter", start));
    assert.match(launch, /requestAiFight\(/);
    assert.match(launch, /battleKind: "practice"/);
    assert.doesNotMatch(launch, /battleKind: "world"|setScreen\(["']arena["']\)/);
});

test("two chains in the same sector do not share a portrait, stamp or cleanup", () => {
    withWorldMarker(() => {
        const context = {
            kind: "wanderer-ambush" as const, sourceId: "wanderer-ambush", sector: 60, stage: 3,
            displayName: "Warlord", finalStage: true, chainId: "wave_new_010",
        };
        const old = { ...context, chainId: "wave_old_012" };
        const at = ensureWandererFightPending("Rill", context, "/warlord.webp");
        const fresh = localStorage.getItem(WANDERER_PENDING_KEY);
        assert.equal(readPendingWorldFight()?.chainId, context.chainId);
        assert.equal(recoverWandererFightAvatar("Rill", old), undefined);
        stampWandererFightSettlement({ playerName: "Rill", worldContext: old, presentationAt: at, outcome: "win" });
        assert.equal(localStorage.getItem(WANDERER_PENDING_KEY), fresh);
        clearWandererFightPending("Rill", old, at);
        assert.equal(localStorage.getItem(WANDERER_PENDING_KEY), fresh);
        clearWandererFightPending("Rill", context, at);
        assert.equal(readPendingWorldFight(), null);
    });
});
