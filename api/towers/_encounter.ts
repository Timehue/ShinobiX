import { initializeTowerTactics } from './_combat-tactics.js';
/*
 * Battle Towers — encounter builder (Phase 1, P1.B).
 *
 * Bridges the floor catalog → the engine: given a floor, a sealed squad roster, a seed,
 * and party size, it builds a ready-to-run TowerSession — squad actors from sanitized
 * save snapshots, enemy/boss/npc actors from _enemy-templates, deterministic spawn
 * placement, and party-scaled enemy stats. This is what api/towers/start.ts calls after
 * it snapshots + seals the roster. Pure + deterministic (no kv, no Math.random/Date.now;
 * runId/seed/now are passed in by the handler). See docs/battle-towers-plan.md §4, §28.
 */
import {
    createTowerSession,
    type TowerActor,
    type TowerEnemyWave,
    type TowerSession,
    type TowerMap,
} from './_tower-session.js';
import { applyPartyScaling, towerNeighbors } from './_engine.js';
import { startingItemShield } from '../combat-core/shields.js';
import { requireEnemyTemplate, type EnemyJutsu, type EnemyTemplate } from './_enemy-templates.js';
import { storyTowerEnemy } from './_story-balance.js';
import { npcJutsuMastery, npcPlayerBody } from '../_npc-player-body.js';
import { gateNpcBloodlineRank, npcBloodlineKitFor, npcBloodlineRankForProfile, sealNpcBloodline } from '../_npc-bloodlines.js';
import { LOADOUT_CAP_BASE } from '../_entitlements.js';
import { maxHpForLevel } from '../_xp-engine.js';
import { JUTSU_CATALOG } from '../pvp/_jutsu-catalog.js';
import { sealTowerBossForms } from './_boss-forms.js';
import { teachPveGapClosingJutsu, type AiOpponentJutsu } from '../_ai-opponent-loadout.js';
import { distributePveAiItems, pveAiItemCharges } from '../combat-core/ai-items.js';
import { hexZone, type TowerFloor, type TowerFeature, type TowerBossStrike } from './_floor-catalog.js';
import { pickTowerElements, rollTowerEnvironment, placeTowerEnvironment } from '../../shared/tower-environment.js';
export { pickTowerElements } from '../../shared/tower-environment.js';

// A sealed squad member: the host's + allies' COMBAT-SANITIZED character (start.ts runs
// the session.ts sanitizers before sealing — this builder trusts the snapshot it's given).
export type SquadMemberInput = {
    /** stable actor id within the run (e.g. "sq-0") */
    id: string;
    name: string;
    /** controlling player's slug (the host or a borrowed ally) */
    ownerSlug: string;
    /** Server-authored actors with no account/reward owner set this explicitly. */
    ownerless?: boolean;
    /** AI-driven? false for the live human host; true for async/borrowed allies */
    ai: boolean;
    character: Record<string, unknown>;
    /** sealed per-fight consumable budget {itemId: charges} (thrown/item/potion). */
    itemCharges?: Record<string, number>;
};

// ── Elemental pylons (5 elements; 3 chosen per run) ──────────────────────────
// Classic elemental counter cycle (Fire>Wind>Lightning>Earth>Water>Fire): a pylon boosts
// its element and weakens the one that BEATS it (so a counter-element on the pylon
// is punished). Drives both the engine math and the pylon's displayed label.
const ELEMENT_WEAKENS: Record<string, string> = {
    Fire: 'Water', Wind: 'Fire', Lightning: 'Wind', Earth: 'Lightning', Water: 'Earth',
};
const ELEMENT_PYLON_LABEL: Record<string, string> = {
    Fire: 'Flame Pylon', Water: 'Tide Pylon', Earth: 'Stone Pylon', Lightning: 'Storm Pylon', Wind: 'Gale Pylon',
};

// Columns reserved for the player squad (+ a protected npc) on the LEFT — feature
// flowers never land here, so a unit never spawns inside a hazard/pylon/ward.
const SPAWN_LEFT_COLS = 3;

// Scatter each feature as a 7-hex FLOWER at a random interior centre: anywhere on the
// board EXCEPT the left spawn band, never overlapping another feature or a reserved
// tile (e.g. the reach-tile goal). Deterministic by seed (its own LCG stream), so the
// settle recompute reproduces the exact layout. Overwrites the catalog's placeholder
// tiles; a feature that can't be placed after many tries keeps its catalog tiles.
function placeFeatureFlowers(features: TowerFeature[], w: number, h: number, seed: number, reserved: number[]): void {
    if (!features.length) return;
    const taken = new Set<number>(reserved);
    let s = (((seed >>> 0) ^ 0x9e3779b9) >>> 0) || 1;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
    for (const f of features) {
        for (let attempt = 0; attempt < 400; attempt++) {
            const cx = (SPAWN_LEFT_COLS + 2) + Math.floor(rnd() * Math.max(1, w - SPAWN_LEFT_COLS - 3)); // centre cols 5..w-2
            const cy = 1 + Math.floor(rnd() * Math.max(1, h - 2));                                       // centre rows 1..h-2
            const zone = hexZone(cx + cy * w, w, h);
            if (zone.length < 7) continue;                                  // interior centres only (full flower)
            if (zone.some(t => (t % w) <= SPAWN_LEFT_COLS)) continue;       // keep clear of the player spawn band
            if (zone.some(t => taken.has(t))) continue;                     // no overlap with another feature / reserved
            f.tiles = zone;
            for (const t of zone) taken.add(t);
            break;
        }
    }
}

