/*
 * Sector Wanderer roster — the ONE deterministic roll, shared by client and server.
 *
 * Every player standing in a sector at the same moment must see the SAME NPCs,
 * and the server must be able to re-derive that cast instead of trusting the
 * id/archetype/verb the client reports. So the roll is a pure function of
 * (sector, dayBucket) and NOTHING about the player: no content locks, no name
 * hashing. What a given player may DO with a wanderer (a gambler before the
 * codex, a beast with no pet) is gated at the interaction, not by changing who
 * is on the road — see `wandererVerbLockReason` in lib/wanderers.ts.
 *
 *   client: shinobij.client/src/lib/wanderers.ts re-exports everything here
 *   server: api/sector/_wanderer-encounter.ts + api/missions/_world-ai-fight.ts
 *
 * Keep this module dependency-free apart from shared/sector-geo and the shared
 * world clock (shared/world-phase, shared/world-clock) so both sides can import
 * it (the server compiles it under Node16 resolution, the client under Vite's
 * bundler resolution — plain ESM, no enums, no `.js` imports of anything
 * outside shared/).
 *
 * Night ninjas: after dark (shared/world-phase isWorldNight) some sectors gain
 * one extra wanderer in the reserved roster slot WANDERER_NIGHT_INDEX. Its id
 * has the normal natural shape, so every server authority above resolves it,
 * but WHO it is comes from a separate per-night roll, and it exists only while
 * the world is dark. The daytime cast is untouched by it.
 */
import { dutyNames, onDutyName } from "./road-duties.js";
import { sectorExits } from "./sector-links.js";
import { CINDERHOLD_SECTORS, MAX_WILD_SECTOR, isPlayableWildSector, sectorRewardTier } from "./sector-geo.js";
import { nearestInMask, sectorWalkMask, walkableInMask, type WalkMask } from "./sector-walk-mask.js";
import { isWorldNight } from "./world-phase.js";
import { WORLD_DAY_MS, WORLD_HOUR_MS } from "./world-clock.js";
import { ordinaryPveHash, ordinaryPveLevel, rollOrdinaryPveEncounter, type OrdinaryPveEncounter } from './ordinary-pve-encounter.js';

export type WandererVerb =
    | "attack" | "gift" | "gamble" | "petDuel" | "quest"
    | "merchant" | "medic" | "patrol" | "tracker" | "courier" | "bountyHunter"
    | "legacyQuest"
    /** The tracker waiting further along a trail the player is following
     *  (shared/tracker-trail.ts). Synthesized per player, never rolled. */
    | "trackerTrail"
    /** Passive: visible and greets when you walk up, but offers NO action. Used for
     *  a Contract Hunter seen by a bystander — it is hunting someone ELSE. */
    | "watch"
    /** An angler at a fishing shoal: reads the water for you. Talk only, no reward. */
    | "angler"
    /** A rival miner working a seam: you may contest it (an optional fight). */
    | "contest";
export type WandererMovement = "stationary" | "patrol" | "pursue";
export type WandererArchetypeId =
    | "bandit" | "gambler" | "pilgrim" | "beast" | "sage"
    | "merchant" | "medic" | "patrol" | "tracker" | "courier" | "bountyHunter"
    | "wanderingSage"
    // Night-only hostile ninja. Weight 0: never in the daytime roll; it comes
    // from rollNightWanderer below, in the reserved night slot.
    | "nightblade"
    // Weight-0 actors with their own spawn rules (shared/wanderer-extra-slots.ts
    // and shared/road-nemesis.ts): a creature that crawls out of the rift you
    // are sealed for, the angler and the rival miner at resource nodes, and
    // Kagero, the road rival who hunts players that lose on the road.
    | "riftspawn" | "angler" | "rivalMiner" | "nemesis"
    // The eight Legacy Emissaries (lib/legacy-emissaries.ts) — weight-0 like the
    // Sage: never rolled into the natural cast, synthed per window.
    | "storm-caller-ryn" | "veil-mother-suzu" | "iron-pilgrim-daigo" | "blade-keeper-hana"
    | "duel-broker-kesshi" | "hollow-warden" | "lantern-warden-mei" | "mapless-ojii";

