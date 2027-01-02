import { gunzipSync } from "node:zlib";
import { expect, type Page, type Route } from "@playwright/test";
import { LATEST_PATCH_NOTE } from "../../src/data/patch-notes";
import { PUBLIC_CAPABILITY_IDS } from "../../../shared/public-capabilities";
import { worldPositionModel } from "../../../shared/continuous-world-layout";
import { LEGACY_MIN_LEVEL } from "../../../shared/legacy-discovery";
import { RESOURCE_NODES, WORLD_BOSS_CRYSTAL_NODES } from "../../../shared/resource-nodes";
import { RESOURCE_NODE_ATTEMPTS } from "../../../shared/resource-gathering";
import { WORLD_RUN_MS, WORLD_RUN_REFILL_MS } from "../../../shared/world-run";
import { WORLD_WALK_MAX_CREDIT } from "../../../api/_realtime/world-movement";
import { COAST_CONTESTABLE_SECTORS, coastSectorName } from "../../../shared/coast-world";
import { COAST_LANDING, COAST_LANDING_MATERIALS, COAST_LANDING_TIERS } from "../../../api/coast/_landing-rules";

export type UiAuditSave = {
    character?: Record<string, unknown>;
    [key: string]: unknown;
};

type SaveCommit = {
    baseVersion: number;
    version: number;
    postedState: string;
};

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

// /api/img serves image bytes in production, so the stub must too. The JSON
// fallback below would fail to decode, the image guard would hide the <img>,
// and the artwork audit would then report broken art that is really this stub.
// No stubbed screen requested /api/img when this was added (2026-09-10).
const IMAGE_PLACEHOLDER = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");

export function uiAuditSave(): UiAuditSave {
    const stats = {
        strength: 80,
        speed: 76,
        intelligence: 92,
        willpower: 88,
        bukijutsuOffense: 70,
        bukijutsuDefense: 72,
        taijutsuOffense: 75,
        taijutsuDefense: 78,
        genjutsuOffense: 90,
        genjutsuDefense: 86,
        ninjutsuOffense: 94,
        ninjutsuDefense: 89,
    };

    return {
        character: {
            name: "AuditNinja",
            village: "Stormveil Village",
            storyVillage: "Stormveil Village",
            specialty: "Ninjutsu",
            bloodline: "Ashen Eyes",
            level: 85,
            rankTitle: "Special Jonin",
            ryo: 9_999_999,
            fateShards: 9_999,
            boneCharms: 9_999,
            auraStones: 9_999,
            mythicSeals: 9_999,
            unspentStats: 4,
            stats,
            hp: 9_000,
            maxHp: 9_000,
            chakra: 9_000,
            maxChakra: 9_000,
            stamina: 9_000,
            maxStamina: 9_000,
            onboardingStep: "done",
            academyChecklistClaimed: true,
            inventory: ["rustfang-kunai", "shinobi-vest", "dungeon-key"],
            itemStacks: [],
            equipment: {},
            pets: [],
            storyProgress: 9,
            storyTraits: [],
            examsPassed: ["genin", "chunin"],
            profession: "healer",
            professionRank: 5,
            equippedJutsuIds: ["strike"],
            jutsuMastery: [{ jutsuId: "strike", level: 10, xp: 0 }],
            pendingCombatMissionClaims: [],
            totalPvpKills: 25,
            totalStatsTrained: 600,
            totalMissionsCompleted: 80,
            totalAiKills: 80,
            totalTilesExplored: 120,
            messages: [],
        },
        currentBiome: "central",
        // Town UI fixtures must be in town; field tests set their own sector.
        currentSector: 0,
        activeTraining: null,
        activeJutsuTraining: null,
        acceptedMissionIds: [],
        missionProgress: {},
        triggeredEvents: [
            "builtin-awakening-lv2",
            "builtin-aura-sphere-lv9",
            "story-interlude-stormveil-village-20",
            "story-interlude-stormveil-village-30",
            "story-interlude-stormveil-village-42",
            "story-interlude-stormveil-village-58",
            "story-interlude-stormveil-village-70",
            "story-interlude-stormveil-village-80",
        ],
        pendingTravel: null,
        creatorJutsus: [],
        creatorItems: [],
        creatorCards: [],
        creatorMissions: [],
        creatorEvents: [],
        creatorRaids: [],
    };
}