// ── Static terrain scatter (fills the otherwise-empty board with cover) ──────────
// Hard cap on how much of the board can be blocked — sparse cover, never a maze.
const TERRAIN_MAX_FRACTION = 0.10;

/** Scatter up to `count` single-hex impassable pillars into map.blockedTiles. The pillars are
 *  pairwise NON-ADJACENT by construction (a candidate touching an existing pillar is rejected):
 *  with no two blocked cells sharing an edge, they can never form a connected wall that bisects
 *  the board, so the free region stays fully connected WITHOUT a flood-fill guard (and the goal/
 *  npc, whose neighbours the caller reserves, always keep ≥3 open approaches). Deterministic: an
 *  own LCG stream salted apart from the feature-flower (0x9e3779b9) and spawn (0x85ebca6b) streams,
 *  so the settle recompute reproduces the exact layout. `reserved` tiles (features / goal / npc +
 *  neighbours) never receive a pillar; pillars stay off the left spawn band and the edge rows/cols.
 *  `count <= 0` is a no-op → blockedTiles stays [] → the floor is byte-identical (and the engine
 *  keeps its greedy-path fast-path). Every shipped floor that sets no terrainPillars pays nothing. */
export function scatterTerrain(
    map: TowerMap, w: number, h: number, seed: number, reserved: Set<number>, count: number,
): void {
    const want = Math.min(Math.max(0, Math.floor(Number(count) || 0)), Math.floor(w * h * TERRAIN_MAX_FRACTION));
    if (want <= 0) return;
    const pillars = new Set<number>();
    let s = (((seed >>> 0) ^ 0xc2b2ae35) >>> 0) || 1;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
    const maxAttempts = want * 80 + 200;
    for (let attempt = 0; attempt < maxAttempts && pillars.size < want; attempt++) {
        // interior tiles only: off the left spawn band + the last column, off the edge rows
        const cx = (SPAWN_LEFT_COLS + 1) + Math.floor(rnd() * Math.max(1, w - SPAWN_LEFT_COLS - 2));
        const cy = 1 + Math.floor(rnd() * Math.max(1, h - 2));
        const t = cy * w + cx;
        if (reserved.has(t) || pillars.has(t)) continue;
        if (towerNeighbors(t, w, h).some(nb => pillars.has(nb))) continue; // non-adjacency invariant
        pillars.add(t);
    }
    for (const t of pillars) map.blockedTiles.push(t);
}

// ── Board-object placement (fonts on the flanks, shrines mid-board) ─────────────
/** Scatter each authored board object onto ONE free tile: shrines land in the contested
 *  MIDDLE third (both sides want them), fonts anywhere outside the spawn band. Seeded on
 *  its own LCG stream (salt 0x165667b1), skips reserved tiles, and marks its pick reserved
 *  so objects never stack. A floor with no boardObjects pays nothing (byte-identical). */
export function placeBoardObjects(
    objects: Array<{ kind: string; tiles?: number[] }>, w: number, h: number, seed: number, reserved: Set<number>,
): void {
    if (!objects.length) return;
    let s = (((seed >>> 0) ^ 0x165667b1) >>> 0) || 1;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
    for (const o of objects) {
        const midLo = Math.floor(w / 3), midHi = Math.ceil((2 * w) / 3) - 1;
        const [cLo, cHi] = o.kind === 'shrine' ? [midLo, midHi] : [SPAWN_LEFT_COLS + 1, w - 2];
        for (let attempt = 0; attempt < 300; attempt++) {
            const cx = cLo + Math.floor(rnd() * Math.max(1, cHi - cLo + 1));
            const cy = 1 + Math.floor(rnd() * Math.max(1, h - 2));
            const t = cy * w + cx;
            if (reserved.has(t)) continue;
            o.tiles = [t];
            reserved.add(t);
            break;
        }
        if (!o.tiles || o.tiles.length === 0) o.tiles = []; // couldn't place — object is inert
    }
}

/** Scatter each dynamic hazard's `count` geyser vents onto free interior tiles (off the spawn band,
 *  never on a reserved tile or another vent). Own LCG stream (salt 0x27220a95) so settle reproduces
 *  the layout. A floor with no dynamicHazards pays nothing (byte-identical). */
export function placeDynamicHazards(
    hazards: Array<{ tiles: number[] }>, counts: number[], w: number, h: number, seed: number, reserved: Set<number>,
): void {
    if (!hazards.length) return;
    let s = (((seed >>> 0) ^ 0x27220a95) >>> 0) || 1;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
    hazards.forEach((hz, i) => {
        const want = Math.max(1, Math.min(12, Math.floor(counts[i] ?? 1)));
        for (let attempt = 0; attempt < want * 60 + 200 && hz.tiles.length < want; attempt++) {
            const cx = (SPAWN_LEFT_COLS + 1) + Math.floor(rnd() * Math.max(1, w - SPAWN_LEFT_COLS - 2));
            const cy = 1 + Math.floor(rnd() * Math.max(1, h - 2));
            const t = cy * w + cx;
            if (reserved.has(t)) continue;
            hz.tiles.push(t);
            reserved.add(t);
        }
    });
}

