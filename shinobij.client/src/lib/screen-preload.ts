/*
 * Intent-based screen prefetch.
 *
 * Every game screen is a lazyWithRetry() dynamic import (see App.tsx), so the
 * FIRST time a screen is opened the browser must download + parse its chunk
 * (100–400 KB for the heavy ones) before it can paint. The nav menus
 * (RightMenu / MobileNav) warm that chunk on pointer-DOWN — the press,
 * ~100–300 ms before the click's navigate() fires — so by the time the screen
 * mounts there is usually nothing left to fetch. App's navigate() calls this
 * too, on every screen switch.
 *
 * The Village map's facility tiles (screens/Village) go further: they warm on
 * pointer-enter and focus as well as the press (added 2026-07-10 for load
 * time). That part IS speculative. Sweeping a mouse across the map, or tabbing
 * through it, downloads the chunk of every facility it passes, opened or not.
 *
 * Why the menus' press-time warming is (nearly) zero-downside:
 *  - Press, not hover: a menu only warms the button actually being activated,
 *    so a mouse sweeping the menu downloads nothing.
 *  - Same chunk, not a duplicate: each specifier below resolves to the exact same
 *    file App.tsx lazy-imports, so Vite/Rollup dedupe them into one chunk — the
 *    warm-up is a cache hit for the real <Suspense> render, never a second fetch.
 *  - Pure module warming: importing a screen module just defines its component
 *    (no network writes, no side effects) — identical to what the click does a
 *    moment later. Best-effort: a failure is swallowed here, but it is not
 *    private to the warm-up. The browser caches a failed chunk fetch for the
 *    page, so the click's lazyWithRetry load then rejects from that same
 *    failure without a new request, and nothing short of a page reload can
 *    fetch it again (see lib/lazyWithRetry). The one cost is timing: the
 *    fetch starts ~100–300 ms earlier, so a blip that brief can fail a load the
 *    click alone might have survived.
 *
 * The literal import() strings must stay in sync with App.tsx's lazy declarations
 * so both sides resolve to the same module. A stale entry can't break navigation
 * — it just silently stops helping for that screen (the real lazy import still
 * runs on click).
 */
import type { Screen } from "../types/core";
import { isStoryContentVillage } from "./story-content-contract";
import { warmLazyComponent } from "./lazyWithRetry";

// nav Screen name → the module App.tsx lazy-loads that screen from. Only the
// screens reachable from the nav menus are listed; anything else is a no-op.
const SCREEN_PRELOADERS: Partial<Record<Screen, () => Promise<unknown>>> = {
    village: () => import("../screens/Village"),
    battleArena: () => import("../screens/Arena"),
    arena: () => import("../screens/Arena"),
    arenaDistrict: () => import("../screens/Arena"),
    dojoCircuit: () => import("../screens/DojoCircuit"),
    storyHall: () => import("../screens/StoryBoss"),
    townHall: () => import("../screens/TownHall"),
    bank: () => import("../screens/Bank"),
    shop: () => import("../components/Shop"),
    premiumShop: () => import("../screens/PremiumShop"),
    clan: () => import("../screens/ClanHall"),
    hospital: () => import("../screens/Hospital"),
    cafeteria: () => import("../screens/Cafeteria"),
    shinobiTiles: () => import("../screens/CardHall"),
    centralHub: () => import("../screens/CentralHub"),
    petArena: () => import("../screens/PetArena"),
    petShowdown: () => import("../screens/PetShowdown"),
    firstPact: () => import("../screens/FirstPactJourney"),
    hallOfLegends: () => import("../screens/HallOfLegends"),
    worldMap: () => import("../screens/WorldMap"),
    pvpBattle: () => import("../screens/PvpBattleScreen"),
    worldCrisis: () => import("../screens/WorldCrisis"),
    tavern: () => import("../screens/VillageTavern"),
    userHub: () => import("../screens/UserHub"),
    messages: () => import("../screens/Messages"),
    missions: () => import("../screens/Missions"),
    training: () => import("../screens/Training"),
    jutsuTraining: () => import("../screens/Training"), // shares Training.tsx
    profile: () => import("../screens/Profile"),
    settings: () => import("../screens/Settings"),
    inventory: () => import("../screens/Inventory"),
    pets: () => import("../screens/PetYard"),
    villageHome: () => import("../screens/VillageHome"),
    home: () => import("../screens/Home"),
    bloodlineMaker: () => import("../screens/BloodlineMaker"),
    professions: () => import("../screens/Professions"),
    logbook: () => import("../screens/Logbook"),
    guides: () => import("../components/GuidesLibrary"),
    adminPanel: () => import("../screens/AdminPanel"),
    adminLogin: () => import("../screens/AdminLogin"),
};

const preloadPromises = new Map<Screen, Promise<unknown>>();

export function canPreloadScreen(screen: Screen): boolean {
    return Boolean(SCREEN_PRELOADERS[screen]);
}

/**
 * Best-effort warm of a screen's lazy chunk. Safe to call on every pointer-down;
 * a repeat call after the chunk is cached is a cheap no-op. Never throws.
 */
export function preloadScreen(screen: Screen, storyVillage?: string): void {
    if (screen === "storyHall" && storyVillage && isStoryContentVillage(storyVillage)) {
        // Start the validated payload beside the screen chunk. Import and fetch
        // dedupe with the eventual Suspense read; neither blocks other routes.
        void import("./story-content-loader").then(({ preloadStoryContent }) => preloadStoryContent(storyVillage)).catch(() => undefined);
    }
    // Load App's lazy component itself (registered with lazyWithRetry's
    // warmKeys), so its first render resolves synchronously instead of
    // flashing the "Loading" card. This covers every keyed screen, including
    // ones with no entry below; a repeat call shares the first load.
    try {
        const registered = warmLazyComponent(screen);
        if (registered) {
            void registered.catch(() => undefined);
            return;
        }
    } catch {
        /* best-effort */
    }
    const load = SCREEN_PRELOADERS[screen];
    if (!load || preloadPromises.has(screen)) return;
    try {
        const pending = load().catch(() => {
            // Forget the failed warm-up so a later press calls load() again.
            // That cannot re-download the chunk: the browser has cached the
            // failure for this page, so the new import() rejects at once with
            // no request. Nothing short of a page reload can fetch it again.
            preloadPromises.delete(screen);
        });
        preloadPromises.set(screen, pending);
    } catch {
        /* best-effort */
    }
}
