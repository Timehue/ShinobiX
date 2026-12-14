/*
 * Village War Map — the sector-war contest model (pure). §17.2 / §17.6
 *
 * A sector war is a fixed **72-hour scored war** for ONE sector, separate from
 * the all-out village war (api/world-state.ts). The attacking Kage declares (WR
 * cost), and for the next 72 hours every resolved battle of the sector's
 * win-condition adds ROLE-WEIGHTED KILL POINTS to the winner's side — the tally
 * counts UP, unlike the village war's count-down HP. When the window closes, the
 * higher tally takes the sector: attacker ahead → the sector flips; defender
 * ahead OR TIED → the defence holds (holding ground must beat matching it).
 *
 * This replaced the Control-HP count-down siege (2026-08-06, owner decision).
 * The scheduled window is what fixes the old model's real flaw at a small
 * population: a continuous siege could open at 3am against nobody, needed
 * garrison/expiry/idle machinery to stay playable, and could resolve before the
 * defence ever logged in. A 72h window everyone can see turns a war into an
 * event both villages can actually show up to.
 *
 * Persistent ownership is `world:territory:<sector>.ownerVillage` (the field
 * map-control and the WR faucet read); the flip happens at SETTLEMENT
 * (api/_sector-war-settle.ts), never mid-war.
 *
 * This module is the pure heart: the session shape, its normalizer, the scoring
 * transform a resolved battle applies, and settlement. IO-free.
 */

import { isDeepStrictEqual } from 'node:util';
import { infiltrationAt, type Infiltration } from '../shared/stronghold-siege.js';
import { TERRAINS, WIN_CONDITIONS, type Terrain, type WinCondition } from './_war-state.js';
import { GARRISON_POINTS_CAP_FED, unfedStructureMultiplier, utcDay } from './_village-stores.js';
import { SECTOR_WAR_WR, discountedWrCost } from './_war-economy.js';
import { homeVillageForSector, isSectorWarVillage, isWarSector, isProtectedWarSector } from './_war-map-sectors.js';
import { MAX_WILD_SECTOR } from '../shared/sector-geo.js';
import { PVP_TERMINAL_REPLAY_TTL, SESSION_TTL } from './combat-core/constants.js';
import {
    warDeclarationFundingMarkerFromRow,
    type WarDeclarationFundingMarker,
} from './_war-declaration-funding.js';

/** How long a sector war runs. Fixed and visible to both sides from declare. */
export const SECTOR_WAR_DURATION_MS = 72 * 60 * 60 * 1000;

export interface SectorWarSession {
    infiltration?: Infiltration;
    /** stable id: `<sector>:<attackerSlug>-vs-<defenderSlug>` */
    id: string;
    sector: number;
    attackerVillage: string;
    defenderVillage: string;
    /** the defender's chosen contest type for this sector */
    winCondition: WinCondition;
    /** The defender's terrain for this sector (its +10% home-ground school
     *  buff), sealed at declaration like the win-condition, so every battle of
     *  this war fights on it and a mid-war change cannot move it. A war declared
     *  before it was sealed has none and reads the defender's current setting. */
    terrain?: Terrain;
    /** Kill-point tallies. Count UP; compared at settlement. */
    attackerPoints: number;
    defenderPoints: number;
    startedAt: number;
    /** startedAt + SECTOR_WAR_DURATION_MS — battles after this score nothing. */
    endsAt: number;
    updatedAt: number;
    /** Monotonic per contest identity. Keeps permanent debit receipts distinct
     * across re-sieges after an earlier record's cooldown has elapsed. */
    declarationGeneration?: number;
    /** Server-owned row-first declaration funding state. Rows carrying this
     * field are not playable until its strict marker is `active`. */
    declarationFunding?: WarDeclarationFundingMarker;
    /** true once SETTLEMENT awarded the sector to the attacker. */
    flipped: boolean;
    /** Set when the war ended WITHOUT a flip — the defender held (or the attacker
     *  conceded). Once set the contest is inert. */
    expiredAt?: number;
    expiredReason?: SectorWarExpiryReason;
    /** When a LIVE-player battle last resolved. Drives the garrison fallback:
     *  distinct from `updatedAt`, which AI battles refresh too. */
    lastLiveBattleAt?: number;
    /** In-row receipts for the FIRST SECTOR_WAR_BATTLE_RECEIPT_CAP battles of
     *  this contest instance, newest first. This was the whole ledger before
     *  the overflow ledger existed and it keeps that exact shape so a release
     *  that predates `battleLedger` still reads a complete ledger for a war
     *  under the cap (and fails closed at the cap, exactly as it always did).
     *  It is never trimmed and never grows past the cap; later battles live in
     *  external per-battle receipts (see `battleLedger`). */
    appliedBattles?: SectorWarBattleReceipt[];
    /** Compact aggregate of EVERY battle receipt of this contest instance
     *  (in-row and external) — see SectorWarBattleLedger. Absent on rows no
     *  ledger-aware writer has touched yet; readers then derive the same
     *  values from `appliedBattles`, which is complete for such rows. */
    battleLedger?: SectorWarBattleLedger;
    // ── Village Stores (api/_village-stores.ts; written by the daily pass) ──
    /** False when a participant's provisions could not cover the war today
     *  (undefined = not evaluated yet → treated as fed). Unfed defender → its
     *  Watchtower bonus is halved (unfedStructureMultiplier). */
    fed?: boolean;
    /** Villages that went unfed for this war today (stamped with `storesDate`). */
    unfedVillages?: string[];
    /** UTC day the stores pass last evaluated this war. */
    storesDate?: string;
    /** Garrison feed, PER VILLAGE (keyed by participant village name). Only
     *  that village's Kage / Anbu appointee may set or clear its own entry —
     *  the other side can never switch a village's paid feed off. `covered`
     *  is stamped by the daily pass once the day's GARRISON_RATIONS_PER_DAY
     *  were actually paid; only then does the cap rise (garrisonPointsCapFor).
     *  Legacy rows carried a single `garrisonFed/garrisonFedBy/garrisonCovered`
     *  trio — normalizeSectorWarSession folds it into this map; it is no
     *  longer written. */
    garrisonFeed?: Record<string, GarrisonFeedEntry>;
}

export interface GarrisonFeedEntry {
    on: boolean;
    covered: boolean;
    updatedAt: number;
    /** Player who last toggled the entry. */
    by: string;
}

/** Why a war ended without the attacker taking the sector. */
export type SectorWarExpiryReason =
    /** The 72h window closed with the defender ahead or tied. */
    | 'defended'
    /** The attacking Kage called it off. */
    | 'abandoned';

export interface SectorWarBattleReceipt {
    battleId: string;
    attackerWon: boolean;
    /** Points this battle awarded (after fractions and caps). */
    points: number;
    /** Winner's canonical name — feeds the settlement capture credit. '' for AI. */
    by: string;
    /** True when the points came from a garrison assault (feeds the garrison cap). */
    garrison?: boolean;
    /** Prospective currency gate only; absent on historic receipts. Never changes territory points. */
    purseEligible?: boolean;
    at: number;
}

/**
 * How many receipts ride IN the contest row (`appliedBattles`).
 *
 * This used to be a hard ceiling: the 201st battle of a war threw
 * `sector-war-battle-receipt-ledger-full`, and because the PvP continuation is
 * part of the terminal reward barrier, every later sector battle in that war
 * also stalled both fighters' PvP settlement. It is now only the size of the
 * in-row compatibility mirror. Battles past it are scored normally and keep
 * their exactly-once evidence in an external per-battle receipt
 * (`sectorWarBattleReceiptKey`), with the war-wide aggregates in
 * `battleLedger`. The number stays 200 on purpose: it is the ceiling a release
 * without the overflow ledger enforces, so that release sees a complete
 * ledger below it and refuses to score at it rather than scoring blind.
 */
export const SECTOR_WAR_BATTLE_RECEIPT_CAP = 200;

/**
 * Upper bound on `battleLedger.pending` a reader will accept. A writer drains
 * every pending receipt before it commits a new one, so a healthy row carries at
 * most one; anything near this bound is corruption, not load.
 */
export const SECTOR_WAR_LEDGER_PENDING_CAP = 32;

/**
 * How long an external battle receipt outlives its contest's scheduled end.
 *
 * A receipt must exist for as long as anything can still deliver that battle
 * to a contest that could still score it. The longest delivery horizon is a
 * world-PvP continuation: the registration token lives SESSION_TTL +
 * PVP_TERMINAL_REPLAY_TTL (~48h) from registration, and the terminal recovery
 * snapshot and the resolution receipt 48h from the end of the fight. A
 * battle can only score while its contest is unsettled, and settlement runs
 * on the 5-minute sector-war tick once the 10-minute grace has passed (the
 * daily pass is the backstop). Seven days past `endsAt` covers
 * all of that several times over, and replays of an already-applied PvP
 * battle can still prove their receipt after a defended war's row expires
 * (that row lives only 24h past settlement).
 */