// Deterministic spawn placement: from a desired (col,row), scan outward (down rows,
// then wrap to the next column) to the first FREE tile, so squad + enemies spread
// across spawn BANDS and never collide. Pure + deterministic (no RNG / wall-clock).
function placeInBand(used: Set<number>, w: number, h: number, col: number, row: number): number {
    let c = Math.max(0, Math.min(w - 1, Math.floor(col)));
    let r = Math.max(0, Math.min(h - 1, Math.floor(row)));
    let tile = r * w + c;
    let guard = 0;
    while (used.has(tile) && guard++ < w * h) {
        r += 1;
        if (r >= h) { r = 0; c = (c + 1) % w; }
        tile = r * w + c;
    }
    used.add(tile);
    return tile;
}

// A seeded LCG for deterministic-but-varied SPAWNS — its own stream (salted differently from the
// feature-flower RNG) so spawn layout doesn't correlate with the tactical flowers. Pure: no
// wall-clock / Math.random, so the encounter is reproducible and the determinism test holds.
function makeSpawnRng(seed: number): () => number {
    let s = (((seed >>> 0) ^ 0x85ebca6b) >>> 0) || 1;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
}

// Pick a random FREE tile within a COLUMN band [colMin,colMax] × all rows, avoiding used/blocked
// tiles. Seeded (deterministic). Guaranteed to return a tile: if every random try collides it
// scans the band, then finally spills to placeInBand — so an actor is never left unplaced. Marks
// the chosen tile used.
function placeRandomInBand(
    rnd: () => number, used: Set<number>, blocked: Set<number>,
    w: number, h: number, colMin: number, colMax: number, tries = 80,
): number {
    const c0 = Math.max(0, Math.min(w - 1, Math.floor(colMin)));
    const c1 = Math.max(c0, Math.min(w - 1, Math.floor(colMax)));
    for (let i = 0; i < tries; i++) {
        const c = c0 + Math.floor(rnd() * (c1 - c0 + 1));
        const r = Math.floor(rnd() * h);
        const tile = r * w + c;
        if (!used.has(tile) && !blocked.has(tile)) { used.add(tile); return tile; }
    }
    for (let c = c0; c <= c1; c++) for (let r = 0; r < h; r++) {
        const tile = r * w + c;
        if (!used.has(tile) && !blocked.has(tile)) { used.add(tile); return tile; }
    }
    return placeInBand(used, w, h, Math.floor((c0 + c1) / 2), Math.floor(h / 2));
}

function vitals(character: Record<string, unknown>, fallbackHp: number) {
    const maxHp = Math.max(1, Number(character.maxHp ?? fallbackHp) || fallbackHp);
    const maxChakra = Math.max(0, Number(character.maxChakra ?? 50) || 50);
    const maxStamina = Math.max(0, Number(character.maxStamina ?? 50) || 50);
    return { maxHp, maxChakra, maxStamina };
}

function squadActor(m: SquadMemberInput, pos: number): TowerActor {
    const { maxHp, maxChakra, maxStamina } = vitals(m.character, 1000);
    return {
        id: m.id, side: 'squad', name: m.name, ownerSlug: m.ownerless ? null : m.ownerSlug, ai: m.ai,
        hp: maxHp, maxHp, chakra: maxChakra, maxChakra, stamina: maxStamina, maxStamina,
        // The gear Shield special, like every other engine (timed in createTowerSession).
        shield: startingItemShield(m.character), statuses: [], cooldowns: {}, pos, character: m.character,
        itemCharges: m.itemCharges ? { ...m.itemCharges } : {},
    };
}

function templateActor(
    id: string, side: 'enemy' | 'npc', tpl: EnemyTemplate, pos: number, ownerSlug: string | null = null,
): TowerActor {
    const maxChakra = Math.max(1, Math.floor(Number(tpl.maxChakra ?? 100)));
    const maxStamina = Math.max(1, Math.floor(Number(tpl.maxStamina ?? 100)));
    return {
        id, side, name: tpl.name, ownerSlug, ai: true,
        hp: tpl.hp, maxHp: tpl.hp, chakra: maxChakra, maxChakra, stamina: maxStamina, maxStamina,
        shield: 0, statuses: [], cooldowns: {}, pos,
        // `visual` (sprite key) + `boss` are cosmetic-only hints the client renders; they
        // never touch combat math. The boss is also tracked authoritatively via phaseState.
        // `level` drives the per-rank STAT CAP (applyJutsu perRankStatCap); without it
        // every tower enemy would clamp to the Academy ceiling. `visual`/`boss` are cosmetic.
        character: {
            level: tpl.level, specialty: tpl.specialty, stats: { ...tpl.stats }, visual: tpl.visual,
            ...(tpl.role ? { combatRole: tpl.role } : {}),
            ...(tpl.targetMode ? { aiTargetMode: tpl.targetMode } : {}),
            ...(tpl.boss ? { boss: true } : {}),
            // Endgame Spire bosses carry raw damage-reduction (read by computeDamage's armor pool).
            ...(tpl.armorRawDR != null ? { armorRawDR: tpl.armorRawDR } : {}),
            // Signature jutsu the AI casts (a boss that only basic-attacks can't threaten a geared party).
            ...(tpl.jutsu ? { jutsu: tpl.jutsu.map(j => ({ ...j })) } : {}),
        },
    };
}

/**
 * Tower modes whose enemies keep their authored body. Catacombs bosses carry
 * their own S-rank kits and tuned curve (owner plan, 2026-12-10).
 */
const AUTHORED_BODY_TOWER_IDS: ReadonlySet<string> = new Set(['catacombs']);

