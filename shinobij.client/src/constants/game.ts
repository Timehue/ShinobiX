/*
 * Game-wide constants — caps, IDs, API URLs, magic numbers that drive
 * the core systems.
 *
 * Grouped here (not scattered across App.tsx) so screens and helpers
 * can import canonical values without dragging the whole App import
 * surface. Pure values, no React, no closures.
 */
import {
    HOLLOW_GATE_DEPTH,
} from "../../../shared/hollow-gate-contract";
import { PROGRESSION_EXAM_HOLDS } from "../../../shared/progression-holds";
import { HOLLOW_BEAST_CACHE_ID } from "../../../shared/world-boss-cache";

// ── API endpoints ────────────────────────────────────────────────────────
export const WORLD_STATE_API = "/api/world-state";
export const GAME_STATE_API = "/api/game-state";

// ── Community ────────────────────────────────────────────────────────────
// The one community invite. Every Discord link and help hint reads this, so a
// new invite is a one-line change instead of a hunt across six files.
export const DISCORD_INVITE_URL = "https://discord.gg/usr3vzykBh";

// The Android app's Google Play listing (the TWA shell, com.shinobijourney.app).
export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.shinobijourney.app";

// ── Territory / sector war ───────────────────────────────────────────────
export const TERRITORY_CONTROL_SCROLL_ID = "territory-control-scroll";
export const TERRITORY_CONTROL_MAX = 75000;
export const TERRITORY_CAPTURE_SCROLLS = 75;
export const TERRITORY_HP_MAX = 20000;
export const TERRITORY_DAILY_WAR_SUPPLY = 100;
export const TERRITORY_SUPPLY_INTERVAL_MS = 24 * 60 * 60 * 1000;
// Time-to-recapture after a sector's territory is destroyed.
export const TERRITORY_REBUILD_COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 hours
// Minimum roster for a new capture. Reinforcing an
// already-owned sector remains available if the clan later shrinks.
export const TERRITORY_CAPTURE_MIN_MEMBERS = 10;
export const TERRITORY_BREACH_DURATION_MS = 12 * 60 * 60 * 1000;
export const TERRITORY_REWARD_SUSPEND_MS = 14 * 24 * 60 * 60 * 1000;
export const TERRITORY_INACTIVE_RELEASE_MS = 30 * 24 * 60 * 60 * 1000;

// ── Character progression caps ───────────────────────────────────────────
export const MAX_LEVEL = 100;
export const MAX_STAT = 2500;
export const STARTING_STAT_POINTS = 20;
// Real (non-testing) XP rate. 1 = no boost. Kept as a `: number` so the
// `!== 1` UI guards (Training screen) stay type-legal. Parity-pinned with
// api/_xp-engine.ts CHARACTER_XP_GAIN_MULTIPLIER.
export const CHARACTER_XP_GAIN_MULTIPLIER: number = 1;
export const HP_CAP = 10000;
export const CHAKRA_CAP = 5000;
export const STAMINA_CAP = 5000;
// Used by the awakening / aura-sphere combat mechanic.
export const STUN_AP_PENALTY = 40;
// Hexes a Push or Pull moves its target when there is room. Mirrors PUSH_PULL_TILES
// in api/combat-core/formulas.ts (pinned by api/_combat-formula-parity.test.ts).
export const PUSH_PULL_TILES = 4;

// ── combatResourcesV2 — chakra/stamina combat-resource redesign ──────────────
// Master switch for the redesigned system (docs/chakra-stamina-redesign-plan.md):
// a bigger level-scaling pool, concrete per-jutsu costs (real numbers, not %-of-max)
// routed to ONE bar by discipline (Ninjutsu/Genjutsu→chakra, Taijutsu/Bukijutsu→
// stamina, Any→caster specialty), and a per-turn regen so fights last ~20 rounds
// early → ~30 near cap without dead-ending. When false, the legacy %-of-max model
// is used everywhere, unchanged.
//
// PARITY-CRITICAL: this MUST equal the server mirror api/_xp-engine.ts
// COMBAT_RESOURCES_V2 (pinned by api/_xp-engine.test.ts) or PvE and PvP diverge.
// It is a build-time constant (not a per-device localStorage flag) precisely so the
// two engines can't desync. To enable: flip BOTH copies to true and rebuild
// (client dist + server); Railway self-builds.
export const COMBAT_RESOURCES_V2 = true;
// v2 pool curve — linear base@L1 → cap@L100 (only used when COMBAT_RESOURCES_V2).
export const CHAKRA_BASE_V2 = 1000;
export const CHAKRA_CAP_V2 = 10000;
export const STAMINA_BASE_V2 = 1000;
export const STAMINA_CAP_V2 = 10000;

// ── Jutsu training caps ──────────────────────────────────────────────────
export const JUTSU_MAX_LEVEL = 50;
export const JUTSU_TRAINING_CAP = 30;
// Mastery → jutsu DAMAGE ramp: an untrained jutsu deals this fraction of its
// fully-mastered damage, scaling linearly to 100% at JUTSU_MAX_LEVEL. The maxed
// value is unchanged, so endgame / max-mastery PvP balance is preserved — only
// under-leveled jutsu hit softer. Mirrored in api/pvp/move.ts (parity-pinned).
export const MASTERY_MIN_DAMAGE_FRAC = 0.3;