export const SECTOR_WAR_BATTLE_RECEIPT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * War-wide aggregates of every battle receipt of ONE contest instance.
 *
 * The in-row mirror (`appliedBattles`) stops at SECTOR_WAR_BATTLE_RECEIPT_CAP,
 * so everything the old code derived by walking the whole ledger is kept here
 * instead, updated in the SAME compare-and-set that moves the tally:
 *   - `garrisonPoints`  → the garrison cap (garrisonPointsInWar)
 *   - `lastGarrisonAt`  → the Card/Pet garrison re-form window
 *   - `contributors`    → the settlement capture credit (distinct attacker-side
 *                         winners — bounded by the attacking village's roster,
 *                         never by the number of battles)
 *   - `count`           → how many receipts exist (> mirror length ⇒ some live
 *                         only externally, so dedupe must consult them)
 *
 * `pending` is the write-ahead half: a receipt enters it in the same CAS that
 * applies its points, and leaves it only after its external copy is confirmed.
 * A crash anywhere after that CAS therefore leaves the receipt in the row, and
 * the next writer (or settlement) finishes the external write — the battle can
 * never be applied twice or lose its evidence in between.
 */
export interface SectorWarBattleLedger {
    version: 1;
    count: number;
    garrisonPoints: number;
    lastGarrisonAt: number;
    contributors: string[];
    pending: SectorWarBattleReceipt[];
    /** Every `appliedBattles` entry has a confirmed external copy (or is in
     *  `pending`). False after initialising from a row an older writer built;
     *  the terminal drain externalises the mirror before the row can expire. */
    mirrorExternalized: boolean;
    /** `appliedBattles.length` when this ledger was last written. A mismatch
     *  means a writer that does not know this ledger changed the mirror, so the
     *  aggregates are rebuilt rather than trusted. */
    mirrorCount: number;
}

function parseSectorWarBattleReceiptEntry(entry: unknown, legacyFields: boolean): SectorWarBattleReceipt {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new Error('sector-war-battle-receipt-ledger-invalid');
    }
    const value = entry as Record<string, unknown>;
    const allowed = new Set([
        'battleId', 'attackerWon', 'points', 'by', 'garrison', 'purseEligible', 'at',
        // Pre-scored-model receipt fields retained for bounded migration.
        ...(legacyFields ? ['hpDealt', 'hpRegen'] : []),
    ]);
    if (Object.keys(value).some((key) => !allowed.has(key))) {
        throw new Error('sector-war-battle-receipt-ledger-invalid');
    }
    const battleId = typeof value.battleId === 'string' ? value.battleId.trim() : '';
    const currentShape = value.points !== undefined;
    const legacyShape = !currentShape && (value.hpDealt !== undefined || value.hpRegen !== undefined);
    const points = currentShape
        ? Number(value.points)
        : Number(value.hpDealt ?? 0) + Number(value.hpRegen ?? 0);
    if (!battleId
        || typeof value.attackerWon !== 'boolean'
        || (!currentShape && !legacyShape)
        || !Number.isSafeInteger(points)
        || points < 0
        || (currentShape && (value.hpDealt !== undefined || value.hpRegen !== undefined))
        || (value.by !== undefined && typeof value.by !== 'string')
        || (value.garrison !== undefined && value.garrison !== true)
        || (value.purseEligible !== undefined && typeof value.purseEligible !== 'boolean')
        || !Number.isSafeInteger(value.at)
        || Number(value.at) <= 0) {
        throw new Error('sector-war-battle-receipt-ledger-invalid');
    }
    return {
        battleId,
        attackerWon: value.attackerWon,
        points,
        by: typeof value.by === 'string' ? value.by : '',
        ...(value.garrison === true ? { garrison: true } : {}),
        ...(typeof value.purseEligible === 'boolean' ? { purseEligible: value.purseEligible } : {}),
        at: Number(value.at),
    };
}

function parseSectorWarBattleLedger(raw: unknown): SectorWarBattleLedger | undefined {
    if (raw === undefined) return undefined;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('sector-war-battle-ledger-invalid');
    }
    const value = raw as Record<string, unknown>;
    const keys = ['contributors', 'count', 'garrisonPoints', 'lastGarrisonAt', 'mirrorCount', 'mirrorExternalized', 'pending', 'version'];
    if (Object.keys(value).sort().join('|') !== keys.join('|')
        || value.version !== 1
        || !Number.isSafeInteger(value.count) || Number(value.count) < 0
        || !Number.isSafeInteger(value.garrisonPoints) || Number(value.garrisonPoints) < 0
        || !Number.isSafeInteger(value.lastGarrisonAt) || Number(value.lastGarrisonAt) < 0
        || !Number.isSafeInteger(value.mirrorCount) || Number(value.mirrorCount) < 0
        || Number(value.mirrorCount) > SECTOR_WAR_BATTLE_RECEIPT_CAP
        || Number(value.count) < Number(value.mirrorCount)
        || typeof value.mirrorExternalized !== 'boolean'
        || !Array.isArray(value.contributors)
        || value.contributors.some((name) => typeof name !== 'string' || !name)
        || !Array.isArray(value.pending)
        || value.pending.length > SECTOR_WAR_LEDGER_PENDING_CAP) {
        throw new Error('sector-war-battle-ledger-invalid');
    }
    const pending = value.pending.map((entry) => parseSectorWarBattleReceiptEntry(entry, false));
    if (new Set(pending.map((entry) => entry.battleId)).size !== pending.length) {
        throw new Error('sector-war-battle-ledger-invalid');
    }
    const contributors = value.contributors as string[];
    if (new Set(contributors.map((name) => name.toLowerCase())).size !== contributors.length) {
        throw new Error('sector-war-battle-ledger-invalid');
    }
    return {
        version: 1,
        count: Number(value.count),
        garrisonPoints: Number(value.garrisonPoints),
        lastGarrisonAt: Number(value.lastGarrisonAt),
        contributors: [...contributors],
        pending,
        mirrorExternalized: value.mirrorExternalized,
        mirrorCount: Number(value.mirrorCount),
    };
}

function parseSectorWarBattleReceipts(raw: unknown): SectorWarBattleReceipt[] {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > SECTOR_WAR_BATTLE_RECEIPT_CAP) {
        throw new Error('sector-war-battle-receipt-ledger-invalid');
    }
    const out: SectorWarBattleReceipt[] = [];
    const ids = new Set<string>();
    for (const entry of raw) {
        const receipt = parseSectorWarBattleReceiptEntry(entry, true);
        if (ids.has(receipt.battleId)) throw new Error('sector-war-battle-receipt-ledger-invalid');
        ids.add(receipt.battleId);
        out.push(receipt);
    }
    return out;
}

// ── Score caps (anti-farm) ─────────────────────────────────────────────────────
// Player scoring is deliberately UNCAPPED (owner ruling 2026-08-07 — a
// per-player cap benched Kage/Elder duels, the fights that should matter most).
// A colluding pair trading real kills for 72 hours is the accepted trade-off;
// the receipts still make every battle single-count, and each fight needs a
// real cross-village session behind the rate limits. Only the AI is capped:
/** Max points the GARRISON may yield an attacker across the whole war. Enough
 *  that a defence which never shows up loses decisively (defender 0 < garrison
 *  lead) — ~30 villager kills' worth (raised 50 → 150, owner tuning 2026-08-07).
 *  A defence that shows up can still outscore it: repelled attackers and merc
 *  repels pay the defender full/quarter weight with no cap. */
export const GARRISON_POINTS_CAP = 150;
/** `village`'s garrison-feed entry on this war (undefined = never toggled). */
export function garrisonFeedFor(session: Pick<SectorWarSession, 'garrisonFeed'>, village: string): GarrisonFeedEntry | undefined {
    return session.garrisonFeed?.[village];
}
/** What a covered garrison feed is worth, to either side: the ATTACKER's feed
 *  raises what its garrison assaults can bank by this much, the DEFENDER's
 *  lowers it by the same. Feeding used to help only the attacker (owner ruling
 *  2026-10-08: it must be worth as much to the defence, or the war is not
 *  balanced). */