export interface Wanderer {
    /** stable within (sector, dayBucket) */
    id: string;
    name: string;
    archetype: WandererArchetypeId;
    verb: WandererVerb;
    /** banded to the sector; drives the AI tier when an attacker engages */
    level: number;
    /** 0..143 grid tile the wanderer starts on */
    homeTile: number;
    /** patrol route (includes home); the wanderer ambles between these */
    waypoints: number[];
    /** Explicit floor behavior. Stationary actors loiter around their home and
     *  wait to be approached; patrol actors roam their route; pursuers close on
     *  the player. */
    movement?: WandererMovement;
    /** the line shown when you meet a non-attacker (and as a bandit's opener) */
    greeting: string;
    /** Accent colour in the wanderer dialogue. */
    tellTint: string;
    /** which face from the existing NPC art pool to wear (mapped in the component) */
    avatarKey: WandererArchetypeId;
    /** Optional exact portrait override for authored/story NPCs. */
    avatarImage?: string;
    /** Optional board figure of its own (a file in public/world-figures/v1), for an event's actor. The portrait still comes from `avatarKey`. */
    figure?: string;
    /** Presentation for the wild species selected for this player's pet duel. */
    roadBeastArt?: { speciesId: string; pose: string; atlas: string | null; /** Draw larger than a normal road beast (1 = normal). */ scale?: number };
    /** Optional synthetic metadata for chained encounters. */
    targetName?: string;
    bountyAmount?: number;
    originSector?: number;
    targetSector?: number;
    expiresAt?: number;
    factionVillage?: string;
    /** A road patrol's standing toward the viewer, from the village that holds
     *  the sector (shared/village-patrol.ts). Absent on an unclaimed road. */
    patrolStance?: "home" | "rival" | "rivalWar";
}

/** After five road victories, the next bandit opens a four-fight ambush. */
export function banditAmbushReady(robberStreak: unknown): boolean {
    const wins = Number(robberStreak);
    return Number.isFinite(wins) && wins >= 5;
}

/** Per-player combat preview of an already rolled road NPC. Identity and
 * appearance remain the shared roster's; only the ordinary combat band is
 * relative to this player's progression. Rivals, rift quests and patrols have
 * their own explicit adapters and never enter the ordinary distribution. */
export function ordinaryWandererEncounter(wanderer: Wanderer, playerLevel: number, sector: number,
    reward?: { xp: number; ryo: number; trait?: string | null }): OrdinaryPveEncounter | null {
    if (wanderer.archetype !== 'bandit' && wanderer.archetype !== 'nightblade' && wanderer.archetype !== 'rivalMiner') return null;
    const encounter = rollOrdinaryPveEncounter({
        sourceId: wanderer.id, playerLevel, sector,
        displayName: wanderer.name,
        archetype: wanderer.archetype === 'nightblade' ? 'assassin' : wanderer.archetype === 'rivalMiner' ? 'defender' : undefined,
        portraitKey: wanderer.archetype === 'bandit' ? undefined : wanderer.avatarKey,
        portraitImage: wanderer.avatarImage,
        reward,
    });
    // Night ninjas are an authored stronger road source, not world bosses.
    // Both preview and server start use this function, so the stronger tier
    // and its real regional level are visible before fighting. Early roads
    // and novices retain the original protected distribution.
    if (wanderer.archetype !== 'nightblade' || encounter.level <= 35) return encounter;
    const difficulty = encounter.difficulty === 'weaker' ? 'standard'
        : encounter.difficulty === 'standard' ? 'dangerous' : 'elite';
    return { ...encounter, difficulty,
        level: ordinaryPveLevel(playerLevel, sector, difficulty, ordinaryPveHash(`${wanderer.id}:level`) / 0x100000000),
        id: `${encounter.id}-night-${difficulty}`,
    };
}

export const WANDERER_GRID = 12;
const GRID = WANDERER_GRID;

export interface WandererArchetypeMeta {
    verb: WandererVerb;
    weight: number;
    tellTint: string;
    names: string[];
    greetings: string[];
}