// Per-rank jutsu mastery-level cap (anti-twink). A jutsu's EFFECTIVE combat level
// is clamped to the player's rank ceiling, so a low-rank player can't grind one
// jutsu to 50 and one-shot same-rank peers. Bands match rankFromLevel (Academy
// <15, Genin 15–29, Chunin 30–49, Jonin/Special Jonin 50+). The cap only bites
// Academy/Genin/Chunin; Jonin+ get the global max (no endgame change). Mirrored in
// api/pvp/move.ts and pinned by api/_combat-formula-parity.test.ts. Save-safe: it
// clamps the value the damage/tag/drain formula uses, never the STORED mastery.
export const JUTSU_LEVEL_CAP_ACADEMY = 10;
export const JUTSU_LEVEL_CAP_GENIN = 20;
export const JUTSU_LEVEL_CAP_CHUNIN = 30;
export const JUTSU_LEVEL_CAP_JONIN = 50; // Jonin (50–79) + Special Jonin (80+) = global max
export function jutsuLevelCapForLevel(level: number): number {
    const lvl = Math.max(1, Math.floor(Number(level) || 1));
    if (lvl >= 50) return JUTSU_LEVEL_CAP_JONIN;
    if (lvl >= 30) return JUTSU_LEVEL_CAP_CHUNIN;
    if (lvl >= 15) return JUTSU_LEVEL_CAP_GENIN;
    return JUTSU_LEVEL_CAP_ACADEMY;
}

// Per-rank STAT cap (anti-twink) — the stat analogue of jutsuLevelCapForLevel above.
// Clamps the value the combat damage/defense formula READS for each of the 12 stats
// to the fighter's rank ceiling — NEVER the stored stat (save-safe), exactly like the
// jutsu cap. Applies to players AND AI, so a level-L AI mirrors a maxed-stat player of
// that rank. Only bites Academy/Genin/Chunin/Jonin; Special Jonin (80+) gets the global
// max (no endgame change). Mirrored in api/pvp/move.ts, pinned by
// api/_combat-formula-parity.test.ts. Bands match rankFromLevel (80/50/30/15).
export const STAT_CAP_ACADEMY = 350;
export const STAT_CAP_GENIN = 700;
export const STAT_CAP_CHUNIN = 1300;
export const STAT_CAP_JONIN = 2100;
export const STAT_CAP_SPECIAL_JONIN = 2500; // = MAX_STAT (endgame uncapped)
export const STAT_CAP_FIELDS = [
    "strength", "speed", "intelligence", "willpower",
    "bukijutsuOffense", "bukijutsuDefense", "taijutsuOffense", "taijutsuDefense",
    "genjutsuOffense", "genjutsuDefense", "ninjutsuOffense", "ninjutsuDefense",
] as const;
export function statCapForLevel(level: number): number {
    const lvl = Math.max(1, Math.floor(Number(level) || 1));
    if (lvl >= 80) return STAT_CAP_SPECIAL_JONIN;
    if (lvl >= 50) return STAT_CAP_JONIN;
    if (lvl >= 30) return STAT_CAP_CHUNIN;
    if (lvl >= 15) return STAT_CAP_GENIN;
    return STAT_CAP_ACADEMY;
}
// Returns a NEW object — never mutates the stored save / combat-stats object.
export function perRankStatCap<T extends Record<string, number>>(stats: T, level: number): T {
    const cap = statCapForLevel(level);
    const out = { ...stats } as Record<string, number>;
    for (const k of STAT_CAP_FIELDS) {
        if (typeof out[k] === "number") out[k] = Math.min(out[k], cap);
    }
    return out as T;
}

// ── Storage keys for localStorage ────────────────────────────────────────
export const STORAGE = "ninjav-admin-build-v1";
export const PLAYER_ACCOUNTS_STORAGE = "ninjav-player-accounts-v1";

// ── Special event / VN IDs ───────────────────────────────────────────────
export const AWAKENING_VN_ID = "builtin-awakening-lv2";
export const AURA_SPHERE_VN_ID = "builtin-aura-sphere-lv9";
export const AURA_SPHERE_ITEM_ID = "aura-sphere";
export const AWAKENING_FREE_LV2_ID = "awakening-free-lv2";
export const AWAKENING_FREE_LV20_ID = "awakening-free-lv20";
export const AWAKENING_PAID_SINGLE_ID = "paid-single";
export const AWAKENING_PAID_BOTH_ID = "paid-both";
export const DUNGEON_VN_ID = "builtin-hidden-dungeon";
export const AWAKENING_ELEMENTS = ["Water", "Wind", "Earth", "Lightning", "Fire"] as const;

// ── Image upload cap ─────────────────────────────────────────────────────
// Animated avatars (GIF / APNG / animated WebP) are size-capped harder
// than static images so a player can't drop a 50 MB GIF into their save.
export const ANIMATED_MAX_MB = 2;