export const GARRISON_FEED_SWING = GARRISON_POINTS_CAP_FED - GARRISON_POINTS_CAP;
/** The garrison cap for a run by `village` (the attacker making the garrison
 *  assault): 150, +50 while THAT village's feed entry is on AND the day's
 *  rations were covered (api/_village-stores.ts), −50 while the DEFENDER's is.
 *  Attacker fed 200, defender fed 100, both 150. Pure.
 *
 *  `today` is the UTC day the caller is resolving for, and the `covered` verdict
 *  only counts while `storesDate` still matches it. Without that check a stale
 *  `covered: true` kept granting the raised cap for free forever — the daily
 *  pass need only throw once, or the Village Stores kill switch be flipped, and
 *  the last day's verdict would freeze in the player's favour. A day with no
 *  pass now reads as UNCOVERED, for both sides. */
export function garrisonPointsCapFor(
    session: Pick<SectorWarSession, 'garrisonFeed' | 'storesDate' | 'defenderVillage'>,
    village: string,
    today: string,
): number {
    if (!today || session.storesDate !== today) return GARRISON_POINTS_CAP;
    const fed = (side: string) => {
        const e = garrisonFeedFor(session, side);
        return e?.on === true && e.covered === true;
    };
    let cap = GARRISON_POINTS_CAP;
    if (fed(village)) cap += GARRISON_FEED_SWING;
    if (session.defenderVillage !== village && fed(session.defenderVillage)) cap -= GARRISON_FEED_SWING;
    return Math.max(0, cap);
}
/** Legacy-tolerant reader: the per-village map, with the retired single
 *  `garrisonFed/garrisonFedBy/garrisonCovered` trio folded in as a fallback so
 *  rows written before the per-village split keep their feed. */
export function normalizeGarrisonFeed(raw: Record<string, unknown>): Record<string, GarrisonFeedEntry> | undefined {
    const out: Record<string, GarrisonFeedEntry> = {};
    const map = raw.garrisonFeed;
    if (map && typeof map === 'object' && !Array.isArray(map)) {
        for (const [village, v] of Object.entries(map as Record<string, unknown>)) {
            if (!village || !v || typeof v !== 'object') continue;
            const e = v as Record<string, unknown>;
            out[village] = {
                on: e.on === true,
                covered: e.covered === true,
                updatedAt: Math.max(0, Math.floor(Number(e.updatedAt) || 0)),
                by: typeof e.by === 'string' ? e.by : '',
            };
        }
    }
    if (raw.garrisonFed === true && typeof raw.garrisonFedBy === 'string' && raw.garrisonFedBy && !out[raw.garrisonFedBy]) {
        out[raw.garrisonFedBy] = { on: true, covered: raw.garrisonCovered === true, updatedAt: 0, by: '' };
    }
    return Object.keys(out).length ? out : undefined;
}
/** Whether `village` went unfed for this war on `today` (Village Stores).
 *
 *  The verdict EXPIRES with its day. `fed: false` is only believed while
 *  `storesDate` still names the day being resolved — otherwise a village that
 *  went hungry once would march hungry forever: flipping DISABLE_VILLAGE_STORES
 *  froze the last `fed: false` and halved the defender's Watchtower bonus for
 *  the rest of the war with no way to clear it (the kill switch could stop the
 *  pass maintaining the penalty, but never undo it), and a single throw in the
 *  active-war scan applied yesterday's verdict to a fully stocked village. A day
 *  with no pass reads as FED. */
export function sectorWarVillageUnfed(
    session: Pick<SectorWarSession, 'fed' | 'unfedVillages' | 'storesDate'>,
    village: string,
    today: string,
): boolean {
    if (!today || session.storesDate !== today) return false;
    if (session.fed !== false) return false;
    const list = session.unfedVillages ?? [];
    return list.length === 0 || list.includes(village);
}
/** Garrison kills score at half weight — live defence stays the better target. */
export const GARRISON_POINTS_FRACTION = 0.5;
/** Repelling an AI mercenary scores the defender a quarter weight (lower stakes
 *  than beating a real raider). */
export const MERC_REPEL_POINTS_FRACTION = 0.25;