/**
 * Give a hostile tower actor the body of a real player of the floor's level
 * (owner, 2026-12-10: an NPC "should be reflecting an actual player of that
 * level: bloodline, armor, stats, weapon, everything"): the stat budget, the
 * best legal gear and its multipliers, a bloodline kit, the jutsu-level cap,
 * and a player's 14-slot loadout around the template's signature moves.
 * HP stays authored: every tower mode already sizes enemy HP for its party.
 */
function applyTowerPlayerBody(actor: TowerActor, tpl: EnemyTemplate, aiId: string, level: number): void {
    const bodyLevel = Math.max(1, Math.min(100, Math.floor(level)));
    const profile: Record<string, unknown> = { id: aiId, boss: tpl.boss === true };
    const rank = gateNpcBloodlineRank(npcBloodlineRankForProfile(profile), bodyLevel);
    const kit = rank ? npcBloodlineKitFor(`tower:${aiId}`, rank) : null;
    const signature = (tpl.jutsu ?? []).map(j => ({ ...j })) as Array<Record<string, unknown> & { id: string }>;
    const body = npcPlayerBody({
        seed: `tower:${aiId}`, specialty: tpl.specialty, bodyLevel, authoredStats: tpl.stats as never,
        signature, bloodline: kit, mastery: npcJutsuMastery(bodyLevel, profile),
    });
    const character: Record<string, unknown> = { ...body.character };
    const bloodlineJutsu = kit ? sealNpcBloodline(character, kit, { specialty: String(character.specialty ?? tpl.specialty), level: bodyLevel }) : [];
    const fill = Array.isArray(body.character.jutsu) ? body.character.jutsu as Array<Record<string, unknown>> : [];
    const jutsu = [...signature, ...bloodlineJutsu, ...fill].slice(0, Math.max(LOADOUT_CAP_BASE, signature.length));
    const authored = actor.character;
    actor.character = {
        ...character,
        name: tpl.name,
        // The body's own level: its stats sit under that level's cap, and the
        // mode's mastery seal reads it (an authored band level would overshoot).
        level: bodyLevel,
        npcBodyLevel: bodyLevel,
        visual: authored.visual,
        ...(authored.combatRole ? { combatRole: authored.combatRole } : {}),
        ...(authored.aiTargetMode ? { aiTargetMode: authored.aiTargetMode } : {}),
        ...(authored.boss ? { boss: true } : {}),
        // An authored armour pool (endgame Spire bosses) is never lowered.
        ...(tpl.armorRawDR != null ? { armorRawDR: Math.max(tpl.armorRawDR, Number(character.armorRawDR) || 0) } : {}),
        jutsu,
    };
    // Jutsu levels come from each mode's own sealPveAiMastery (the same level cap,
    // pveAiMasteryForLevel), which honours the DISABLE_PVE_AI_MASTERY[_<MODE>]
    // rollback switches; it never overwrites an existing array, so none is set here.
    delete actor.character.jutsuMastery;
    actor.chakra = actor.maxChakra = body.maxChakra;
    actor.stamina = actor.maxStamina = body.maxStamina;
    actor.shield = body.itemShield;
}

/**
 * How many players' worth of damage a floor's player-body enemies deal between
 * them, per squad member. A floor fields 4-14 enemies against up to four
 * players; each one hitting like a whole player would turn every floor into a
 * wipe, so they share it, as a narrative group's members do. A boss counts as
 * BOSS_WEIGHT ordinary enemies. Tuned with level-matched Rill squads (2026-12-10).
 */
export const TOWER_BODY_DAMAGE_PER_PLAYER = 0.75;
const TOWER_BODY_BOSS_WEIGHT = 4;
/** The floor's enemy HP, in player pools per squad member (sim-tuned). */
export const TOWER_BODY_HP_PER_PLAYER = 1.5;

function shareTowerBodyDamage(actors: readonly TowerActor[], partySize: number, hpPlayers = partySize): void {
    const bodies = actors.filter(actor => actor.side === 'enemy' && Number.isFinite(Number(actor.character.npcBodyLevel)));
    const weight = (actor: TowerActor) => actor.character.boss ? TOWER_BODY_BOSS_WEIGHT : 1;
    const total = bodies.reduce((sum, actor) => sum + weight(actor), 0);
    if (total <= 0) return;
    const party = Math.max(1, partySize);
    const budget = party * TOWER_BODY_DAMAGE_PER_PLAYER;
    for (const actor of bodies) actor.character.npcBodyDmgShare = Math.min(weight(actor), budget * weight(actor) / total);
    // HP: the floor's authored proportions (a boss outlasts its guards), sized
    // to this many players' pools, so the party scaling must not discount it
    // again (towerDmgScale is applyPartyScaling's "already scaled" mark).
    const level = Math.max(...bodies.map(actor => Number(actor.character.npcBodyLevel) || 1));
    const authoredHp = bodies.reduce((sum, actor) => sum + actor.maxHp, 0);
    const hpBudget = Math.max(1, hpPlayers) * maxHpForLevel(level) * TOWER_BODY_HP_PER_PLAYER;
    for (const actor of bodies) {
        actor.maxHp = actor.hp = Math.max(1, Math.floor(hpBudget * actor.maxHp / authoredHp));
        if (actor.character.towerDmgScale == null) actor.character.towerDmgScale = 1;
    }
}