// The Phase-1 cast. Voices mirror docs/sector-wanderers-content.md.
export const WANDERER_ARCHETYPES: Record<WandererArchetypeId, WandererArchetypeMeta> = {
    bandit: {
        // 2026-07 clutter pass: 0.30 → 0.24. The bandit is the only archetype that
        // WALKS AT YOU and forces a Fight/Flee choice, so it sets how intrusive the
        // road feels — it was ~2× the support cast. Knock-on: the robberStreak
        // ambush gauntlet (5 fends → gang) now triggers proportionally less often.
        // 2026-10 owner pass: 0.24 → 0.197, which puts a bandit in 5.0% of wild
        // sectors per 6h window (was ~5.9%), given the count thresholds below.
        verb: "attack",
        weight: 0.197,
        tellTint: "#ff6b5a",
        names: [],
        greetings: [
            "This stretch of road is mine. Pay the toll or bleed.",
            "Five hundred ryo and you can pass. Refuse, and we fight.",
            "Wrong road to walk alone.",
            "Far from home. That makes this easy.",
            "The toll is 500 ryo. Pay up, or draw your weapon.",
        ],
    },
    gambler: {
        verb: "gamble",
        weight: 0.18,
        tellTint: "#ffd24a",
        names: [],
        greetings: [
            "Care for a Chronicle Showdown, friend? I have a deck ready.",
            "May the better liar win. I'm a very good liar.",
            "Fresh Chronicle deck, and nobody on this road brave enough to sit down. You look brave.",
            "One Chronicle Showdown. Show me what you can do with that deck.",
        ],
    },
    pilgrim: {
        verb: "gift",
        weight: 0.18,
        tellTint: "#7be0a3",
        names: [],
        greetings: [
            "Rest a moment, traveler. The road is long.",
            "Here, take something for the road. My pack's too heavy already.",
            "Sit, sit. Well, don't sit. You're in a hurry, I can tell. Take this anyway.",
            "Take it, take it. An old man needs a lighter pack more than he needs ryo.",
        ],
    },
    beast: {
        verb: "petDuel",
        weight: 0.16,
        tellTint: "#9bf0a6",
        // Species-neutral on purpose. The species is per player: the beast
        // locks onto one of your pets and becomes a wild pet of its rarity, and
        // "Beast" is swapped for that species on the map and in the fight
        // (shared/wanderer-beast.ts). These names used to promise an Oni-Hound
        // or an Emberlynx the fight never fielded.
        names: ["Wild Beast", "Stray Beast", "Feral Beast", "Rogue Beast", "Lone Beast"],
        greetings: [
            "A wild beast bars your path, hackles raised.",
            "It locks eyes with your pet. It wants a fight.",
            "The creature snarls, daring your beast to step up.",
        ],
    },
    sage: {
        verb: "quest",
        weight: 0.16,
        tellTint: "#8fd0ff",
        names: [],
        greetings: [
            "These roads aren't safe, traveler. Lend your blade to a task?",
            "You look capable, and I'm past pretending I can handle this myself. A task, for fair pay?",
            "I've been waiting all day for someone who doesn't walk like a victim. Got a moment?",
        ],
    },
    merchant: {
        verb: "merchant",
        weight: 0.15,
        tellTint: "#fbbf24",
        names: [],
        greetings: [
            "Bone charms for sale, friend. Useful things to carry on a long road.",
            "Looking for bone charms? I trade them for ryo. Keep that blade down, though.",
            "I sell bone charms. The mule stays with me. People keep asking about the mule.",
        ],
    },
    medic: {
        verb: "medic",
        weight: 0.14,
        tellTint: "#67e8f9",
        names: [],
        greetings: [
            "You look like the road has been chewing on you.",
            "For a fee, I can restore your HP, chakra, and stamina. Need treatment?",
            "I don't ask who hit first. I patch whoever's bleeding.",
        ],
    },
    patrol: {
        verb: "patrol",
        weight: 0.14,
        tellTint: "#93c5fd",
        names: [],
        greetings: [
            "State your village and your business.",
            "These roads are watched. Move along and we've got no quarrel.",
            "Patrol coming through. Seen anything on the road we should hear about?",
        ],
    },
    tracker: {
        verb: "tracker",
        weight: 0.14,
        tellTint: "#a7f3d0",
        names: [],
        greetings: [
            "Fresh tracks cross this dirt. Something bold is nearby.",
            "Something big crossed here before dawn, dragging a paw. Want to follow its tracks? You don't need a pet of your own.",
            "I can help you track a wild beast, or give you a package to deliver for pay.",
        ],
    },
    courier: {
        verb: "courier",
        weight: 0,
        tellTint: "#fde68a",
        names: ["Road Courier"],
        greetings: [
            "There you are. Hand me the package and I'll pay you for the delivery.",
        ],
    },
    bountyHunter: {
        verb: "bountyHunter",
        weight: 0,
        tellTint: "#f87171",
        names: ["Contract Hunter"],
        greetings: [
            "Your face matches the bounty slip.",
        ],
    },
    // The Wandering Sage has a stable home tile in each sector.
    // weight 0 = never rolled into the natural cast; spawned server-side only,
    // per-player, when a Legacy offer is waiting (api/legacy/sage.ts).
    wanderingSage: {
        verb: "quest",
        weight: 0,
        tellTint: "#c084fc",
        names: ["The Wandering Sage"],
        greetings: [
            "I've spoken with three people who saw your work. We should compare notes.",
        ],
    },
    // Night ninjas. Weight 0 keeps them out of the daytime roll; they appear
    // only after dark, one at most per sector, via rollNightWanderer. They
    // fight like a road bandit (kind 'wanderer', verb 'attack').
    nightblade: {
        verb: "attack",
        weight: 0,
        tellTint: "#a78bfa",
        names: [],
        greetings: [
            "I saw you moving along the road. You should have stayed in the village.",
            "The patrol has gone past. Now it's just you and me.",
            "I've followed you since the moon came up. Turn around.",
            "The day belongs to the villages. The night is mine.",
            "Draw your weapon. Let's see how well you fight in the dark.",
        ],
    },
    // Something the rift you carry a seal for let loose. It stands only in that
    // rift's target sector, and only for the player who holds the seal.
    riftspawn: {
        verb: "attack",
        weight: 0,
        tellTint: "#8b5cf6",
        names: ["Rift-Touched Stalker", "Hollow Crawler", "Seam-Born Husk", "Gatebleed Prowler"],
        greetings: [
            "It drops out of a crack in the air, still smoking from the rift.",
            "The air tears open behind you, and something hungry climbs through.",
            "It sniffs at the seal you carry and starts toward you.",
        ],
    },
    // An angler working a shoal. Talk only: she reads the water for you.
    angler: {
        verb: "angler",
        weight: 0,
        tellTint: "#38bdf8",
        names: [],
        greetings: [
            "Quiet feet, please. They can hear you through the bank.",
            "Looking for a place to fish? I can point out the shoals nearby.",
            "Have a seat. Tell me how much fishing you've done, and I'll suggest a shoal.",
        ],
    },
    // A rival miner working a seam. You may contest the seam with him.
    rivalMiner: {
        verb: "contest",
        weight: 0,
        tellTint: "#d97706",
        names: [],
        greetings: [
            "Been digging here all morning. Come to work, or to challenge me?",
            "Mind the loose stone. If you want a fight, ask for one.",
            "Think you're stronger than me? Put down your pick and prove it.",
        ],
    },
    // Kagero, the one road rival (shared/road-nemesis.ts holds his voice).
    nemesis: {
        verb: "attack",
        weight: 0,
        tellTint: "#ef4444",
        names: ["Kagero"],
        greetings: ["You again. I heard you lost on the road."],
    },
    // The eight Legacy Emissaries. All weight 0: like the Sage they are synthed
    // per window (lib/legacy-emissaries.ts rollEmissarySpawn), never rolled into
    // the natural cast — these entries exist to satisfy the archetype record;
    // the synth supplies the real voice/tint from EMISSARY_DEFS.
    "storm-caller-ryn":   { verb: "legacyQuest", weight: 0, tellTint: "#60a5fa", names: ["Storm-Caller Ryn"],   greetings: ["You picked a bad day for this road. That sky looks like trouble."] },
    "veil-mother-suzu":   { verb: "legacyQuest", weight: 0, tellTint: "#c084fc", names: ["Veil-Mother Suzu"],   greetings: ["Don't mind the moths."] },
    "iron-pilgrim-daigo": { verb: "legacyQuest", weight: 0, tellTint: "#f59e0b", names: ["Iron Disciple Daigo"], greetings: ["Each bead marks a fight I won without a weapon."] },
    "blade-keeper-hana":  { verb: "legacyQuest", weight: 0, tellTint: "#e2e8f0", names: ["Blade-Keeper Hana"],  greetings: ["Do not touch the hilts without asking."] },
    "duel-broker-kesshi": { verb: "legacyQuest", weight: 0, tellTint: "#f87171", names: ["Duel-Broker Kesshi"], greetings: ["Everything's a wager, friend."] },
    "hollow-warden":      { verb: "legacyQuest", weight: 0, tellTint: "#4ade80", names: ["The Hollow Warden"],  greetings: ["The lower vents carry voices. Speak softly."] },
    "lantern-warden-mei": { verb: "legacyQuest", weight: 0, tellTint: "#fbbf24", names: ["Lantern-Warden Mei"], greetings: ["Shield in one hand, lantern in the other."] },
    "mapless-ojii":       { verb: "legacyQuest", weight: 0, tellTint: "#7be0a3", names: ["Mapless Ojii"],       greetings: ["The north flood moved the road again. Give me a minute."] },
};