function clampInt(n: unknown, lo: number, hi: number): number {
    const v = Math.floor(Number(n) || 0);
    return Math.max(lo, Math.min(hi, v));
}
function nonNeg(n: unknown): number {
    return Math.max(0, Math.floor(Number(n) || 0));
}
function asWinCondition(v: unknown): WinCondition {
    return (WIN_CONDITIONS as readonly string[]).includes(v as string) ? (v as WinCondition) : 'combat';
}
function asTerrain(v: unknown): Terrain | null {
    return (TERRAINS as readonly string[]).includes(v as string) ? (v as Terrain) : null;
}
function slug(v: string): string {
    return String(v).toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Stable id for the contest of `sector` by `attacker` against `defender`.
 *
 * The sector bound is MAX_WILD_SECTOR, never a literal. These clamps are purely
 * defensive today — `canDeclareSectorWar` rejects anything outside the 32 home
 * war sectors (all <= 33) before an id is ever minted — but the bound was
 * hardcoded `60` through the 61-66 expansion, so had the war map ever reached
 * the new ground a contest on 63 would have CLAMPED to 60 and silently collided
 * with sector 60's own war key. Clamping a sector id is lossy; keep it tied to
 * the shared registry. */
export function sectorWarId(sector: number, attacker: string, defender: string): string {
    return `${clampInt(sector, 1, MAX_WILD_SECTOR)}:${slug(attacker)}-vs-${slug(defender)}`;
}

/** A fresh 72-hour war at 0 : 0. */
export function newSectorWarSession(args: {
    sector: number;
    attackerVillage: string;
    defenderVillage: string;
    winCondition: WinCondition;
    /** The defender's terrain for the sector, sealed for the whole war. */
    terrain?: Terrain;
    now: number;
}): SectorWarSession {
    const terrain = asTerrain(args.terrain);
    return {
        id: sectorWarId(args.sector, args.attackerVillage, args.defenderVillage),
        sector: clampInt(args.sector, 1, MAX_WILD_SECTOR),
        attackerVillage: args.attackerVillage,
        defenderVillage: args.defenderVillage,
        winCondition: asWinCondition(args.winCondition),
        ...(terrain ? { terrain } : {}),
        attackerPoints: 0,
        defenderPoints: 0,
        startedAt: args.now,
        endsAt: args.now + SECTOR_WAR_DURATION_MS,
        updatedAt: args.now,
        flipped: false,
    };
}

/** Normalize a session loaded from storage.
 *
 * MIGRATION: a record written under the retired Control-HP model (has
 * `controlHp`/`controlHpMax`, no `endsAt`) converts in place — the damage the
 * attacker had already dealt becomes their score, the defender starts at 0, and
 * the 72h clock runs from the original start. Its legacy receipts keep their
 * battleIds (replay-idempotence) with points mapped from the old hp fields and
 * an empty `by` (attribution wasn't recorded under the old model). */
export function normalizeSectorWarSession(raw: Partial<SectorWarSession> & {
    controlHp?: unknown; controlHpMax?: unknown;
}): SectorWarSession | null {
    if (!raw || typeof raw !== 'object') return null;
    if (!raw.attackerVillage || !raw.defenderVillage || raw.attackerVillage === raw.defenderVillage) return null;
    const hasFundingMarker = Object.prototype.hasOwnProperty.call(raw, 'declarationFunding');
    const declarationFunding = hasFundingMarker ? warDeclarationFundingMarkerFromRow(raw) : null;
    // A malformed server-owned funding marker must never be normalized back
    // into a playable legacy contest.
    if (hasFundingMarker && !declarationFunding) return null;
    const startedAt = Math.floor(Number(raw.startedAt) || 0);
    const legacy = raw.endsAt === undefined && raw.controlHpMax !== undefined;
    const legacyDamage = legacy
        ? Math.max(0, nonNeg(raw.controlHpMax) - nonNeg(raw.controlHp))
        : 0;
    const appliedBattles = parseSectorWarBattleReceipts(raw.appliedBattles);
    const battleLedger = parseSectorWarBattleLedger((raw as { battleLedger?: unknown }).battleLedger);
    if (battleLedger) {
        // A pending receipt is either one of the mirror entries or an overflow
        // receipt; the same battle can never be two different receipts.
        const mirrorById = new Map(appliedBattles.map((entry) => [entry.battleId, entry]));
        for (const entry of battleLedger.pending) {
            const mirrored = mirrorById.get(entry.battleId);
            if (mirrored && !isDeepStrictEqual(mirrored, entry)) {
                throw new Error('sector-war-battle-ledger-invalid');
            }
        }
    }
    const garrisonFeed = normalizeGarrisonFeed(raw);
    const legacyReason = raw.expiredReason as unknown;
    const terrain = asTerrain(raw.terrain);
    return {
        id: String(raw.id ?? sectorWarId(Number(raw.sector) || 0, raw.attackerVillage, raw.defenderVillage)),
        ...(raw.infiltration ? { infiltration: raw.infiltration } : {}),
        sector: clampInt(raw.sector, 1, MAX_WILD_SECTOR),
        attackerVillage: String(raw.attackerVillage),
        defenderVillage: String(raw.defenderVillage),
        winCondition: asWinCondition(raw.winCondition),
        ...(terrain ? { terrain } : {}),
        attackerPoints: legacy ? legacyDamage : nonNeg(raw.attackerPoints),
        defenderPoints: nonNeg(raw.defenderPoints),
        startedAt,
        endsAt: raw.endsAt !== undefined ? Math.floor(Number(raw.endsAt) || 0) : startedAt + SECTOR_WAR_DURATION_MS,
        updatedAt: Math.floor(Number(raw.updatedAt) || 0),
        ...(Number.isSafeInteger(Number(raw.declarationGeneration)) && Number(raw.declarationGeneration) > 0
            ? { declarationGeneration: Math.floor(Number(raw.declarationGeneration)) }
            : {}),
        ...(declarationFunding ? { declarationFunding } : {}),
        flipped: raw.flipped === true,
        ...(Number(raw.expiredAt) > 0
            ? {
                expiredAt: Math.floor(Number(raw.expiredAt)),
                // Legacy 'idle'/'timeout' records read as defended holds.
                expiredReason: (legacyReason === 'abandoned' ? 'abandoned' : 'defended') as SectorWarExpiryReason,
            }
            : {}),
        ...(Number(raw.lastLiveBattleAt) > 0 ? { lastLiveBattleAt: Math.floor(Number(raw.lastLiveBattleAt)) } : {}),
        ...(appliedBattles.length ? { appliedBattles } : {}),
        ...(battleLedger ? { battleLedger } : {}),
        ...(typeof raw.fed === 'boolean' ? { fed: raw.fed } : {}),
        ...(Array.isArray(raw.unfedVillages) ? { unfedVillages: raw.unfedVillages.filter((v): v is string => typeof v === 'string' && !!v).slice(0, 2) } : {}),
        ...(typeof raw.storesDate === 'string' && raw.storesDate ? { storesDate: raw.storesDate.slice(0, 10) } : {}),
        ...(garrisonFeed ? { garrisonFeed } : {}),
    };
}

/** True while the war is running and battles can still score. */
export function isSectorWarActive(
    session: Pick<SectorWarSession, 'flipped' | 'expiredAt' | 'startedAt' | 'endsAt' | 'declarationFunding'> | null | undefined,
    now: number,
): boolean {
    if (!session || session.flipped || session.expiredAt) return false;
    if (session.declarationFunding && session.declarationFunding.status !== 'active') return false;
    return now >= Math.floor(Number(session.startedAt) || 0)
        && now < Math.floor(Number(session.endsAt) || 0);
}

// ── Scoring ────────────────────────────────────────────────────────────────────

export interface SectorBattleOutcome {
    session: SectorWarSession;
    /** Points actually awarded (after fractions and caps; 0 when fully capped). */
    awarded: number;
    /** Which tally the points landed on. */
    side: 'attacker' | 'defender' | 'none';
}

/**
 * The receipt for `battleId` if it is held IN THE ROW — the compatibility mirror
 * or the write-ahead `pending` list. Pure, so it cannot see receipts that live
 * only externally: once a war has more receipts than the mirror holds, a caller
 * that must not double-score has to consult the external receipt too.
 * `commitSectorWarBattle` in api/_sector-war-store.ts is the one writer that
 * does both, and it reads the external copy whenever the row does not hold the
 * receipt — never only past the cap, so a row an older writer overwrote with a
 * stale copy cannot score a battle whose receipt already exists.
 */
export function findSectorWarBattleReceipt(session: SectorWarSession, battleId: string): SectorWarBattleReceipt | null {
    return session.appliedBattles?.find((entry) => entry.battleId === battleId)
        ?? session.battleLedger?.pending.find((entry) => entry.battleId === battleId)
        ?? null;
}

/** Whether a receipt makes its winner a capture contributor: an attacker-side
 *  win that put points on the board. A 0-point win (a garrison beaten after
 *  its cap, a merc repelled for a fraction that rounds to nothing) scores
 *  nothing, so it earns no Legacy capture credit either. */
function receiptContributes(r: Pick<SectorWarBattleReceipt, 'attackerWon' | 'by' | 'points'>): boolean {
    return r.attackerWon && !!r.by && nonNeg(r.points) > 0;
}

/** Distinct attacker-side winners among `receipts`, newest casing kept.
 *  Receipts are walked newest-first, matching the in-row mirror's order. */
function contributorsOf(receipts: readonly SectorWarBattleReceipt[]): string[] {
    const seen = new Map<string, string>();
    for (const r of receipts) {
        if (!receiptContributes(r)) continue;
        const k = r.by.toLowerCase();
        if (!seen.has(k)) seen.set(k, r.by);
    }
    return [...seen.values()];
}

/**
 * Build the aggregate ledger from receipts already on hand.
 *
 * `receipts` must be every receipt of the instance, NEWEST FIRST (the
 * mirror's own order; overflow receipts are newer than every mirror entry) —
 * order only decides which casing of a contributor's name is kept, exactly as
 * the old full-ledger walk did. `pending` is carried over verbatim and counted
 * once. Used to initialise a row written before the ledger existed and to
 * rebuild one an older writer dropped; below the cap the mirror alone IS every
 * receipt.
 */
export function sectorWarLedgerFromReceipts(
    receipts: readonly SectorWarBattleReceipt[],
    mirrorCount: number,
    pending: readonly SectorWarBattleReceipt[] = [],
    mirrorExternalized = mirrorCount === 0,
): SectorWarBattleLedger {
    const byId = new Map<string, SectorWarBattleReceipt>();
    for (const r of [...pending, ...receipts]) if (!byId.has(r.battleId)) byId.set(r.battleId, r);
    const all = [...byId.values()];
    return {
        version: 1,
        count: all.length,
        garrisonPoints: all.filter((r) => r.garrison && r.attackerWon).reduce((sum, r) => sum + nonNeg(r.points), 0),
        lastGarrisonAt: all.filter((r) => r.garrison).reduce((latest, r) => Math.max(latest, Math.floor(Number(r.at) || 0)), 0),
        contributors: contributorsOf(all),
        pending: [...pending],
        mirrorExternalized,
        mirrorCount,
    };
}

/** The row's ledger, or the one its (then complete) mirror implies. Pure. */
export function sectorWarLedgerOf(session: Pick<SectorWarSession, 'appliedBattles' | 'battleLedger'>): SectorWarBattleLedger {
    if (session.battleLedger) return session.battleLedger;
    const mirror = session.appliedBattles ?? [];
    return sectorWarLedgerFromReceipts(mirror, mirror.length);
}

/**
 * Points the garrison has already yielded TO THE ATTACKER in this war (cap input).
 *
 * `garrison` marks a battle as having been fought against the sealed garrison,
 * either outcome — that is what the Card/Pet re-form window keys on, and a loss
 * has to start that cooldown too or an attacker could retry instantly and pump
 * the defence's tally on purpose. The CAP is a different question: it limits
 * what the ATTACKER can extract, so it counts only the battles they won. (No
 * behaviour change for Combat, which only ever flags an attacker win.)
 *
 * Covers every receipt of the war, including those past the in-row mirror.
 */
export function garrisonPointsInWar(session: Pick<SectorWarSession, 'appliedBattles' | 'battleLedger'>): number {
    return sectorWarLedgerOf(session).garrisonPoints;
}

/**
 * Score one resolved battle. §17.6 (72h scored model)
 *
 * `roleSwing` is the raw kill value from the rank ladder (api/_war-role
 * sectorControlSwing with NO structure multiplier — winner.win + loser.loss).
 * Structure multipliers ride per SIDE: the attacker's War Academy boosts attacker
 * points, the defender's Watchtower boosts defender points. UNCAPPED per fight —
 * with no HP bar to one-shot, a villager felling the enemy Kage scoring the full
 * 55 is the point (leadership kills are bounties, fielding leadership is a risk).
 *
 * Fractions and caps (AI only — player scoring is uncapped, see the Score caps
 * note above):
 *   · garrisonBattle → GARRISON_POINTS_FRACTION, then the war-wide GARRISON cap.
 *   · mercBattle → MERC_REPEL_POINTS_FRACTION on one outcome, chosen by
 *     `mercSide`:
 *       - 'attacker' (the default): a DEFENDER win scores at repel weight. That
 *         is the attacker-hired band of earlier releases being repelled, and
 *         also how a garrison HOLD is scored (callers pass
 *         `mercBattle: !attackerWon` — an AI holding ground is worth less to
 *         the defence than a real defender winning).
 *       - 'defender': a defending village's hired band. An ATTACKER win (the
 *         band repelled) scores at repel weight; a band win scores the defence
 *         in full.
 *
 * A terminal or past-end session scores nothing. A live-player battle refreshes
 * `lastLiveBattleAt` (re-locks the garrison); AI battles refresh `updatedAt` only.
 * Pure — the caller persists.
 */
export function applySectorWarBattle(
    session: SectorWarSession,
    attackerWon: boolean,
    opts: {
        now: number;
        roleSwing: number;
        attackerMult?: number;
        defenderMult?: number;
        by?: string;
        garrisonBattle?: boolean;
        supportMultiplier?: number;
        mercBattle?: boolean;
        /** Which side the merc/AI fought FOR (default 'attacker'). */
        mercSide?: 'attacker' | 'defender';
    },
): SectorBattleOutcome {
    if (session.flipped || session.expiredAt || opts.now >= session.endsAt) {
        return { session, awarded: 0, side: 'none' };
    }
    const aiBattle = !!opts.mercBattle || !!opts.garrisonBattle;
    const next: SectorWarSession = {
        ...session,
        updatedAt: opts.now,
        // Never backwards: `now` is the battle's own end, and a battle whose
        // terminal step was retried can reach the contest hours late. Taking
        // its clock as-is re-opened a garrison the defenders were holding.
        ...(aiBattle ? {} : { lastLiveBattleAt: Math.max(opts.now, Math.floor(Number(session.lastLiveBattleAt) || 0)) }),
    };

    // Village Stores: an unfed defender's Watchtower bonus is halved for the day.
    // Both stores verdicts are read against THIS battle's UTC day — a verdict
    // whose `storesDate` has rolled over no longer applies (see the two helpers).
    const today = utcDay(opts.now);
    const rawDefMult = Math.max(0, Number(opts.defenderMult ?? 1) || 1);
    const sideMult = attackerWon
        ? Math.max(0, Number(opts.attackerMult ?? 1) || 1)
        : (sectorWarVillageUnfed(session, session.defenderVillage, today) ? unfedStructureMultiplier(rawDefMult) : rawDefMult);
    let points = Math.round(nonNeg(opts.roleSwing) * sideMult);
    if (opts.garrisonBattle && attackerWon) {
        const bonus = Math.max(0, Math.min(0.3, (Number(opts.supportMultiplier) || 1) - 1));
        const fedBonus = sectorWarVillageUnfed(session, session.attackerVillage, today) ? bonus / 2 : bonus;
        points = Math.round(Math.floor(points * GARRISON_POINTS_FRACTION) * (1 + fedBonus));
        points = Math.min(points, Math.max(0, garrisonPointsCapFor(session, session.attackerVillage, today) - garrisonPointsInWar(session)));
    }
    if (opts.mercBattle) {
        // The side that beat the AI scores at repel weight; an AI that won
        // scores its own side in full.
        const aiSideWon = (opts.mercSide === 'defender') === !attackerWon;
        if (!aiSideWon) points = Math.floor(points * MERC_REPEL_POINTS_FRACTION);
    }
    if (points <= 0) return { session: next, awarded: 0, side: 'none' };

    if (attackerWon) next.attackerPoints = session.attackerPoints + points;
    else next.defenderPoints = session.defenderPoints + points;
    return { session: next, awarded: points, side: attackerWon ? 'attacker' : 'defender' };
}

/** Map a finished win-condition battle by WINNER SIDE onto the war, where p1 is
 *  the attacker side and p2 the defender side (the card/pet sessions enforce
 *  that). Draw → nothing scores (returns null). */
export function applyContestBattleByWinner(
    session: SectorWarSession,
    winner: 'p1' | 'p2' | 'draw',
    opts: {
        now: number; roleSwing: number; attackerMult?: number; defenderMult?: number; supportMultiplier?: number; by?: string;
        /** A Card/Pet GARRISON battle the ATTACKER won: same half-weight +
         *  war-wide cap Combat's garrison uses, and leaves `lastLiveBattleAt`
         *  alone so a real defender turning up still re-locks the garrison. */
        garrisonBattle?: boolean;
        /** The garrison HELD. Scores the defence at merc-repel weight, matching
         *  Combat's `mercBattle: !attackerWon` — an AI holding ground is worth
         *  less to the defence than a real defender showing up and winning. */
        mercBattle?: boolean;
    },
): SectorBattleOutcome | null {
    if (winner !== 'p1' && winner !== 'p2') return null;
    return applySectorWarBattle(session, winner === 'p1', opts);
}

/**
 * Add one battle's receipt to the session in the same value that carries its
 * points, so a single compare-and-set commits both. Pure — the caller persists.
 *
 * Never throws for size. While the in-row mirror has room the receipt goes
 * there (the exact pre-overflow shape); past SECTOR_WAR_BATTLE_RECEIPT_CAP it
 * goes to the overflow ledger instead. Either way the receipt is appended to
 * `battleLedger.pending`, the write-ahead list: it stays in the row until its
 * external copy is confirmed, and nothing is ever evicted.
 *
 * Dedupe here only sees receipts held in the row. Once a war has overflowed, a
 * battle whose receipt is only external would look new — so persisting callers
 * go through `commitSectorWarBattle` (api/_sector-war-store.ts), which checks
 * the external receipt first.
 */
export function recordSectorWarBattleOutcome(
    outcome: SectorBattleOutcome,
    args: { battleId: string; attackerWon: boolean; by?: string; garrison?: boolean; purseEligible?: boolean; at: number },
): { session: SectorWarSession; receipt: SectorWarBattleReceipt } {
    const prior = findSectorWarBattleReceipt(outcome.session, args.battleId);
    if (prior) return { session: outcome.session, receipt: prior };
    const receipt: SectorWarBattleReceipt = {
        battleId: args.battleId,
        attackerWon: args.attackerWon,
        points: outcome.awarded,
        by: String(args.by ?? '').trim(),
        ...(args.garrison ? { garrison: true } : {}),
        ...(typeof args.purseEligible === 'boolean' ? { purseEligible: args.purseEligible } : {}),
        at: args.at,
    };
    const mirror = outcome.session.appliedBattles ?? [];
    const ledger = sectorWarLedgerOf(outcome.session);
    const nextMirror = mirror.length < SECTOR_WAR_BATTLE_RECEIPT_CAP ? [receipt, ...mirror] : mirror;
    // Newest casing wins, as the full-ledger walk did.
    const contributors = receiptContributes(receipt)
        ? [receipt.by, ...ledger.contributors.filter((name) => name.toLowerCase() !== receipt.by.toLowerCase())]
        : ledger.contributors;
    const battleLedger: SectorWarBattleLedger = {
        version: 1,
        count: ledger.count + 1,
        garrisonPoints: ledger.garrisonPoints + (receipt.garrison && receipt.attackerWon ? nonNeg(receipt.points) : 0),
        lastGarrisonAt: receipt.garrison ? Math.max(ledger.lastGarrisonAt, receipt.at) : ledger.lastGarrisonAt,
        contributors,
        pending: [...ledger.pending, receipt],
        mirrorExternalized: ledger.mirrorExternalized,
        mirrorCount: nextMirror.length,
    };
    return {
        session: {
            ...outcome.session,
            ...(nextMirror.length ? { appliedBattles: nextMirror } : {}),
            battleLedger,
        },
        receipt,
    };
}

/** Drop confirmed receipts from the write-ahead list (and mark the mirror
 *  externalised when the caller has confirmed that too). Pure. */
export function clearSectorWarLedgerPending(
    session: SectorWarSession,
    confirmedBattleIds: ReadonlySet<string>,
    mirrorConfirmed = false,
): SectorWarSession {
    const ledger = session.battleLedger;
    if (!ledger) return session;
    const pending = ledger.pending.filter((entry) => !confirmedBattleIds.has(entry.battleId));
    const mirrorExternalized = ledger.mirrorExternalized || mirrorConfirmed;
    if (pending.length === ledger.pending.length && mirrorExternalized === ledger.mirrorExternalized) return session;
    return { ...session, battleLedger: { ...ledger, pending, mirrorExternalized } };
}

// ── External battle receipts (the ledger past the in-row mirror) ─────────────

/** Key prefix of the per-battle receipts. `shared:sector-war-battle:` does not
 *  match the `shared:sector-war:*` contest scan (the character after
 *  `shared:sector-war` is `-`, as for the token and resolution families). */
export const SECTOR_WAR_BATTLE_RECEIPT_PREFIX = 'shared:sector-war-battle:';

/**
 * Identity of ONE contest instance. A contest id repeats across re-sieges of
 * the same sector by the same attacker, and so can `declarationGeneration`:
 * once a defended war's record ages out, the next declaration starts again
 * from generation 1. `startedAt` is what is actually unique per declaration,
 * so the tag carries both. Receipts are filed under it, so a delayed retry
 * from an earlier war can never be mistaken for — or dedupe against — a
 * battle of the war that replaced it.
 */
export function sectorWarInstanceTag(session: Pick<SectorWarSession, 'declarationGeneration' | 'startedAt'>): string {
    const generation = Math.max(0, Math.floor(Number(session.declarationGeneration) || 0));
    return `g${generation}.s${Math.max(0, Math.floor(Number(session.startedAt) || 0))}`;
}

/** Prefix of every external receipt of this contest instance. */
export function sectorWarBattleReceiptPrefix(session: Pick<SectorWarSession, 'id' | 'declarationGeneration' | 'startedAt'>): string {
    return `${SECTOR_WAR_BATTLE_RECEIPT_PREFIX}${session.id}:${sectorWarInstanceTag(session)}:`;
}

export function sectorWarBattleReceiptKey(
    session: Pick<SectorWarSession, 'id' | 'declarationGeneration' | 'startedAt'>,
    battleId: string,
): string {
    return `${sectorWarBattleReceiptPrefix(session)}${battleId}`;
}

/** The stored value of an external battle receipt. Versioned; the nested
 *  receipt has exactly the in-row shape. `tally` is the contest score when the
 *  copy was written (right after the battle applied, for a receipt written by
 *  its own commit). It is informational — what a replay can report once the
 *  contest row itself is gone — and is not part of the receipt's identity. */
export interface SectorWarExternalBattleReceipt {
    version: 1;
    contestId: string;
    generation: number;
    startedAt: number;
    receipt: SectorWarBattleReceipt;
    tally: { attackerPoints: number; defenderPoints: number };
}

export function sectorWarExternalBattleReceipt(
    session: Pick<SectorWarSession, 'id' | 'declarationGeneration' | 'startedAt' | 'attackerPoints' | 'defenderPoints'>,
    receipt: SectorWarBattleReceipt,
): SectorWarExternalBattleReceipt {
    return {
        version: 1,
        contestId: session.id,
        generation: Math.max(0, Math.floor(Number(session.declarationGeneration) || 0)),
        startedAt: Math.max(0, Math.floor(Number(session.startedAt) || 0)),
        receipt: { ...receipt },
        tally: { attackerPoints: nonNeg(session.attackerPoints), defenderPoints: nonNeg(session.defenderPoints) },
    };
}

/** Same battle in the same contest instance with the same facts. The tally
 *  snapshot is deliberately ignored: it depends on when the copy was made. */
export function sameSectorWarExternalBattleReceipt(
    a: SectorWarExternalBattleReceipt | null,
    b: SectorWarExternalBattleReceipt | null,
): boolean {
    return !!a && !!b
        && a.contestId === b.contestId
        && a.generation === b.generation
        && a.startedAt === b.startedAt
        && isDeepStrictEqual(a.receipt, b.receipt);
}

/** Strict reader; null for anything that is not an exact v1 receipt. */
export function parseSectorWarExternalBattleReceipt(raw: unknown): SectorWarExternalBattleReceipt | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const value = raw as Record<string, unknown>;
    const tally = value.tally as Record<string, unknown> | null | undefined;
    if (Object.keys(value).sort().join('|') !== 'contestId|generation|receipt|startedAt|tally|version'
        || value.version !== 1
        || typeof value.contestId !== 'string' || !value.contestId
        || !Number.isSafeInteger(value.generation) || Number(value.generation) < 0
        || !Number.isSafeInteger(value.startedAt) || Number(value.startedAt) < 0
        || !tally || typeof tally !== 'object' || Array.isArray(tally)
        || Object.keys(tally).sort().join('|') !== 'attackerPoints|defenderPoints'
        || !Number.isSafeInteger(tally.attackerPoints) || Number(tally.attackerPoints) < 0
        || !Number.isSafeInteger(tally.defenderPoints) || Number(tally.defenderPoints) < 0) {
        return null;
    }
    try {
        return {
            version: 1,
            contestId: value.contestId,
            generation: Number(value.generation),
            startedAt: Number(value.startedAt),
            receipt: parseSectorWarBattleReceiptEntry(value.receipt, false),
            tally: { attackerPoints: Number(tally.attackerPoints), defenderPoints: Number(tally.defenderPoints) },
        };
    } catch {
        return null;
    }
}