// ── Misc gameplay tuning ─────────────────────────────────────────────────
export const DAILY_MISSION_LIMIT = 20;
// Hunter Guild contracts have their own daily pool, separate from the
// mission limit above — a player gets 20 missions AND 20 hunts per day.
export const DAILY_HUNT_LIMIT = 20;
// Stat grant per field/hunt claim before mission bonuses (leveling-without-xp
// map §4). Mirror of api/missions/_mission-catalog.ts FIELD_MISSION_STAT_POINTS
// — display only; the server seals the real grant. Every claim draws from the
// one shared daily stat-point budget (shared/combat-growth-rules.ts
// DAILY_STAT_POINT_CAP; the live value arrives on the game-state frame).
export const FIELD_MISSION_STAT_POINTS = 3;
// Hunt claims (and fetch-S) can drop a Fate Shard from this level, and hunts an
// Aura Stone from the second. Mirror of _mission-catalog.ts HUNT_FS_MIN_LEVEL /
// HUNT_AS_MIN_LEVEL and the chance defaults; the live chances arrive on the
// game-state frame (lib/progression-dials). Parity: lib/progression-dials.test.ts.
export const HUNT_FS_MIN_LEVEL = 20;
export const HUNT_AS_MIN_LEVEL = 50;
export const HUNT_DROP_CHANCE_DEFAULTS = { fateShards: 0.25, auraStones: 0.2 } as const;
export const FETCH_S_MISSION_ID = "fetch-s-shadow-front";
// One Honor Seal shaves this many minutes off an active jutsu lesson. Mirror of
// api/jutsu/speedup.ts MINUTES_PER_SEAL.
export const SEAL_SPEEDUP_MINUTES_PER_SEAL = 5;
export const COMBAT_MISSION_STAT_POINTS = 1;

// ── Item IDs (special / shared) ──────────────────────────────────────────
export const WEEKLY_BOSS_CORE_ID = "weekly-boss-core";
export const DUNGEON_KEY_ID = "dungeon-key";
export const DUNGEON_LEGENDARY_RELIC_ID = "dungeon-legendary-relic";
export const DUNGEON_LEGENDARY_FRAGMENT_ID = "dungeon-legendary-fragment";
export const VEIL_OF_THE_HOLLOW_ID = "veil-of-the-hollow";
export const HOLLOW_GATE_KEY_ID = "hollow-gate-key";
export const WARFORGED_RELIC_ID = "warforged-relic";
export const LEGENDARY_WAR_CRATE_ID = "legendary-war-crate";
export { HOLLOW_BEAST_CACHE_ID };
// Elemental attunement: Shards drop from Hollow Gate bosses; 10 Shards forge one
// Core at the Crafter; a Core is applied to a legendary/mythic weapon to attune it
// to one of the wielder's awakened elements (see api/weapon/apply-elemental-core.ts).
export const ELEMENTAL_SHARD_ID = "elemental-shard";
export const ELEMENTAL_CORE_ID = "elemental-core";
export const ELEMENTAL_SHARDS_PER_CORE = 10;
export const WAR_CRATE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const ADMIN_DELETED_ITEM_MARKER = "__ADMIN_DELETED_ITEM__";

// ── Protected admin identity ─────────────────────────────────────────────
// The Admin button is only visible to this username, the name is reserved
// server-side (no one else can register it), and the save survives server
// reset. Keep in sync with the same constant in api/_auth.ts.
export const PROTECTED_ADMIN_USERNAME = "Rill";

export function isProtectedAdminName(name: string | undefined | null): boolean {
    return !!name && name.trim().toLowerCase() === PROTECTED_ADMIN_USERNAME.toLowerCase();
}

// ── Hollow gate shrine grid dimensions ───────────────────────────────────
// These size NEW floors only — a saved run carries its own width/height, so an
// old 15×11 mid-run save keeps rendering and resuming unchanged.
// 25×17 = 425 cells: real chambers (from 4×3 up to ~9×7) connected by
// corridors, explored through a scrolling camera viewport (handheld
// dungeon scale) instead of the old cramped single-screen board.
// 2026-11-04: 31x21, the crypt board: a 4x3 graph of painted prefab rooms
// (shared/hollow-gate-crypt-layout). Runs sealed at 25x17 keep that size.
// shared/hollow-gate-board repeats these for the generator the server runs;
// hollow-gate-seeded-floor-parity.test.ts keeps the two equal. (Re-exporting
// them from there moved hollow-gate-variant into its own startup file.)
export const HOLLOW_GATE_SHRINE_W = 31;
export const HOLLOW_GATE_SHRINE_H = 21;

// The standard server-sealed run is exactly five floors. Shorter event gates
// use HollowGateVariant; runtime mutation here would desynchronise the client
// map from the server run token and can strand the player after descent.
export const HOLLOW_GATE_MAX_FLOOR = HOLLOW_GATE_DEPTH;

// Exam gates: players cannot level past these thresholds without passing the corresponding exam.
export const EXAM_LEVEL_GATES = PROGRESSION_EXAM_HOLDS;