export type BuildEncounterParams = {
    floor: TowerFloor;
    squad: SquadMemberInput[];
    runId: string;
    seed: number;
    partySize: number;
    /** Endless Spire — sealed ascension modifiers; when present the run is FULL-STRENGTH
     *  (no party downscaling) and the seal is written onto the session. Absent for story. */
    ascension?: import('./_modifiers.js').AscensionSeal;
    /** Endless Spire — which of the 4 bosses this run features */
    spireBossId?: string;
    /** Optional server-built boss template for a sealed non-catalog encounter. */
    bossTemplate?: EnemyTemplate;
    /** Optional server-built ordinary enemy templates for a sealed non-catalog
     * encounter. Catalog runs never provide this map. */
    enemyTemplates?: Readonly<Record<string, EnemyTemplate>>;
    /** Already-resolved published NPC movement strikes, sealed at creation. */
    gapClosingJutsu?: readonly AiOpponentJutsu[];
    /** Persist the server-built floor on the session so action/AFK resolution can use it. */
    embedFloor?: boolean;
    /** Mode label used by clients/operations; defaults to the Celestial Tower id. */
    towerId?: string;
    clanBossRulesVersion?: 1 | 2;
    /** How many player HP pools the player-body enemies share between them.
     *  Defaults to partySize; a mode with its own party HP curve passes it
     *  (the coast: one pool plus COAST_PARTY_HP_PCT per extra member). */
    bodyHpPlayers?: number;
    /** wall-clock from the handler (kept out of the deterministic engine) */
    now: number;
};

const AREA_METHODS = new Set(['AOE_BURST', 'AOE_SPIRAL', 'AOE_CIRCLE', 'AOE_LINE']);
const SCHOOL_AREA_JUTSU: Readonly<Record<string, string>> = {
    Taijutsu: 'starter-tai-earth-aoe',
    Bukijutsu: 'starter-buki-earth-aoe',
    Genjutsu: 'starter-gen-earth-aoe',
    Ninjutsu: 'starter-nin-earth-aoe',
};

/**
 * A boss facing a squad gets area moves (owner 2026-12-10): the AI reaches for
 * one whenever it would catch two or more fighters (`aiAoeSpread`, read by the
 * engine's bestTargetedAoe), and a boss whose kit has no damaging area move
 * learns its school's catalog burst. Sealed when the run is built, so a run
 * already in progress keeps the AI and kit it started with. A solo fight is
 * left exactly as it was.
 */
/** The soak and channel every squad boss adds when its floor authors none. */
export const DEFAULT_SQUAD_SOAK: TowerBossStrike = { kind: 'soak', pct: 5, radius: 2, soakers: 3 };
export const DEFAULT_SQUAD_CHANNEL: TowerBossStrike = { kind: 'channel', pct: 12, breakPct: 4 };
/**
 * Against a squad (2+ players), seal the boss's strike rotation: the floor's
 * authored `squadStrikes`, else its own strike, a channel, its own strike, a
 * soak (or a soak then a channel every 4 rounds when it has no strike). Solo
 * runs keep the single strike exactly. Sealed per run, so replays match.
 */
export function sealSquadStrikes(actor: TowerActor, partySize: number, authored?: readonly TowerBossStrike[]): void {
    if (partySize <= 1 || Array.isArray(actor.character.bossStrike)) return;
    if (authored?.length) {
        actor.character.bossStrike = authored.map(strike => ({ ...strike }));
        return;
    }
    const lead = actor.character.bossStrike as TowerBossStrike | undefined;
    actor.character.bossStrike = lead?.kind
        ? [{ ...lead }, { ...DEFAULT_SQUAD_CHANNEL }, { ...lead }, { ...DEFAULT_SQUAD_SOAK }]
        : [{ ...DEFAULT_SQUAD_SOAK, everyRounds: 4, firstRound: 3 }, { ...DEFAULT_SQUAD_CHANNEL }];
}

export function sealSquadBossArea(actor: TowerActor, partySize: number, extra: readonly EnemyJutsu[] = []): void {
    if (partySize <= 1) return;
    actor.character.aiAoeSpread = true;
    let kit = Array.isArray(actor.character.jutsu) ? actor.character.jutsu as Array<Record<string, unknown>> : [];
    // Floor-authored squad area moves are a boss's own extra kit, on top of its
    // player body (like its authored signature moves).
    const fresh = extra.filter((move) => !kit.some((j) => j?.id === move.id));
    if (fresh.length > 0) {
        kit = [...kit, ...fresh.map((move) => structuredClone(move) as unknown as Record<string, unknown>)];
        actor.character.jutsu = kit;
        const mastery = actor.character.jutsuMastery as Record<string, number> | undefined;
        if (mastery && typeof mastery === 'object') {
            const top = Math.max(1, ...Object.values(mastery).map(Number).filter(Number.isFinite));
            actor.character.jutsuMastery = { ...mastery, ...Object.fromEntries(fresh.map((move) => [move.id, top])) };
        }
    }
    const hasArea = kit.some((j) => AREA_METHODS.has(String(j?.method ?? ''))
        && Number(j?.effectPower ?? 0) > 0 && !['EMPTY_GROUND', 'SELF'].includes(String(j?.target ?? '')));
    if (hasArea) return;
    const id = SCHOOL_AREA_JUTSU[String(actor.character.specialty ?? '')] ?? SCHOOL_AREA_JUTSU.Ninjutsu!;
    const move = JUTSU_CATALOG[id];
    if (!move || kit.some((j) => j?.id === id)) return;
    actor.character.jutsu = [...kit, { ...structuredClone(move), aiPriority: 60 }];
    const mastery = actor.character.jutsuMastery as Record<string, number> | undefined;
    if (mastery && typeof mastery === 'object') {
        const top = Math.max(1, ...Object.values(mastery).map(Number).filter(Number.isFinite));
        actor.character.jutsuMastery = { ...mastery, [id]: top };
    }
}