/** Seconds an external receipt written at `now` must live (see
 *  SECTOR_WAR_BATTLE_RECEIPT_RETENTION_MS). */
export function sectorWarBattleReceiptTtlSeconds(session: Pick<SectorWarSession, 'endsAt'>, now: number): number {
    const untilEnd = Math.max(0, Math.floor(Number(session.endsAt) || 0) - now);
    return Math.ceil((untilEnd + SECTOR_WAR_BATTLE_RECEIPT_RETENTION_MS) / 1000);
}

/** The session as the CLIENT sees it: everything except the receipt ledgers
 *  (`appliedBattles`, `battleLedger`) and the funding marker. The ledgers are
 *  server bookkeeping (idempotence, the caps, the capture credit) — up to 200
 *  rows plus per-player attribution the war-map's 15s poll would otherwise
 *  ship to every viewer. Keep responses on this projection; never return a raw
 *  session. Pure. */
export function projectSectorWarForClient(
    session: SectorWarSession,
    viewerVillage?: string,
    opts: { admin?: boolean } = {},
): SectorWarClientView {
    const { appliedBattles: _receipts, battleLedger: _ledger, declarationFunding: _funding, garrisonFeed, infiltration, ...base } = session;
    const current = infiltration && infiltrationAt(infiltration, Date.now());
    const rest = current ? { ...base, siege: { target: current.target, count: current.completed.length, until: current.until } } : base;
    if (opts.admin) return garrisonFeed ? { ...rest, garrisonFeed } : rest;
    // A village's garrison feed is its own business: whether it pays rations,
    // and which member ordered it (owner ruling 2026-10-08, village internals
    // are for members only). The viewer sees its own entry, nobody else's, and
    // a caller that names no viewer gets none.
    const mine = viewerVillage ? garrisonFeedFor(session, viewerVillage) : undefined;
    const view: SectorWarClientView = mine && viewerVillage && garrisonFeed?.[viewerVillage]
        ? { ...rest, garrisonFeed: { [viewerVillage]: garrisonFeed[viewerVillage] } }
        : rest;
    if (!mine?.on) return view;
    // Compatibility mirror of the VIEWER's own per-village entry.
    return { ...view, garrisonFed: true, garrisonFedBy: viewerVillage, garrisonCovered: mine.covered };
}
export type SectorWarClientView = Omit<SectorWarSession, 'appliedBattles' | 'battleLedger' | 'declarationFunding' | 'infiltration'> & {
    siege?: { target: number; count: number; until: number };
    /** Derived for the viewer's village (see projectSectorWarForClient). */
    garrisonFed?: boolean;
    garrisonFedBy?: string;
    garrisonCovered?: boolean;
};