const ARCHETYPE_IDS = Object.keys(WANDERER_ARCHETYPES) as WandererArchetypeId[];
// Keep the shipped archetype catalog a pure literal. Each road crew owns its
// name list so the server verification and the displayed post stay in sync.
for (const role of ARCHETYPE_IDS) {
    if (!WANDERER_ARCHETYPES[role].names.length) WANDERER_ARCHETYPES[role].names = dutyNames(role);
}

/** Natural-road movement is authored by role instead of inferred from the verb.
 *  Service NPCs loiter near a recognizable spot; field actors keep the road alive;
 *  every hostile (bandits by day, night ninjas after dark) hunts the player and
 *  stops them with Fight/Flee (owner, 2026-10-09). */
export function naturalWandererMovement(archetype: WandererArchetypeId): WandererMovement {
    if (archetype === "bandit" || archetype === "nightblade" || archetype === "riftspawn" || archetype === "nemesis") return "pursue";
    if (archetype === "beast" || archetype === "patrol" || archetype === "tracker") return "patrol";
    return "stationary";
}

// ── Clock ────────────────────────────────────────────────────────────────────
export const WANDERER_BUCKET_MS = 6 * 60 * 60 * 1000;

/** Roster refreshes every 6h so a sector's cast changes a few times a day.
 *  Takes epoch MILLISECONDS — callers on the client should pass `serverNow()`
 *  so a skewed device never rolls a window the server refuses. */