export async function installUiAuditRuntime(page: Page, initialSave: UiAuditSave = uiAuditSave(), showBriefing = false,
    accountName = 'AuditNinja', guestSessions?: Record<string, string>, initialVillageView: 'menu' | 'walk' | null = 'menu') {
    // Production-image builds compile public, invalid service fixtures. Keep
    // local UI audits fully mocked even when checking that exact artifact.
    const fixtureHosts = new Set(['abcdefghijklmnopqrst.supabase.co', 'o123456.ingest.us.sentry.io', 'us.i.posthog.com']);
    await page.route(url => fixtureHosts.has(url.hostname), route => route.fulfill({ status: 204 }));
    await page.routeWebSocket(url => fixtureHosts.has(url.hostname), socket => socket.close());
    let save = structuredClone(initialSave);
    const worldModel = worldPositionModel();
    let worldCursor = worldModel.fallback(Number(save.currentSector ?? 0), Number(save.currentTile ?? 78)), worldSequence = 0;
    let saveVersion = 1;
    let acknowledgedVersion = 0;
    let saveConflictCount = 0;
    let lastCommit: SaveCommit | null = null;
    let runEndsAt = 0, runReadyAt = 0;

    await page.addInitScript(({ showBriefing, accountName, guestSessions, patch, initialVillageView }) => {
        // The established audit player uses the menu tiles. A fresh device
        // passes null. Keep any changes the player makes between visits.
        if (initialVillageView && localStorage.getItem('villageView.v1') === null) {
            localStorage.setItem('villageView.v1', initialVillageView);
        }
        if (guestSessions) {
            localStorage.setItem("shinobix:guestSessions", JSON.stringify(guestSessions));
        } else {
            localStorage.setItem("ninjav-admin-build-v1", JSON.stringify({ currentAccountName: accountName }));
            localStorage.setItem("ninjav-player-accounts-v1", JSON.stringify(Object.fromEntries([[accountName.toLowerCase(), { token: "ui-audit-token" }]])));
            localStorage.setItem("shinobix:activePlayerPersist", accountName);
            localStorage.setItem("shinobix:activeTokenPersist", "ui-audit-token");
        }
        localStorage.setItem("shinobix:storage-notice-ack", "1");
        localStorage.setItem("patchNotes.lastSeenVersion.v1", patch);
        if (showBriefing) localStorage.removeItem("dailyBriefing.seen.v1");
        else localStorage.setItem("dailyBriefing.seen.v1", new Date().toISOString().slice(0, 10));
    }, { showBriefing, accountName, guestSessions, patch: LATEST_PATCH_NOTE?.version ?? "", initialVillageView });

    await page.route("**/api/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        const normalizedPath = path.toLowerCase();

        if (path === "/api/perf-beacon") return route.fulfill({ status: 204 });
        if (path === "/api/img") return route.fulfill({ status: 200, contentType: "image/png", body: IMAGE_PLACEHOLDER });
        // Match the image endpoint's manifest contract. The generic fallback is
        // invalid here and makes the app retry background requests during reload.
        if (path === "/api/images") return json(route, url.searchParams.get("ids") === "1"
            ? (url.searchParams.get("ver") === "1" ? { version: "1", ids: [] } : [])
            : {});
        if (path === "/api/player-auth") return json(route, { ok: true, token: "ui-audit-token" });
        if (path === "/api/world/resource" && request.method() === "POST" && request.postDataJSON().action === "nodes") {
            // Each isolated UI audit starts in a fresh shared world. Gathering
            // mutations use their dedicated fixture or the live Express server.
            const sector = Number(save.currentSector ?? 0);
            return json(route, { ok: true, sector, nodes: Object.fromEntries(
                [...RESOURCE_NODES, ...WORLD_BOSS_CRYSTAL_NODES].filter(node => node.sector === sector)
                    .map(node => [node.id, { remaining: RESOURCE_NODE_ATTEMPTS, refillAt: 0 }]),
            ) });
        }
        // There is no pending Warfront in the menu fixture. An empty JSON
        // object would look like a malformed saved battle and trigger recovery.
        if (path === "/api/pet/warfront-start" && request.method() === "POST" && request.postDataJSON()?.resumeOnly === true) {
            return route.fulfill({ status: 204 });
        }
        if (path === "/api/missions/ai-fight-start" && request.method() === "POST") {
            const body = request.postDataJSON();
            // No saved fight is the server's empty 204 response. The generic
            // 200 fallback has no sealed session and triggers recovery retries
            // that can interrupt unrelated narrative fixtures every five seconds.
            if (body.resumeWorldFight || body.resumeAiFight) return route.fulfill({ status: 204 });
        }
        if (path === "/api/player/world-move") {
            const serverTime = Date.now();
            if (request.method() === 'POST') {
                const body = request.postDataJSON();
                if (body.action === 'start-run' || body.action === 'stop-run') {
                    const ok = body.action === 'start-run' ? serverTime >= runReadyAt : serverTime < runEndsAt;
                    if (ok) {
                        runEndsAt = serverTime + (body.action === 'start-run' ? WORLD_RUN_MS : 0);
                        runReadyAt = runEndsAt + WORLD_RUN_REFILL_MS;
                    }
                    return json(route, { ok, run: { serverTime, endsAt: runEndsAt, readyAt: runReadyAt } }, ok ? 200 : 409);
                }
                // The map's startup read: the server adopts its own cursor, which is not a move.
                if (body.action !== 'adopt') {
                    const cursor = worldModel.read(body.worldPosition);
                    if (!cursor || body.expectedSequence !== worldSequence) return json(route, { ok: false, reason: 'sequence', sequence: worldSequence, worldPosition: worldCursor,
                        sector: Number(save.currentSector), tile: Number(save.currentTile ?? 78) }, 409);
                    // An origin heartbeat can arrive after an atlas jump. The live movement
                    // gate rejects a cross-sector step beyond the maximum walking distance.
                    if (worldCursor && worldModel.location(cursor).sector !== worldModel.location(worldCursor).sector
                        && worldModel.distanceWithin(worldCursor, cursor, WORLD_WALK_MAX_CREDIT) === null) {
                        return json(route, { ok: false, reason: 'speed', sequence: worldSequence,
                            worldPosition: worldCursor, ...worldModel.location(worldCursor) }, 409);
                    }
                    worldCursor = cursor; worldSequence++;
                    const location = worldModel.location(cursor); save.currentSector = location.sector; save.currentTile = location.tile;
                }
            }
            if (!worldCursor || worldModel.location(worldCursor).sector !== Number(save.currentSector)) worldCursor = worldModel.fallback(Number(save.currentSector), Number(save.currentTile ?? 78));
            return json(route, { ok: true, adopted: true, sector: Number(save.currentSector), tile: Number(save.currentTile ?? 78), sequence: worldSequence,
                worldPosition: worldCursor, players: [], run: { serverTime, endsAt: runEndsAt, readyAt: runReadyAt } });
        }
        if (normalizedPath === `/api/save/${accountName.toLowerCase()}`) {
            if (request.method() === "GET") return json(route, { ...save, _saveVersion: saveVersion });

            // Large characters autosave as gzip. Match the server's inflated
            // body limit before applying the same version and movement checks.
            const incoming: UiAuditSave = request.headers()["content-encoding"] === "gzip"
                ? JSON.parse(gunzipSync(request.postDataBuffer()!, { maxOutputLength: 1024 * 1024 }).toString("utf8"))
                : request.postDataJSON();
            const baseVersion = Number(incoming._baseSaveVersion);
            if (!Number.isSafeInteger(baseVersion) || baseVersion !== saveVersion) {
                saveConflictCount += 1;
                return json(route, { error: "Save conflict", currentVersion: saveVersion }, 409);
            }

            const persisted = { ...incoming };
            // An autosave already in flight at departure may still carry the old sector.
            // Travel and walking own the position once the player has moved.
            if (worldSequence > 0 && worldCursor) {
                const location = worldModel.location(worldCursor);
                persisted.currentSector = location.sector;
                persisted.currentTile = location.tile;
            }
            delete persisted._baseSaveVersion;
            delete persisted._saveVersion;
            delete persisted._saveAt;
            const postedState = JSON.stringify(persisted);
            save = JSON.parse(postedState) as UiAuditSave;
            saveVersion += 1;
            lastCommit = { baseVersion, version: saveVersion, postedState };
            // Production acknowledges an explicit bloodline equip with what it
            // actually stored (api/save/[name].ts); the client refuses the swap
            // without it.
            const retained = Array.isArray(save.savedBloodlines) ? save.savedBloodlines as Array<{ id: string; rank: string }> : [];
            await json(route, { ok: true, _saveVersion: saveVersion,
                ...(request.headers()["x-bloodline-equip-intent"] ? {
                    savedBloodlineIds: retained.map((bloodline) => bloodline.id),
                    savedBloodlineRanks: Object.fromEntries(retained.map((bloodline) => [bloodline.id, bloodline.rank])),
                    equippedBloodlineId: save.character?.equippedBloodlineId ?? null,
                } : {}) });
            acknowledgedVersion = saveVersion;
            return;
        }

        if (path === "/api/battle-lock" || path === "/api/battle/lock") return json(route, { lock: null });
        if (path === "/api/pvp/session" && url.searchParams.get("pending") === "1") return route.fulfill({ status: 204 });
        if (path === "/api/player/capabilities") {
            return json(route, {
                ok: true,
                capabilities: Object.fromEntries(PUBLIC_CAPABILITY_IDS.map((id) => [
                    id,
                    { state: "available", reason: "available" },
                ])),
            });
        }
        if (path === "/api/player/blocks" && request.method() === "GET") return json(route, { blocked: [] });
        if (path === "/api/player/activity-spine") return json(route, { ok: true, spine: null });
        if (path === "/api/player/roster") {
            const rivalCharacter = {
                ...(save.character ?? {}),
                name: "RivalNinja",
                village: "Ashen Leaf Village",
                storyVillage: "Ashen Leaf Village",
                rankTitle: "Jonin",
                level: 72,
                customTitle: "Lantern Warden",
            };
            return json(route, {
                players: [{
                    name: "RivalNinja",
                    level: 72,
                    village: "Ashen Leaf Village",
                    specialty: "Genjutsu",
                    online: true,
                    lastSeenAt: Date.now(),
                    currentSector: 22,
                    character: rivalCharacter,
                    eligiblePets: [],
                }],
            });
        }
        if (path === "/api/player/daily-login") {
            return json(route, {
                ok: true,
                alreadyClaimed: true,
                granted: { ryo: 0, fateShards: 0 },
                balances: { ryo: 9_999_999, fateShards: 9_999 },
                streak: 4,
                daysUntilShardBonus: 3,
            });
        }
        if (path === "/api/player/travel") {
            const destinationSector = Number(request.postDataJSON().destinationSector);
            worldCursor = worldModel.fallback(destinationSector, 78); worldSequence++;
            save.currentSector = destinationSector; save.currentTile = worldCursor ? worldModel.location(worldCursor).tile : 78;
            return json(route, { ok: true, destinationSector, arrivalAt: Date.now(), travelMs: 0, arrivalTile: save.currentTile });
        }
        if (path === "/api/world-state") return json(route, { territories: [], wars: [], standings: [] });
        if (path === "/api/game-state") return json(route, { villageStates: {}, arenaActiveFights: [] });
        if (path === "/api/coast/land" && request.postDataJSON()?.action === "status") {
            return json(route, { ok: true, paused: false, sectors: COAST_CONTESTABLE_SECTORS.map(sector => ({
                sector, name: coastSectorName(sector), holder: null, contest: null,
            })) });
        }
        if (path === "/api/coast/landing" && request.postDataJSON()?.action === "status") {
            return json(route, { ok: true, clan: save.character?.clan ?? null, officer: false, canFound: false, inTown: false,
                holds: null, landing: null, fallen: null, rules: {
                    materials: COAST_LANDING_MATERIALS, tiers: COAST_LANDING_TIERS,
                    perContribution: COAST_LANDING.perContribution, memberWeeklyCap: COAST_LANDING.memberWeeklyCap,
                } });
        }
        // The village's members-only record (api/village/state.ts), as the server
        // answers for a village with nothing stored yet: every field null.
        if (path === "/api/village/state") return json(route, { ok: true, village: String(save.character?.village ?? ""), state: {
            treasury: null, upgrades: null, contributionPoints: null, notices: null, noticePosts: null, dailyAgenda: null,
        } });
        if (path === "/api/weekly-boss") return json(route, { boss: null, fightEnabled: true });
        if (path === "/api/ranked-season") return json(route, { current: null, lastSeason: null });
        if (path === "/api/towers/floors") return json(route, { floors: [] });
        if (path === "/api/pvp/combat-history") return json(route, { entries: [] });
        if (path === "/api/pvp/pet-ranked-queue" && request.method() === "POST" && request.postDataJSON()?.action === "poll") {
            return json(route, { state: "idle" });
        }
        if (path === "/api/pet-ladder") {
            return json(route, {
                mode: url.searchParams.get("mode") === "tactical" ? "tactical" : "coliseum",
                total: 0,
                ladder: [],
                you: {
                    rank: null,
                    hasDefense: false,
                    defense: null,
                    challengesLeft: 10,
                    band: 0,
                },
                notifications: [],
            });
        }
        if (path === "/api/legacy/stats") {
            const level = Number(save.character?.level ?? 1);
            return json(route, {
                level,
                minLevelReached: level >= LEGACY_MIN_LEVEL,
                legacy: null,
                trial: null,
                offer: null,
                strongest: [],
                eligibleCount: 0,
            });
        }
        if (path === "/api/legacy/definitions") return json(route, { minLevel: LEGACY_MIN_LEVEL, legacies: [] });
        if (path === "/api/legacy/sage") return json(route, { spawn: false, reason: "not-due" });
        if (path.startsWith("/api/legacy/")) return json(route, { ok: true });
        // The coast reads (screens/world-map/coast-service.ts) take any `ok: true`
        // reply as their record, and the fallback below has no `rules`, which the
        // server's status always sends (api/coast/landing.ts). The clan Territory
        // tab then crashed reading `rules.materials` whenever that reply landed
        // before the next tab was clicked, as it did on a slow CI runner.
        if (path === "/api/coast/landing") return json(route, {
            ok: true,
            rules: { tiers: [], materials: [], materialNames: {}, memberWeeklyCap: 40, perContribution: 20 },
            clan: save.character?.clan || null, officer: false, canFound: false, holds: null, fallen: null, landing: null, inTown: false,
        });
        if (path === "/api/coast/land") return json(route, { ok: true, sectors: [], paused: false, rules: {} });

        return json(route, {
            ok: true,
            players: [],
            images: {},
            categories: {},
            ladder: [],
            leaderboard: [],
            announcements: [],
            eras: [],
            entries: [],
            wars: [],
            territories: [],
            standings: [],
            villageStates: {},
            arenaActiveFights: [],
        });
    });

    return {
        placeOnWorldTile: (sector: number, tile: number) => {
            const position = worldModel.fallback(sector, tile);
            if (!position || position.from !== sector+":"+tile) throw Error("Unwalkable review tile");
            worldCursor = position;
            worldSequence++;
            save = { ...save, currentSector: sector, currentTile: tile };
        },
        serverSave: () => structuredClone(save),
        currentVersion: () => saveVersion,
        acknowledgedVersion: () => acknowledgedVersion,
        saveConflictCount: () => saveConflictCount,
        lastCommit: () => lastCommit,
        persistedStateMatchesLastPost: () => Boolean(lastCommit && JSON.stringify(save) === lastCommit.postedState),
        /** Mirror a successful server-owned character mutation into the fake
         * persistence authority. Without this, a later autosave correctly uses
         * the returned version while the stub still expects the old version,
         * manufacturing a 409 that production would never return. */
        commitServerCharacter: (character: Record<string, unknown>, version: number) => {
            save = { ...save, character: structuredClone(character) };
            saveVersion = version;
            acknowledgedVersion = version;
        },
        /** Like commitServerCharacter, for a server mutation that also settles
         * save fields beside the character (an active training session, say). */
        commitServerSave: (fields: Partial<UiAuditSave>, version: number) => {
            save = { ...save, ...structuredClone(fields) };
            saveVersion = version;
            acknowledgedVersion = version;
        },
    };
}