// ── Settlement ─────────────────────────────────────────────────────────────────

/**
 * How long settlement waits after the whistle. A battle that ENDED inside the
 * 72 hours scores by its own clock, but its result can reach the contest a
 * little late: a terminal step that failed once and is retried by the claim, a
 * Card/Pet table or garrison fight reported after the fact. Without a grace,
 * whether such a battle counted depended on whether the 5-minute settlement
 * tick got there first, and a one-point capture could become a hold. Nothing
 * NEW can score in the grace: a battle that ends after the whistle is refused
 * by its own clock, as before.
 */
export const SECTOR_WAR_SETTLEMENT_GRACE_MS = 10 * 60 * 1000;

/**
 * Settle a war whose 72 hours are up. Attacker STRICTLY ahead → the sector flips;
 * defender ahead OR TIED → the defence held (holding ground beats matching it).
 * The territory flip itself is IO and lives in api/_sector-war-settle.ts — this
 * only stamps the verdict. Idempotent; a still-running war is untouched. Pure.
 */
export function settleSectorWar(
    session: SectorWarSession,
    now: number,
): { session: SectorWarSession; changed: boolean; attackerWon: boolean } {
    if (session.flipped) return { session, changed: false, attackerWon: true };
    if (session.expiredAt) return { session, changed: false, attackerWon: false };
    if (now < session.endsAt) return { session, changed: false, attackerWon: false };
    // The declaration guard prevents new attacks on another village's gate, but
    // a contest created before that rule shipped can still be due for settlement.
    // Re-assert the permanent-gate invariant here so a legacy/live row cannot
    // capture a protected core after deployment.
    const protectedFromAttacker = isProtectedWarSector(session.sector)
        && homeVillageForSector(session.sector) !== session.attackerVillage;
    const attackerWon = !protectedFromAttacker && session.attackerPoints > session.defenderPoints;
    const next: SectorWarSession = attackerWon
        ? { ...session, flipped: true, updatedAt: now }
        : { ...session, expiredAt: now, expiredReason: 'defended', updatedAt: now };
    return { session: next, changed: true, attackerWon };
}