export function buildTowerEncounter(p: BuildEncounterParams): TowerSession {
    const { floor, squad } = p;
    const map: TowerMap = {
        width: floor.map.width,
        height: floor.map.height,
        biome: floor.biome,
        ...(floor.fieldRule.kind !== 'none' ? { fieldRule: structuredClone(floor.fieldRule) } : {}),
        blockedTiles: [],
        hazardTiles: [],
        objectiveTiles: typeof floor.goalTile === 'number' ? [floor.goalTile] : [],
        ...(floor.objective === 'reach-tile' && (floor.goalOpensRound ?? 0) > 1 ? { goalOpensRound: Math.floor(floor.goalOpensRound!) } : {}),
        features: floor.features ? floor.features.map(f => ({ ...f, tiles: [...f.tiles] })) : [],
        ...(floor.closingRing ? { closingRing: { ...floor.closingRing } } : {}),
    };

    // Story and Spire roll one pylon, one ward and one hazard. Boss attacks,
    // summons, geysers, and player-cast fields have their own separate budgets.
    const publicTactics = !p.embedFloor && (!p.towerId || p.towerId === 'celestial' || p.towerId === 'endless-spire') && floor.id < 9_000;
    const playerBodies = !AUTHORED_BODY_TOWER_IDS.has(String(p.towerId ?? ''));
    const useLargeEnvironment = floor.id < 9_000 && (map.width >= 16 || (publicTactics && map.width >= 12));
    if (useLargeEnvironment) map.features = rollTowerEnvironment(map.features ?? [], p.seed);

    // Per-run elements: assign the tower's seeded elements round-robin to the pylon
    // flowers (the catalog elements are placeholders). Deterministic by seed, so the
    // settle recompute reproduces the same pylons.
    const towerElements = pickTowerElements(p.seed);
    let pIdx = 0;
    for (const f of map.features ?? []) {
        if (f.kind !== 'pylon') continue;
        const el = towerElements[pIdx % towerElements.length]!;
        f.element = el;
        f.weakenElement = ELEMENT_WEAKENS[el] ?? 'Water';
        f.label = ELEMENT_PYLON_LABEL[el] ?? 'Pylon';
        pIdx++;
    }

    const W = map.width, H = map.height;
    // Scatter the feature flowers across the board — anywhere EXCEPT the player spawn band,
    // never overlapping each other / the goal / the protected npc. Then seed `used` with the
    // feature tiles so no squad member, enemy, or boss ever spawns inside a flower.
    const reserved = [...map.objectiveTiles];
    if (typeof floor.npc?.pos === 'number') reserved.push(floor.npc.pos);
    if (useLargeEnvironment) {
        map.features = placeTowerEnvironment(map.features ?? [], W, H, p.seed, reserved);
    } else {
        placeFeatureFlowers(map.features ?? [], W, H, p.seed, reserved);
    }

    const used = new Set<number>();
    for (const f of map.features ?? []) for (const t of f.tiles) used.add(t);
    // Reserve an authored npc tile up front so no random spawn lands on it (protect-npc floors).
    const npcTile = floor.npc && typeof floor.npc.pos === 'number' && floor.npc.pos >= 0 && floor.npc.pos < W * H
        ? Math.floor(floor.npc.pos) : undefined;
    if (npcTile !== undefined) used.add(npcTile);

    // Scatter static terrain (impassable pillars) into map.blockedTiles BEFORE the spawn `blocked`
    // set is snapshotted below, so squad/enemy spawns land clear of the pillars. Reserve the goal
    // and npc tiles AND their neighbours so an objective can never be walled off (defensive — no
    // shipped terrain floor carries a goal/npc yet). Feature tiles are already in `used`. Floors
    // with no terrainPillars → no-op (blockedTiles stays []), byte-identical to before.
    const terrainReserved = new Set<number>(used);
    for (const t of map.objectiveTiles) { terrainReserved.add(t); for (const nb of towerNeighbors(t, W, H)) terrainReserved.add(nb); }
    if (npcTile !== undefined) for (const nb of towerNeighbors(npcTile, W, H)) terrainReserved.add(nb);
    // Keep static cover sparse around the smaller authored tactical zones.
    // Catalog values remain the encounter's upper target; 70% reads cleanly
    // without turning the board into an obstacle course.
    scatterTerrain(map, W, H, p.seed, terrainReserved, Math.floor((floor.terrainPillars ?? 0) * 0.7));
    for (const t of map.blockedTiles) used.add(t);

    // Board objects (fonts / shrines): place AFTER terrain (pillars reserved) and BEFORE
    // spawns — their tiles join `used` so no unit spawns standing on one. A floor without
    // boardObjects leaves the map field unset → byte-identical.
    if (floor.boardObjects && floor.boardObjects.length > 0) {
        const objects = floor.boardObjects.map(o => ({ ...o, tiles: [] as number[] }));
        const objReserved = new Set<number>(used);
        for (const t of map.objectiveTiles) objReserved.add(t);
        placeBoardObjects(objects, W, H, p.seed, objReserved);
        map.boardObjects = objects;
        for (const o of objects) for (const t of o.tiles ?? []) used.add(t);
    }

    // Dynamic hazards (geyser vents): scatter AFTER objects (their tiles reserved) and BEFORE
    // spawns, so no unit starts standing on a vent. A floor with no dynamicHazards → map field
    // unset → byte-identical.
    if (floor.dynamicHazards && floor.dynamicHazards.length > 0) {
        const hazards = floor.dynamicHazards.map(hz => ({
            kind: hz.kind, tiles: [] as number[], pct: hz.pct, everyRounds: hz.everyRounds,
            ...(hz.firstRound != null ? { firstRound: hz.firstRound } : {}),
        }));
        const hzReserved = new Set<number>(used);
        for (const t of map.objectiveTiles) hzReserved.add(t);
        placeDynamicHazards(hazards, floor.dynamicHazards.map(hz => hz.count), W, H, p.seed, hzReserved);
        map.dynamicHazards = hazards.filter(hz => hz.tiles.length > 0);
        for (const hz of map.dynamicHazards) for (const t of hz.tiles) used.add(t);
    }

    const actors: TowerActor[] = [];

    // ── Two-sided random spawns ──────────────────────────────────────────────
    // Split the board down the middle: the SQUAD spawns at random free tiles in the LEFT half,
    // the enemy team (grunts + boss) at random free tiles in the RIGHT half. Seeded (its own LCG
    // stream) so it's reproducible + the determinism test holds, and collision-free (shared
    // `used`). Replaces the old fixed edge-bands that left the teams ~a full board apart; each
    // side still owns its half, but positions vary per run and generally start much closer.
    const mid = Math.floor(W / 2);
    const blocked = new Set(map.blockedTiles);
    const spawnRnd = makeSpawnRng(p.seed);
    const spawnSquad = () => placeRandomInBand(spawnRnd, used, blocked, W, H, 0, mid - 1);
    const formationRow = (((p.seed >>> 0) ^ 0x45d9f3b) >>> 0) % H;
    const spawnEnemy = (role?: string) => {
        if (!publicTactics || !useLargeEnvironment) return placeRandomInBand(spawnRnd, used, blocked, W, H, mid, W - 1);
        const rear = role === 'artillery' || role === 'controller' || role === 'support';
        const column = rear ? W - 3 : role === 'boss' ? Math.min(W - 2, mid + 3) : mid + 1;
        const candidates: number[] = [];
        for (let row = 0; row < H; row++) for (let col = mid; col < W; col++) {
            const tile = row * W + col;
            if (!used.has(tile) && !blocked.has(tile)) candidates.push(tile);
        }
        candidates.sort((a,b) => (Math.abs(a%W-column)*3 + Math.abs(Math.floor(a/W)-formationRow)) - (Math.abs(b%W-column)*3 + Math.abs(Math.floor(b/W)-formationRow)) || a-b);
        const tile = candidates[0];
        if (tile === undefined) return placeRandomInBand(spawnRnd, used, blocked, W, H, mid, W - 1);
        used.add(tile); return tile;
    };
    // Reinforcements enter from the far edge instead of materializing beside a squad that
    // advanced into the enemy half during round one. Their preferred tiles remain sealed now;
    // the engine relocates only if a living actor later occupies one.
    const spawnEnemyWave = () => placeRandomInBand(spawnRnd, used, blocked, W, H, Math.max(mid, W - 3), W - 1);

    squad.forEach(m => actors.push(squadActor(m, spawnSquad())));

    let bossId: string | undefined;
    let bossPhases: number[] | undefined;

    let enemyIdx = 0;
    const pendingEnemyWaves = new Map<number, TowerActor[]>();
    for (const pod of floor.enemies) {
        const rawTemplate = p.enemyTemplates?.[pod.aiId] ?? requireEnemyTemplate(pod.aiId);
        const tpl = publicTactics && !p.ascension ? storyTowerEnemy(rawTemplate, floor) : rawTemplate;
        const spawnRound = Math.max(1, Math.floor(Number(pod.spawnRound ?? 1)));
        for (let k = 0; k < pod.count; k++) {
            const enemy = templateActor(`en-${enemyIdx}`, 'enemy', tpl, spawnRound > 1 ? spawnEnemyWave() : spawnEnemy(tpl.role));
            if (playerBodies) applyTowerPlayerBody(enemy, tpl, pod.aiId, floor.recommendedLevel ?? tpl.level);
            if (spawnRound > 1) {
                const wave = pendingEnemyWaves.get(spawnRound) ?? [];
                wave.push(enemy);
                pendingEnemyWaves.set(spawnRound, wave);
            } else {
                actors.push(enemy);
            }
            enemyIdx++;
        }
    }

    if (floor.boss) {
        bossId = 'boss';
        bossPhases = floor.boss.phases;
        const rawBossTemplate = p.bossTemplate ?? requireEnemyTemplate(floor.boss.aiId);
        const bossTemplate = publicTactics && !p.ascension ? storyTowerEnemy(rawBossTemplate, floor) : rawBossTemplate;
        const bossActor = templateActor('boss', 'enemy', bossTemplate, spawnEnemy('boss'));
        if (playerBodies) applyTowerPlayerBody(bossActor, bossTemplate, floor.boss.aiId, floor.recommendedLevel ?? bossTemplate.level);
        // Endless Spire: per-floor authored boss HP (overrides the template hp so the same boss
        // is tuned floor-by-floor, sidestepping the HP-scaled-mechanic × big-HP blow-up).
        if (typeof floor.boss.hp === 'number' && floor.boss.hp > 0) {
            bossActor.maxHp = Math.floor(floor.boss.hp);
            bossActor.hp = bossActor.maxHp;
        }
        // Attach the boss's signature mechanic (the engine resolves it deterministically).
        if (floor.boss.mechanic) {
            bossActor.character.mechanic = floor.boss.mechanic;
            if (floor.boss.mechanic === 'summon') {
                // Pre-resolve the add template so the engine can clone it without a lookup.
                const summonTemplate = requireEnemyTemplate(floor.boss.summonAiId ?? 'grunt-bandit');
                bossActor.character.summonTemplate = publicTactics && !p.ascension
                    ? storyTowerEnemy(summonTemplate, floor) : summonTemplate;
                bossActor.character.summonCount = Math.max(1, Math.min(4, Number(floor.boss.summonCount ?? 2)));
            }
        }
        // Attach the boss's AI target-selection policy (absent → nearest-opponent, byte-identical).
        if (floor.boss.targetMode) bossActor.character.aiTargetMode = floor.boss.targetMode;
        // Attach the boss's recurring telegraphed strike config (absent → no strike).
        if (floor.boss.strike) bossActor.character.bossStrike = { ...floor.boss.strike };
        // A squad meets the boss's squad strike rotation (soak / channel) instead.
        sealSquadStrikes(bossActor, p.partySize ?? 1, floor.boss.squadStrikes);
        // Attach the phase-gate pillar count (absent → the arena never reshapes).
        if (floor.boss.phasePillars) bossActor.character.phasePillars = Math.max(1, Math.min(3, Math.floor(floor.boss.phasePillars)));
        // Attach the Aegis config (a one-time shield at each gate; absent → none).
        if (floor.boss.aegis) bossActor.character.aegis = { shieldPct: Math.max(1, Math.min(25, Math.floor(floor.boss.aegis.shieldPct))) };
        sealSquadBossArea(bossActor, p.partySize ?? 1, floor.boss.squadAreaJutsu);
        if ((p.partySize ?? 1) > 1 && floor.boss.squadAreaFirst) bossActor.character.aiAreaFirst = true;
        actors.push(bossActor);
    }

    if (floor.npc) {
        // The protected npc uses its authored tile (reserved above) or spawns on the SQUAD's side.
        const pos = npcTile !== undefined ? npcTile : spawnSquad();
        actors.push(templateActor('npc-0', 'npc', requireEnemyTemplate(floor.npc.aiId), pos));
    }

    if (p.gapClosingJutsu) {
        const enemies = [...actors, ...[...pendingEnemyWaves.values()].flat()].filter(actor => actor.side === 'enemy');
        for (const actor of enemies) {
            teachPveGapClosingJutsu(actor.character, p.gapClosingJutsu);
        }
        // A floor owns one finite pouch, including delayed waves. Giving every
        // actor a fresh pouch multiplies the authored encounter's pressure.
        distributePveAiItems(enemies, pveAiItemCharges(enemies[0]?.character ?? {}));
    }
    if (playerBodies) shareTowerBodyDamage([...actors, ...[...pendingEnemyWaves.values()].flat()], p.partySize, p.bodyHpPlayers ?? p.partySize);
    const session = createTowerSession({
        towerId: p.towerId ?? (p.ascension ? 'endless-spire' : 'celestial'),
        runId: p.runId,
        floor: floor.id,
        seed: p.seed,
        partySize: p.partySize,
        map,
        actors,
        objectiveKind: floor.objective,
        bossId,
        bossPhases,
        ascension: p.ascension,
        spireBossId: p.spireBossId,
        regenFlatCap: floor.boss?.regenFlatCap,
        now: p.now,
    });

    if (pendingEnemyWaves.size > 0) {
        session.pendingEnemyWaves = [...pendingEnemyWaves.entries()]
            .sort(([a], [b]) => a - b)
            .map(([round, waveActors]): TowerEnemyWave => ({ round, actors: waveActors }));
    }

    // Story's sealed four-player profile and all Spire runs retain full strength.
    // Legacy/custom floors without that profile keep their authored party scaling.
    // Version-two clan operations retain authored enemy strength. Missing
    // versions keep the deployed legacy discount, even after the rollout date.
    if (!p.ascension && p.clanBossRulesVersion !== 2) applyPartyScaling(session, floor);
    // An authored boss damage multiplier, on top of whatever scaling applied.
    const bossDamageScale = Number(floor.boss?.damageScale);
    const sealedBoss = session.phaseState.bossId ? session.actors.find(actor => actor.id === session.phaseState.bossId) : undefined;
    if (sealedBoss && Number.isFinite(bossDamageScale) && bossDamageScale > 0 && bossDamageScale !== 1) {
        sealedBoss.character.towerDmgScale = Number(sealedBoss.character.towerDmgScale ?? 1) * bossDamageScale;
    }
    // ...and an authored HP multiplier, before the boss forms read its max HP.
    const bossHpScale = Number(floor.boss?.hpScale);
    if (sealedBoss && Number.isFinite(bossHpScale) && bossHpScale > 0 && bossHpScale !== 1) {
        sealedBoss.maxHp = sealedBoss.hp = Math.max(1, Math.floor(sealedBoss.maxHp * bossHpScale));
    }
    if (publicTactics && useLargeEnvironment) initializeTowerTactics(session);
    if (p.embedFloor) session.encounterFloor = structuredClone(floor);
    // A milestone boss's transformation plan, frozen with the run (absent → none).
    sealTowerBossForms(session, floor.boss?.transformation, (aiId) => {
        const template = requireEnemyTemplate(aiId);
        return publicTactics && !p.ascension ? storyTowerEnemy(template, floor) : template;
    });
    return session;
}