export type UiAuditRuntime = Awaited<ReturnType<typeof installUiAuditRuntime>>;

export async function expectUiAuditBoot(page: Page, runtime: UiAuditRuntime, screen: string) {
    // The game deliberately keeps background polls alive. Network idleness is
    // therefore incidental browser timing, not proof that the requested screen
    // is usable. Wait for the production shell and its lazy screen to finish;
    // locator.waitFor uses the existing test budget without inflating timeouts.
    await page.goto(`/#/${screen}`, { waitUntil: "domcontentloaded" });
    // Keep the active test page foregrounded so WebKit can deliver the frames
    // its input-stability checks and the game camera need.
    await page.bringToFront();
    const shell = page.locator(`.app-shell[data-screen="${screen}"]`);
    await shell.waitFor({ state: "visible" });
    await shell.locator('.lazy-screen-fallback').waitFor({ state: 'hidden' });
    const commit = runtime.lastCommit();
    if (commit) {
        expect(runtime.persistedStateMatchesLastPost()).toBe(true);
        expect(commit.baseVersion).toBe(commit.version - 1);
        expect(runtime.currentVersion()).toBe(commit.version);
        // The route fulfills the response before its async callback records the
        // acknowledgement. Under a busy suite, networkidle can win that race.
        await expect.poll(runtime.acknowledgedVersion, { timeout: 5_000 }).toBe(commit.version);
    }
    await expect(page.getByRole("complementary", { name: "Device and server saves diverged" })).toHaveCount(0);
}