/** End a war early on the attacking Kage's own order — a concession; the
 *  defender holds regardless of the score. Pure; idempotent. */
export function abandonSectorWar(session: SectorWarSession, now: number): { session: SectorWarSession; changed: boolean } {
    if (session.flipped || session.expiredAt) return { session, changed: false };
    return { session: { ...session, expiredAt: now, expiredReason: 'abandoned', updatedAt: now }, changed: true };
}

// ── Garrison fallback (the liveness gap) ──────────────────────────────────────
/*
 * Every win-condition needs a live ONLINE enemy: Combat needs a real two-fighter
 * PvP session, Card is interactive, Pet needs the defender to answer, and even a
 * mercenary may only be aimed at a defending-village member. If the defence never
 * logs in during the 72 hours, the attacker would be unable to score AT ALL — and
 * a 0:0 tie is a defender hold, so a wholly absent defence would keep its sector.
 *
 * So when the defence stops turning up, what remains is the sector's GARRISON — a
 * server-built AI defence the attacker can beat for (capped, half-weight) points.
 * The unlock keys off `lastLiveBattleAt`, NOT `updatedAt`: a garrison assault is
 * still a battle and refreshes `updatedAt`, but it must not refresh the LIVE
 * clock, or one assault would re-lock the garrison for another two hours. The
 * moment a real defender fights, the live clock moves and the garrison locks —
 * a village that shows up to defend never faces the fallback at all.
 */

/** How long a war must go without a LIVE-player battle before the defending
 *  sector's garrison can be assaulted. */
export const GARRISON_UNLOCK_IDLE_MS = 2 * 60 * 60 * 1000;

/**
 * The idle half of the garrison unlock, with no opinion about win-condition:
 * the war is live and no LIVE-player battle has landed for GARRISON_UNLOCK_IDLE_MS.
 *
 * Split out because all three win-conditions now field a garrison. The comment
 * that used to sit here said Card and Pet are "contests of decks and standing
 * orders, which an AI holding ground does not field" — that was the bug, not the
 * rule. It meant a defending Kage could make a sector nearly untakeable by
 * setting it to Card or Pet and then never logging in: those contests need a
 * live opponent to join, so an absent defence produced 0-0, and settlement gives
 * a tie to the defender. A garrison the attacker can actually beat is what makes
 * an absent defence cost something.
 */
export function sectorWarGarrisonIdle(
    session: Pick<SectorWarSession, 'startedAt' | 'flipped' | 'expiredAt' | 'endsAt' | 'lastLiveBattleAt' | 'declarationFunding' | 'infiltration'>,
    now: number,
): boolean {
    if (!isSectorWarActive(session, now)) return false;
    if (session.infiltration) return session.infiltration.until > now;
    const lastLive = Math.max(
        Math.floor(Number(session.lastLiveBattleAt) || 0),
        Math.floor(Number(session.startedAt) || 0),
    );
    return lastLive > 0 && now - lastLive >= GARRISON_UNLOCK_IDLE_MS;
}

/** When the sector's garrison last fought, from the war's own receipts —
 *  including any past the in-row mirror. 0 = never. */
export function lastGarrisonBattleAt(session: Pick<SectorWarSession, 'appliedBattles' | 'battleLedger'>): number {
    return sectorWarLedgerOf(session).lastGarrisonAt;
}

/**
 * Whether a CARD/PET sector garrison may be fought right now.
 *
 * The idle unlock, plus a re-form window between garrison battles. Combat does
 * not need the second half: its garrison assault is a real multi-turn Solo PvE
 * fight serialized by an active-run key, so it throttles itself. A Card/Pet
 * garrison does not — the Pet duel in particular resolves in a single request —
 * and without a cooldown an attacker could fire hundreds of them back to back.
 * Garrison points are capped per war, so the spam is pointless, yet every one
 * of those fights would still pump the defence's tally on a loss and write a
 * battle receipt. (The receipt ledger no longer has a size at which it stops
 * scoring — see SECTOR_WAR_BATTLE_RECEIPT_CAP — but the cooldown is an authored
 * pacing rule, not a storage guard, and stays.) Reusing the unlock window reads
 * naturally too: the garrison re-forms every couple of hours.
 */
export function contestGarrisonReady(
    session: Pick<SectorWarSession, 'startedAt' | 'flipped' | 'expiredAt' | 'endsAt' | 'lastLiveBattleAt' | 'declarationFunding' | 'appliedBattles' | 'battleLedger' | 'infiltration'>,
    now: number,
): boolean {
    if (!sectorWarGarrisonIdle(session, now)) return false;
    const last = lastGarrisonBattleAt(session);
    return last === 0 || now - last >= GARRISON_UNLOCK_IDLE_MS;
}

/** Whether the sector's COMBAT garrison is currently assaultable. Pure.
 *  Card and Pet have their own garrisons on their own endpoints; this predicate
 *  stays Combat-only because it also gates the Combat-only "Assault Garrison"
 *  button and the Solo-PvE encounter behind it. */
export function isGarrisonAssaultable(
    session: Pick<SectorWarSession, 'startedAt' | 'flipped' | 'expiredAt' | 'endsAt' | 'lastLiveBattleAt' | 'winCondition' | 'declarationFunding' | 'infiltration'>,
    now: number,
): boolean {
    if (session.winCondition !== 'combat') return false;
    return sectorWarGarrisonIdle(session, now);
}

// ── Storage keys ──
/** The persistent scored-war record for a contest. */
export function sectorWarKey(id: string): string {
    return `shared:sector-war:${id}`;
}

/**
 * Lock scope for OPENING a contest on a sector.
 *
 * Keyed on the SECTOR, deliberately — not on the contest id. A contest id embeds
 * the attacker slug (`<sector>:<attacker>-vs-<defender>`), so two different
 * villages declaring on the same sector take two DIFFERENT contest locks and both
 * pass the one-contest-per-sector check, which is only a pre-check outside any
 * lock. This key is what makes every would-be attacker on a sector serialize.
 */
export function sectorDeclareLockKey(sector: number): string {
    return `sector-war-declare:${clampInt(sector, 1, MAX_WILD_SECTOR)}`;
}

// ── Single-use battle token (Combat) ──────────────────────────────────────────

// Match the terminal PvP recovery horizon: either participant may be the first
// one to help-forward the sector continuation after a long offline period.
// A token is minted at session registration but first resolution may happen at
// the very end of the active-session horizon, followed by the full terminal
// recovery window. Never expire the sealed contest binding before that point.
export const SECTOR_WAR_TOKEN_TTL_MS = (SESSION_TTL + PVP_TERMINAL_REPLAY_TTL) * 1000;

export interface SectorWarBattleToken {
    version: 2;
    battleId: string;
    sectorWarId: string;
    sector: number;
    attackerVillage: string;
    defenderVillage: string;
    registeredBy: string;
    winCondition: WinCondition;
    p1Name: string;
    p2Name: string;
    p1Village: string;
    p2Village: string;
    /** Defender terrain sealed at the first exact registration. */
    biome: string;
    createdAt: number;
    expiresAt: number;
}

export function sectorWarTokenKey(battleId: string): string {
    return `shared:sector-war-token:${battleId}`;
}

export function newSectorWarBattleToken(args: {
    battleId: string;
    sectorWarId: string;
    sector: number;
    attackerVillage: string;
    defenderVillage: string;
    registeredBy: string;
    winCondition: WinCondition;
    p1Name: string;
    p2Name: string;
    p1Village: string;
    p2Village: string;
    biome: string;
    now: number;
}): SectorWarBattleToken {
    return {
        version: 2,
        battleId: args.battleId,
        sectorWarId: args.sectorWarId,
        sector: args.sector,
        attackerVillage: args.attackerVillage,
        defenderVillage: args.defenderVillage,
        registeredBy: args.registeredBy,
        winCondition: asWinCondition(args.winCondition),
        p1Name: args.p1Name,
        p2Name: args.p2Name,
        p1Village: args.p1Village,
        p2Village: args.p2Village,
        biome: args.biome,
        createdAt: args.now,
        expiresAt: args.now + SECTOR_WAR_TOKEN_TTL_MS,
    };
}