export function wandererDayBucketFromMs(nowMs: number): number {
    return Math.floor(nowMs / WANDERER_BUCKET_MS);
}

// ── deterministic RNG (mulberry32 over an FNV-1a seed) ───────────────────────
export function wandererSeedFrom(sector: number, dayBucket: number): number {
    let h = 2166136261 >>> 0;
    for (const n of [sector | 0, dayBucket | 0]) {
        h ^= n & 0xff;        h = Math.imul(h, 16777619);
        h ^= (n >>> 8) & 0xff; h = Math.imul(h, 16777619);
        h ^= (n >>> 16) & 0xff; h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** FNV-1a over a string key → 32-bit seed. */
export function wandererHash32(key: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

export function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Deterministic presence gate for the "the road finds you" quest-giver NPCs
 * (story road events, rift givers): instead of following you into EVERY sector
 * until dealt with — which reads as wallpaper — the NPC is present in roughly
 * `chance` of sectors per 6h window. Same key → same answer, so nothing
 * flickers; the blocked sectors reshuffle when the window rolls over. Callers
 * key by (feature, npc/quest id, sector, dayBucket) — NEVER by player, so
 * everyone in the sector agrees on who is standing there.
 */
export function wandererPresenceGate(key: string, chance: number): boolean {
    return mulberry32(wandererHash32(key))() < chance;
}

/** Weighted draw over the natural cast (weight > 0). Consumes exactly one rng
 *  value. */
function pickWeightedArchetype(r: number): WandererArchetypeId {
    const pool = ARCHETYPE_IDS.filter((id) => WANDERER_ARCHETYPES[id].weight > 0);
    const total = pool.reduce((s, id) => s + WANDERER_ARCHETYPES[id].weight, 0);
    let x = r * total;
    for (const id of pool) {
        x -= WANDERER_ARCHETYPES[id].weight;
        if (x <= 0) return id;
    }
    return pool[pool.length - 1];
}

// Keep wanderers in the interior of the 12×12 board (away from the corners/edges
// where the UI chrome and the player's spawn tend to sit).
export function interiorTile(rng: () => number): number {
    const col = 2 + Math.floor(rng() * 8); // 2..9
    const row = 2 + Math.floor(rng() * 8); // 2..9
    return row * GRID + col;
}

export function nearbyTile(tile: number, rng: () => number): number {
    const col = tile % GRID;
    const row = Math.floor(tile / GRID);
    const nc = Math.max(1, Math.min(10, col + (Math.floor(rng() * 5) - 2)));
    const nr = Math.max(1, Math.min(10, row + (Math.floor(rng() * 5) - 2)));
    return nr * GRID + nc;
}

/** Banded to the sector so an attacker scales to where the player is. */
export function wandererLevelFor(sector: number, rng: () => number): number {
    const base = 6 + sectorRewardTier(sector) * 1.4;
    const jitter = Math.floor(rng() * 7) - 3; // ±3
    return Math.max(3, Math.min(95, Math.round(base + jitter)));
}

// Spawn rarity — a wanderer is an OCCASIONAL encounter, not a fixture. Roughly
// half of wild sectors are empty in a given 6h window; most of the rest have one;
// a pair is uncommon. Tune these two thresholds to taste (raise EMPTY_CHANCE for
// rarer, lower for busier). 2026-07 balance pass: 0.6/0.92 → 0.52/0.88 so the
// flattened archetype weights above actually get room to show their whole cast.
const WANDERER_EMPTY_CHANCE = 0.65;  // ~65% of sectors: nobody this window
// 2026-09 density pass: pairs are now an exceptional 2% tail. Together these
// thresholds lower the natural average from 0.55 to 0.37 actors per sector.
const WANDERER_SINGLE_CHANCE = 0.98; // 0.65–0.98 → one; 0.98–1.0 → two
export function wandererCount(roll: number): 0 | 1 | 2 {
    if (roll < WANDERER_EMPTY_CHANCE) return 0;
    if (roll < WANDERER_SINGLE_CHANCE) return 1;
    return 2;
}
/** Highest roster index a natural wanderer id may carry. */
export const WANDERER_MAX_INDEX = 1;

/**
 * The deterministic roster for a sector at a given 6h bucket. Same inputs →
 * identical roster, for EVERY player and for the server, so nothing flickers
 * and the server re-derives the exact cast before paying anything out.
 */
function rollRawWanderers(sector: number, dayBucket: number): Wanderer[] {
    if (!isPlayableWildSector(sector)) return [];
    const rng = mulberry32(wandererSeedFrom(sector, dayBucket));
    const count = wandererCount(rng());
    const used = new Set<number>();
    const out: Wanderer[] = [];
    // Cinderhold's land (67-74) holds no bandits, traders or travellers: only the
    // volcano's beasts roam it (owner plan, 2026-11-08). The draw is still made so
    // the rest of the roll stays identical in shape.
    const beastsOnly = CINDERHOLD_SECTORS.includes(sector);

    for (let i = 0; i < count; i++) {
        const drawn = pickWeightedArchetype(rng());
        const archetype: WandererArchetypeId = beastsOnly ? 'beast' : drawn;
        const meta = WANDERER_ARCHETYPES[archetype];
        const movement = naturalWandererMovement(archetype);

        let home = interiorTile(rng);
        let guard = 0;
        while (used.has(home) && guard++ < 8) home = interiorTile(rng);
        used.add(home);

        const waypoints = [home];
        const legs = 2 + Math.floor(rng() * 2); // 2..3 extra stops
        for (let w = 0; w < legs; w++) waypoints.push(nearbyTile(home, rng));

        out.push({
            id: `w-${sector}-${dayBucket}-${i}`,
            // Consume the original name draw so level, greeting and the next slot stay stable.
            name: onDutyName(archetype, sector, dayBucket, meta.names[Math.floor(rng() * meta.names.length)], out),
            archetype,
            verb: meta.verb,
            level: wandererLevelFor(sector, rng),
            homeTile: home,
            waypoints: movement === "stationary" ? [home] : Array.from(new Set(waypoints)),
            movement,
            greeting: meta.greetings[Math.floor(rng() * meta.greetings.length)],
            tellTint: meta.tellTint,
            avatarKey: archetype,
        });
    }
    return out;
}

// ── Night ninjas ─────────────────────────────────────────────────────────────
/** The roster slot a night ninja occupies. The daytime roll only ever fills
 *  0..WANDERER_MAX_INDEX, so the two never collide. */
export const WANDERER_NIGHT_INDEX = WANDERER_MAX_INDEX + 1;
/** Share of playable wild sectors that hold a night ninja on a given night.
 *  Tune for density; it is independent of the daytime thresholds above.
 *  2026-10 owner pass: 0.22 → 0.05, to match the bandit's 5% per sector. */
export const NIGHT_WANDERER_CHANCE = 0.05;
/** The server still honours a night ninja this long after dawn, so a fight
 *  started in the last seconds of night (or on a slightly slow clock) is not
 *  refused. The client stops showing it at dawn exactly. */
export const NIGHT_WANDERER_GRACE_MS = 60_000;
/** The roster slot of the angler or rival miner at a resource node
 *  (shared/wanderer-extra-slots.ts). World-deterministic like the night slot. */
export const WANDERER_TRADE_INDEX = WANDERER_NIGHT_INDEX + 1;
/** The roster slot of a rift-touched creature. Per player: it stands only in
 *  the target sector of the rift that player holds a seal for. */
export const WANDERER_RIFT_INDEX = WANDERER_TRADE_INDEX + 1;
/** Highest roster index any natural wanderer id may carry. */
export const WANDERER_LAST_INDEX = WANDERER_RIFT_INDEX;

/** Which night it is (one per world day, counted from the epoch), or null in
 *  daylight. A night runs 20:00 → 05:00 in-world, across the day boundary, so
 *  the count is shifted by the four hours before midnight. */
export function worldNightIndexFromMs(nowMs: number): number | null {
    if (!isWorldNight(nowMs)) return null;
    return Math.floor((nowMs + 4 * WORLD_HOUR_MS) / WORLD_DAY_MS);
}

/**
 * The night ninja in `sector` on night `nightIndex`, or null. Deterministic
 * from (sector, nightIndex, dayBucket), so every player sees the same one.
 * The six-hour window is part of the seed on purpose: every third night the
 * window rolls over at in-world midnight, and the id (which carries the
 * bucket) changes with it. Seeding on the window too makes that a FRESH
 * ninja, exactly as the daytime cast reshuffles, instead of the same ninja
 * returning under a new id with its cooldown forgotten.
 */
export function rollWanderers(sector: number, dayBucket: number): Wanderer[] {
    const occupied = new Set<number>();
    return rollRawWanderers(sector, dayBucket).map(w => {
        const placed = placeWanderer(w, sector, occupied);
        occupied.add(placed.homeTile);
        return placed;
    });
}

export function placeWanderer(w: Wanderer, sector: number, occupied?: ReadonlySet<number>): Wanderer {
    const mask = sectorWalkMask(sector);
    const homeTile = snapIntoMask(mask, w.homeTile, occupied);
    return { ...w, homeTile,
        waypoints: Array.from(new Set(w.waypoints.map(tile => tile === w.homeTile ? homeTile : snapIntoMask(mask, tile)))) };
}

/** A tile already open stays where it is, so an authored post on the edge keeps
 *  its spot. One that must move steps to the nearest open tile off the board's
 *  outer ring, and onto the ring only when the interior has none. A gate village
 *  fills half its sector, so the nearest open tile to a stop inside its walls is
 *  often the road along the board's edge. */
function snapIntoMask(mask: WalkMask | undefined, tile: number, occupied?: ReadonlySet<number>): number {
    if (!mask || (walkableInMask(mask, tile) && !occupied?.has(tile))) return nearestInMask(mask, tile, occupied);
    const inner = mask.map((line, row) => row === 0 || row === GRID - 1 ? "#".repeat(GRID) : `#${line.slice(1, GRID - 1)}#`);
    const snapped = nearestInMask(inner, tile, occupied);
    return walkableInMask(inner, snapped) && !occupied?.has(snapped) ? snapped : nearestInMask(mask, tile, occupied);
}

function rollRawNightWanderer(sector: number, nightIndex: number, dayBucket: number): Wanderer | null {
    // No night ninja hunts Cinderhold's land either.
    if (!isPlayableWildSector(sector) || CINDERHOLD_SECTORS.includes(sector) || !Number.isSafeInteger(nightIndex)) return null;
    const rng = mulberry32(wandererHash32(`night:${sector}:${nightIndex}:${dayBucket}`));
    if (rng() >= NIGHT_WANDERER_CHANCE) return null;
    const meta = WANDERER_ARCHETYPES.nightblade;
    // Collision retries consume RNG. Keep the original coordinates for this roll;
    // snapping happens only after every identity/reward-related draw is finished.
    const taken = new Set(rollRawWanderers(sector, dayBucket).map((w) => w.homeTile));
    let home = interiorTile(rng);
    let guard = 0;
    while (taken.has(home) && guard++ < 8) home = interiorTile(rng);
    const waypoints = [home];
    const legs = 2 + Math.floor(rng() * 2);
    for (let w = 0; w < legs; w++) waypoints.push(nearbyTile(home, rng));
    return {
        id: `w-${sector}-${dayBucket}-${WANDERER_NIGHT_INDEX}`,
        name: onDutyName("nightblade", sector, dayBucket, meta.names[Math.floor(rng() * meta.names.length)]),
        archetype: "nightblade",
        verb: meta.verb,
        level: wandererLevelFor(sector, rng),
        homeTile: home,
        waypoints: Array.from(new Set(waypoints)),
        movement: naturalWandererMovement("nightblade"),
        greeting: meta.greetings[Math.floor(rng() * meta.greetings.length)],
        tellTint: meta.tellTint,
        avatarKey: "nightblade",
    };
}

/** The night ninja standing in `sector` at `nowMs`, or null (daylight, or no
 *  ninja in this sector tonight). Strict: gone at dawn. */
export function rollNightWanderer(sector: number, nightIndex: number, dayBucket: number): Wanderer | null {
    const w = rollRawNightWanderer(sector, nightIndex, dayBucket);
    if (!w) return null;
    const occupied = new Set(rollWanderers(sector, dayBucket).map(day => day.homeTile));
    return placeWanderer(w, sector, occupied);
}

export function nightWandererAt(sector: number, dayBucket: number, nowMs: number): Wanderer | null {
    const night = worldNightIndexFromMs(nowMs);
    return night === null ? null : rollNightWanderer(sector, night, dayBucket);
}

/** The full natural cast of a sector at an instant: the daytime roll, plus a
 *  night ninja after dark. */
export function wandererCastAt(sector: number, dayBucket: number, nowMs: number): Wanderer[] {
    const cast = rollWanderers(sector, dayBucket);
    const night = nightWandererAt(sector, dayBucket, nowMs);
    return night ? [...cast, night] : cast;
}

/** The wanderer in one roster slot at an instant (either kind), or null. */
export function wandererForSlot(sector: number, dayBucket: number, index: number, nowMs: number): Wanderer | null {
    if (index === WANDERER_NIGHT_INDEX) return nightWandererAt(sector, dayBucket, nowMs);
    return rollWanderers(sector, dayBucket)[index] ?? null;
}

// ── Ids + relocation ─────────────────────────────────────────────────────────
export const WANDERER_SECTOR_COUNT = MAX_WILD_SECTOR;

/** Parse the home sector + window bucket + roster index out of a wanderer id
 *  (`w-<sector>-<dayBucket>-<index>`). Returns null for ids that aren't real
 *  wanderers (e.g. server-synthesised `merc-…` NPCs), which therefore never
 *  relocate. */
export function parseWandererId(id: string): { sector: number; dayBucket: number; index: number } | null {
    const m = /^w-(\d+)-(\d+)-(\d+)$/.exec(String(id ?? ""));
    if (!m) return null;
    return { sector: Number(m[1]), dayBucket: Number(m[2]), index: Number(m[3]) };
}

/**
 * Server-side authority: the wanderer an id names, IF AND ONLY IF the id is a
 * well-formed natural id for the CURRENT window and the shared roll actually
 * places someone at that roster index. Anything else — a forged sector, a stale
 * or future bucket, an index past the rolled count — resolves to null, so a
 * caller can never be paid for an NPC the world does not contain right now.
 */
export function resolveWandererById(id: string, nowMs: number): Wanderer | null {
    const parsed = parseWandererId(id);
    if (!parsed
        || !Number.isSafeInteger(parsed.sector) || !isPlayableWildSector(parsed.sector)
        || !Number.isSafeInteger(parsed.dayBucket) || parsed.dayBucket < 0
        || !Number.isSafeInteger(parsed.index) || parsed.index < 0 || parsed.index > WANDERER_NIGHT_INDEX
        || parsed.dayBucket !== wandererDayBucketFromMs(nowMs)) return null;
    if (parsed.index === WANDERER_NIGHT_INDEX) {
        // A night ninja exists only after dark, with a short grace past dawn.
        return nightWandererAt(parsed.sector, parsed.dayBucket, nowMs)
            ?? nightWandererAt(parsed.sector, parsed.dayBucket, nowMs - NIGHT_WANDERER_GRACE_MS);
    }
    return rollWanderers(parsed.sector, parsed.dayBucket)[parsed.index] ?? null;
}

/** The sector a wanderer wanders off to after being dealt with — deterministic
 *  from (id, the sector it was just found in) and always a DIFFERENT sector, so a
 *  repeat encounter nudges it somewhere new instead of back where it started. */
export function wandererRelocationSector(id: string, fromSector: number, maxSector: number = WANDERER_SECTOR_COUNT): number {
    const max = Math.max(2, Math.min(MAX_WILD_SECTOR, Math.floor(Number(maxSector) || WANDERER_SECTOR_COUNT)));
    const h = wandererHash32(`${id}#${fromSector}`);
    // A worker takes one open road. The closed garrison keeps its own cast.
    const local = sectorExits(fromSector).map(exit => exit.destinationSector).filter(next =>
        next <= max && isPlayableWildSector(next) && CINDERHOLD_SECTORS.includes(next) === CINDERHOLD_SECTORS.includes(fromSector));
    if (local.length) return local[h % local.length];
    // Legacy and bounded simulations can have no playable neighboring road.
    const span = max - 1;
    let dest = 1 + (h % span);              // 1..max-1
    if (dest >= fromSector) dest += 1;      // skip `fromSector` → 1..max minus it
    dest = Math.max(1, Math.min(max, dest));
    while (!isPlayableWildSector(dest) || dest === fromSector) dest = (dest % max) + 1;
    return dest;
}

/** Re-home a wanderer into `sector` at a deterministic interior tile + patrol, so a
 *  visiting wanderer holds still in its new sector instead of jumping around. */
export function relocateWandererInto(w: Wanderer, sector: number): Wanderer {
    const rng = mulberry32(wandererHash32(`${w.id}@${sector}`));
    const home = interiorTile(rng);
    const waypoints = [home];
    const legs = 2 + Math.floor(rng() * 2);
    for (let i = 0; i < legs; i++) waypoints.push(nearbyTile(home, rng));
    return placeWanderer({ ...w, homeTile: home, waypoints: Array.from(new Set(waypoints)) }, sector);
}