export function normalizeSectorWarBattleToken(raw: Partial<SectorWarBattleToken>): SectorWarBattleToken | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const value = raw as Record<string, unknown>;
    const currentKeys = [
        'version', 'battleId', 'sectorWarId', 'sector', 'attackerVillage',
        'defenderVillage', 'registeredBy', 'winCondition', 'p1Name', 'p2Name',
        'p1Village', 'p2Village', 'biome', 'createdAt', 'expiresAt',
    ].sort().join('|');
    // Rolling-deploy compatibility: legacy tokens remain bound to their
    // immutable PvP row, whose existing session biome is the sealed terrain.
    const legacyKeys = [
        'battleId', 'sectorWarId', 'sector', 'attackerVillage', 'defenderVillage',
        'registeredBy', 'winCondition', 'p1Name', 'p2Name', 'p1Village',
        'p2Village', 'createdAt', 'expiresAt',
    ].sort().join('|');
    const keys = Object.keys(value).sort().join('|');
    const current = value.version === 2 && keys === currentKeys;
    const legacy = value.version === undefined && keys === legacyKeys;
    const sector = Number(value.sector);
    const createdAt = Number(value.createdAt);
    const expiresAt = Number(value.expiresAt);
    if ((!current && !legacy)
        || typeof value.battleId !== 'string' || !value.battleId.trim()
        || typeof value.sectorWarId !== 'string' || !value.sectorWarId.trim()
        || !Number.isSafeInteger(sector) || sector < 1 || sector > MAX_WILD_SECTOR
        || typeof value.attackerVillage !== 'string' || !value.attackerVillage.trim()
        || typeof value.defenderVillage !== 'string' || !value.defenderVillage.trim()
        || value.attackerVillage === value.defenderVillage
        || typeof value.registeredBy !== 'string' || !value.registeredBy.trim()
        || value.winCondition !== 'combat'
        || typeof value.p1Name !== 'string' || !value.p1Name.trim()
        || typeof value.p2Name !== 'string' || !value.p2Name.trim()
        || typeof value.p1Village !== 'string' || !value.p1Village.trim()
        || typeof value.p2Village !== 'string' || !value.p2Village.trim()
        || value.p1Village === value.p2Village
        || (current && (typeof value.biome !== 'string' || !value.biome.trim()))
        || !Number.isSafeInteger(createdAt) || createdAt <= 0
        || !Number.isSafeInteger(expiresAt) || expiresAt <= createdAt) return null;
    return {
        version: 2,
        battleId: value.battleId.trim(),
        sectorWarId: value.sectorWarId.trim(),
        sector,
        attackerVillage: value.attackerVillage.trim(),
        defenderVillage: value.defenderVillage.trim(),
        registeredBy: value.registeredBy.trim(),
        winCondition: 'combat',
        p1Name: value.p1Name.trim(),
        p2Name: value.p2Name.trim(),
        p1Village: value.p1Village.trim(),
        p2Village: value.p2Village.trim(),
        biome: current ? String(value.biome).trim() : '',
        createdAt,
        expiresAt,
    };
}

// ── The declare gate ──────────────────────────────────────────────────────────

export type SectorWarDeclineReason =
    | 'self'
    | 'not-war-village'
    | 'not-war-sector'
    | 'protected-core'
    | 'not-enemy-held'
    | 'mutual-exclusion-attacker'
    | 'mutual-exclusion-defender'
    | 'already-contested'
    | 'siege-limit'
    | 'siege-cooldown'
    | 'win-condition-unavailable'
    | 'insufficient-wr';

/**
 * How many wars one village may be ATTACKING at once.
 *
 * Without this cap the total cost of conquest collapsed: the WR pool banks to
 * 5,000, a declare is 250, so a village could open wars on ALL 8 enemy home
 * sectors at once. Two concurrent fronts keeps multi-sector pressure a real
 * strategy while making full conquest a CAMPAIGN of sequential wars the defence
 * can wake up to, not a single burst.
 */
export const MAX_ACTIVE_ATTACK_SIEGES = 2;

/** After a FAILED war (defended or called off — not a capture), the same
 *  attacker cannot re-declare on that sector until the stamped record ages out.
 *  This is also the TTL those terminal records carry, so the lingering record IS
 *  the cooldown clock — no extra key. Mirrors the village war's rematch
 *  cooldown, scaled to the sector war's shorter rhythm. */
export const SECTOR_RESIEGE_COOLDOWN_SEC = 24 * 60 * 60;

/** A CAPTURED war's record is not a cooldown — the sector changed hands, so the
 *  next siege carries a different contest id and nothing consults this row to
 *  decide it. It was written with no TTL at all, so every capture left a row in
 *  the keyspace forever and every `listActiveSectorWars` scan loaded it again.
 *  It now ages out alongside its own battle receipts, which is as long as any
 *  replay can still ask about the war: while the row is there a recovery reads
 *  its live tally, and once it is gone the receipt's sealed tally answers
 *  instead (api/_sector-war-store.ts `locateSectorWarAppliedBattle`).
 *
 *  What is lost at expiry is `declarationGeneration` continuity — the next
 *  declaration on that pairing restarts at 1. Receipt identity does not depend
 *  on it: `sectorWarInstanceTag` carries `startedAt` as well, precisely because
 *  a generation can repeat after a record ages out. */
export const SECTOR_CAPTURED_RECORD_TTL_SEC = Math.ceil(SECTOR_WAR_BATTLE_RECEIPT_RETENTION_MS / 1000);

export interface SectorWarDeclareCheck {
    attackerVillage: string;
    defenderVillage: string;
    sector: number;
    /** current world:territory:<sector>.ownerVillage */
    sectorOwnerVillage: string;
    /** the defender's chosen win-condition for this sector */
    winCondition: WinCondition;
    attackerInActiveVillageWar: boolean;
    defenderInActiveVillageWar: boolean;
    /** an active contest already exists for this sector */
    contestAlreadyActive: boolean;
    attackerWr: number;
    attackerSectorsHeld: number;
    /** Wars this village is ALREADY attacking (MAX_ACTIVE_ATTACK_SIEGES cap). */
    attackerActiveSieges?: number;
    /** A prior FAILED war by this attacker on this sector is still in cooldown. */
    priorFailedSiegeActive?: boolean;
    allowedWinConditions?: readonly WinCondition[];
    /** Declare base cost AFTER the Village Stores intel discount; defaults to SECTOR_WAR_WR. */
    baseCost?: number;
}

export type SectorWarDeclareResult =
    | { ok: true; cost: number }
    | { ok: false; error: SectorWarDeclineReason; cost?: number };

export function canDeclareSectorWar(c: SectorWarDeclareCheck): SectorWarDeclareResult {
    const attacker = String(c.attackerVillage);
    const defender = String(c.defenderVillage);
    if (!attacker || !defender || attacker === defender) return { ok: false, error: 'self' };
    // Cinderhold holds and fights sector wars (Push 4), so the sector-war set,
    // not the four player villages, decides who may be on either side.
    if (!isSectorWarVillage(attacker) || !isSectorWarVillage(defender)) return { ok: false, error: 'not-war-village' };
    if (!isWarSector(c.sector)) return { ok: false, error: 'not-war-sector' };
    if (isProtectedWarSector(c.sector) && homeVillageForSector(c.sector) !== attacker) {
        return { ok: false, error: 'protected-core' };
    }
    if (String(c.sectorOwnerVillage) !== defender) return { ok: false, error: 'not-enemy-held' };
    if (c.attackerInActiveVillageWar) return { ok: false, error: 'mutual-exclusion-attacker' };
    if (c.defenderInActiveVillageWar) return { ok: false, error: 'mutual-exclusion-defender' };
    if (c.contestAlreadyActive) return { ok: false, error: 'already-contested' };
    if (Math.floor(Number(c.attackerActiveSieges) || 0) >= MAX_ACTIVE_ATTACK_SIEGES) return { ok: false, error: 'siege-limit' };
    if (c.priorFailedSiegeActive) return { ok: false, error: 'siege-cooldown' };
    const allowed = c.allowedWinConditions ?? (['combat'] as readonly WinCondition[]);
    if (!allowed.includes(c.winCondition)) return { ok: false, error: 'win-condition-unavailable' };
    // Village Stores intel discount (api/_village-intel.ts intelDeclareCost)
    // arrives as a reduced BASE; the comeback multiplier stacks on top of it.
    const base = Number.isFinite(Number(c.baseCost)) ? Math.max(0, Number(c.baseCost)) : SECTOR_WAR_WR;
    const cost = discountedWrCost(base, c.attackerSectorsHeld);
    if (Math.floor(Number(c.attackerWr) || 0) < cost) return { ok: false, error: 'insufficient-wr', cost };
    return { ok: true, cost };
}
