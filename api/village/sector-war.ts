import { alertSectorPreparation } from '../_war-preparations.js';
import { seatedKageOf as seatedKage } from '../_sector-war-garrison-defender.js';
import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { clanRecordKey, cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock, LockContendedError } from '../_lock.js';
import { isSectorWarVillage } from '../_war-map-sectors.js';
import { isNpcVillage, isNpcHomeSector } from '../../shared/npc-village.js';
import { STRONGHOLD_MIN_LEVEL, isDeathsGateStronghold } from '../../shared/sector-stronghold.js';
import { newInfiltration } from '../../shared/stronghold-siege.js';
import { readPublicPlayerIndex } from '../player/_public-index-store.js';
import { isPublicPlayerIndexKey } from '../player/_public-index.js';
import { isNpcAccount } from '../../shared/npc-village-roster.js';
import { npcVillageWarFrozen } from '../_npc-war-roster.js';
import { npcVillageClosed } from '../_npc-village-switch.js';
import { npcReclaimsHomeSector } from '../../shared/npc-village.js';
import { heldSectorsForVillage } from '../_war-held-sectors.js';
import {
    normalizeVillageWarRecord,
    sectorConfigFor,
    villageWarKey,
    type WinCondition,
} from '../_war-state.js';
import { hushInfiltrationEnabled, villageWarMapEnabled, villageStoresEnabled } from '../_release-flags.js';
import { GARRISON_RATIONS_PER_DAY, utcDay } from '../_village-stores.js';
import {
    sectorWarId,
    sectorWarKey,
    projectSectorWarForClient,
    newSectorWarSession,
    normalizeSectorWarSession,
    canDeclareSectorWar,
    newSectorWarBattleToken,
    sectorDeclareLockKey,
    isSectorWarActive,
    isGarrisonAssaultable,
    GARRISON_UNLOCK_IDLE_MS,
    MAX_ACTIVE_ATTACK_SIEGES,
    SECTOR_RESIEGE_COOLDOWN_SEC,
    abandonSectorWar,
    sectorWarInstanceTag,
    type SectorWarDeclineReason,
    type SectorWarSession,
} from '../_sector-war.js';
import {
    loadSectorWar,
    saveSectorWar,
    activeContestOnSector,
    listActiveSectorWars,
    listFundingSectorWars,
    listUnsettledDueSectorWars,
    mintSectorWarToken,
    loadSectorWarToken,
    loadSectorWarResolutionReceipt,
    drainSectorWarLedger,
    externalizeSectorWarLedger,
    getSectorOwnerVillage,
    activeSectorWarsForVillage,
} from '../_sector-war-store.js';
import type { SectorWarResolutionReceipt } from '../_sector-war-store.js';
import {
    garrisonRunKey,
    garrisonActiveRunKey,
    readGarrisonRun,
    writeGarrisonRun,
    loadHushAppointees,
    getOrSealHushSnapshot,
    GARRISON_RUN_TTL,
    type GarrisonRun,
} from '../_sector-war-garrison-store.js';
import {
    buildGarrisonEncounter,
    garrisonSessionMatches,
} from '../_sector-war-garrison-encounter.js';
import { settleGarrisonRun, settleGarrisonRunLocked } from '../_sector-war-garrison-settle.js';
import { fieldGarrisonDefender, maskedGarrisonDefenderName, NO_GARRISON_DEFENDER_ERROR } from '../_sector-war-garrison-defender.js';
import { terminalizeLapsedSoloPveSession } from '../solo-pve/_abandon.js';
import { isSoloPveSessionLapsed } from '../solo-pve/_session.js';
import { readSoloPveSession, writeSoloPveSession } from '../solo-pve/_store.js';
import { sealedSectorWeather } from '../_sector-weather-seal.js';
import { hydrateCharacterFromSave, sealItemCharges } from '../pvp/session.js';
import { commitPvpSessionMutation } from '../pvp/_session-mutation.js';
import { loadAdminCombatContent } from '../_admin-content.js';
import { augmentSaveWithForgedDefs } from '../_forged-item-registry.js';
import { findTowerBattleStartConflict, towerBattleActiveErrorBody } from '../_tower-battle-guard.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { settleHeldFights } from '../pve/_held-fights.js';
import { discardFailedStart } from '../solo-pve/_discard-start.js';
import { villageHasActiveWar, seedHomeSectorOwnership } from '../world-state.js';
import {
    WAR_DECLARATION_FUNDING_FIELD,
    abortWarDeclarationFunding,
    newWarDeclarationFundingOwnerId,
    reserveWarDeclarationFunding,
    warDeclarationFundingFingerprint,
    warDeclarationFundingMarkerFromRow,
    type WarDeclarationFundingPlan,
    type WarDeclarationFundingSource,
} from '../_war-declaration-funding.js';
import { settleReservedSectorWarDeclarationFunding } from '../_sector-war-declaration-funding.js';
import {
    claimVillageWarReservations,
    normalizedWarVillage,
    releaseVillageWarReservations,
    reserveClaimedVillageWarReservations,
    type VillageWarReservationPlan,
} from '../_war-village-reservation.js';
import { settleDueSectorWars } from '../_sector-war-settle.js';
import { intelDeclareCost, sectorIntelFor, zeroSectorIntel, type IntelTier } from '../_village-intel.js';
import { SECTOR_WAR_WR } from '../_war-economy.js';
import { recordWarEcoEvent } from '../_war-telemetry.js';
import { logWarEvent } from '../_war-event-log.js';
import { recordAudit } from '../_audit.js';
import { announce, postVillageHerald } from '../_announce.js';
import { pvpSessionMayScoreWar, type PvpSession } from '../pvp/session.js';
import { loadPvpRewardRecoverySnapshot } from '../pvp/_reward-recovery.js';
import { pvpSessionPublicationTombstoneFor } from '../pvp/_session-publication-tombstone.js';
import { pvpWorldBattleSector, settlePvpSectorWarContinuation } from '../pvp/_sector-war-continuation.js';
import { readSaveMembership } from '../_save-membership.js';

/*
 * /api/village/sector-war — POST only. The sector-war battle-wiring (Phase 4c).
 *
 * Actions (body.action):
 *   - declare : the seated Kage opens a 72-hour scored sector war on an
 *               enemy-held sector — debits 250 WR (intel and comeback discounts
 *               applied) from the attacking village's WR pool, and seals the
 *               holder's win-condition and terrain into the contest. Mutually
 *               exclusive with a village war.
 *   - attack  : after the launcher fights the sector's defender through the existing
 *               sector-attack → PvP flow, this mints a SINGLE-USE token sealing the
 *               contest context for the resulting pvp:<battleId>.
 *   - resolve : reads the AUTHORITATIVE finished pvp:<battleId> (never a client claim)
 *               and adds its role-weighted kill points to the winner's tally. It
 *               never flips a sector: settlement compares the tallies when the 72
 *               hours close (api/_sector-war-settle.ts).
 *   - garrison-start   : the LIVENESS fallback — once a Combat contest has gone
 *               GARRISON_UNLOCK_IDLE_MS without a live-player battle, an attacker may
 *               assault the sector's Anbu garrison instead of being blocked by an
 *               absent defence. The defender is a REAL sealed snapshot of the
 *               defending village's appointed Anbu (their actual equipped jutsu,
 *               gear, weapons, and items — api/_hush-infiltration-store.ts), fought
 *               through a genuine multi-turn Solo PvE session
 *               (api/_sector-war-garrison-encounter.ts), never a client-reportable
 *               instant roll.
 *   - garrison-resolve : reads the AUTHORITATIVE finished solo-pve session (never a
 *               client claim), applies the win/loss to the SAME scored contest a
 *               live-defender fight would (half-weight, capped —
 *               GARRISON_POINTS_CAP), and settles the attacker's own item usage +
 *               surviving HP onto their save.
 *   - abandon : the attacking Kage calls off their own siege.
 *   - garrison-feed : Village Stores — { sectorWarId, on } by the Kage or an Anbu
 *               appointee of a participant. Sets/clears ONLY the caller's own
 *               village's entry in the war's per-village `garrisonFeed` map (the
 *               enemy side can never switch a village's paid feed off); while on
 *               AND the day's rations were covered, the attacker's garrison cap
 *               moves by GARRISON_FEED_SWING: up for the attacker's feed, down for
 *               the defender's (api/_sector-war.ts garrisonPointsCapFor). A toggle
 *               inside the UTC day the pass already paid for KEEPS that coverage.
 *   - status  : read-only — the owner + active contest for a sector (or all contests).
 *   - seed    : admin — one-time idempotent seed of home-sector ownership (Phase 4d).
 *
 * Server-gated: 404 when the default-on Sector Map campaign is disabled. Combat
 * battles run here (attack/resolve); Card battles run via /village/sector-card and
 * Pet duels via /village/sector-pet — all three score the same contest's tallies
 * server-authoritatively. A client-claimed result never flips territory.
 */

// Win-conditions whose server-authoritative battle path is wired this build:
// Combat here, Card via /village/sector-card, Pet via /village/sector-pet (the
// deterministic pet engine ported to api/pet-sim, Phase 7).
const WIRED_WIN_CONDITIONS: readonly WinCondition[] = ['combat', 'card', 'pet'];

type Identity = NonNullable<Awaited<ReturnType<typeof authedPlayerOrAdmin>>>;
type ReadBattle = PvpSession;

async function isSeatedKage(village: string, playerName: string): Promise<boolean> {
    return (await seatedKage(village)) === playerName;
}
async function villageOf(playerName: string): Promise<string> {
    const save = await readSaveMembership(playerName);
    return String(save?.character?.village ?? '').trim();
}

function declineStatus(e: SectorWarDeclineReason): number {
    switch (e) {
        case 'mutual-exclusion-attacker':
        case 'mutual-exclusion-defender':
        case 'already-contested':
        case 'siege-limit':
        case 'siege-cooldown':
            return 409;
        default:
            return 400;
    }
}
function declineMessage(e: SectorWarDeclineReason, cost?: number): string {
    switch (e) {
        case 'self': return 'You cannot sector-war your own village.';
        case 'not-war-village': return 'Both villages must be war villages.';
        case 'not-war-sector': return 'That sector is not a war sector.';
        case 'protected-core': return 'Village gates cannot be conquered; only their home village may fight to reclaim one.';
        case 'not-enemy-held': return 'That sector is not currently held by an enemy village.';
        case 'mutual-exclusion-attacker': return 'Your village is in a village war. Finish it before running sector wars.';
        case 'mutual-exclusion-defender': return 'The defending village is in a village war and cannot be sector-warred.';
        case 'already-contested': return 'That sector already has an active sector war.';
        case 'siege-limit': return `Your village is already attacking ${MAX_ACTIVE_ATTACK_SIEGES} sectors. Finish or call one off before opening another front.`;
        case 'siege-cooldown': return 'Your last siege on that sector just failed, and the defenders are dug in. Try again tomorrow.';
        case 'win-condition-unavailable': return 'That sector’s win-condition is not available yet.';
        case 'insufficient-wr': return `Declaring this sector war costs ${cost ?? 0} War Resources.`;
        default: return 'Cannot declare a sector war on that sector.';
    }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    if (!villageWarMapEnabled()) return res.status(404).json({ error: 'Not found.' });

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const action = String(body.action ?? '');
        const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Missing playerName.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only act as yourself.' });
        }

        switch (action) {
            case 'declare': return await doDeclare(req, res, identity, playerName, body);
            case 'attack': return await doAttack(req, res, identity, playerName, body);
            case 'resolve': return await doResolve(req, res, identity, playerName, body);
            case 'garrison-start': return await doGarrisonStart(req, res, identity, playerName, body);
            case 'garrison-resolve': return await doGarrisonResolve(req, res, identity, playerName, body);
            case 'abandon': return await doAbandon(req, res, identity, playerName, body);
            case 'garrison-feed': return await doGarrisonFeed(req, res, identity, playerName, body);
            case 'status': return await doStatus(req, res, identity, playerName, body);
            case 'seed': return await doSeed(res, identity);
            default: return res.status(400).json({ error: 'Unknown action.' });
        }
    } catch (err) {
        // Lock contention is an ORDINARY, retryable outcome here, not a fault: two
        // attackers hitting the same sector, or one player retrying quickly, both
        // land on the same contest lock. Every failClosed path in this file can
        // raise it, so translate once — surfacing it as a 500 told the player the
        // server was broken and gave them nothing to act on. Matches the
        // convention in api/admin/legacy.ts.
        if (err instanceof LockContendedError) {
            return res.status(503).json({ error: 'That sector is busy right now. Try again in a moment.' });
        }
        console.error('[village/sector-war]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}

// ── declare ──────────────────────────────────────────────────────────────────
type SectorFundingContext = {
    session: SectorWarSession;
    fundingPlan: WarDeclarationFundingPlan<Record<string, unknown>>;
    reservationPlan: VillageWarReservationPlan;
};

type SectorFundingOutcome =
    | { status: 'active'; session: SectorWarSession; chargedNow: boolean; cost: number }
    | { status: 'expired'; activated: boolean }
    | { status: 'insufficient'; have: number; cost: number }
    | { status: 'busy' | 'conflict' | 'stale-lease' | 'village-war' | 'taken' | 'ownership-changed' };

function sectorFundingContext(args: {
    session: SectorWarSession;
    source: WarDeclarationFundingSource;
    ownerId: string;
    now: number;
    expectedWar?: Record<string, unknown> | null;
}): SectorFundingContext {
    const generation = Math.floor(Number(args.session.declarationGeneration) || 0);
    if (!Number.isSafeInteger(generation) || generation <= 0) {
        throw new TypeError('Sector declaration generation is invalid.');
    }
    const declarationId = `sector:${args.session.id}:g${generation}`;
    const fingerprint = warDeclarationFundingFingerprint({
        policyVersion: 2,
        declarationId,
        declarationGeneration: generation,
        contestId: args.session.id,
        sector: args.session.sector,
        attackerVillage: args.session.attackerVillage,
        defenderVillage: args.session.defenderVillage,
        winCondition: args.session.winCondition,
        startedAt: args.session.startedAt,
        endsAt: args.session.endsAt,
        source: args.source,
    });
    const { declarationFunding: _funding, ...baseSession } = args.session;
    const villages = [args.session.attackerVillage, args.session.defenderVillage] as [string, string];
    const pairId = villages
        .map(normalizedWarVillage)
        .sort((left, right) => left.localeCompare(right))
        .join('-vs-');
    const warKey = sectorWarKey(args.session.id);
    return {
        session: args.session,
        fundingPlan: {
            warKey,
            declarationId,
            fingerprint,
            war: baseSession as unknown as Record<string, unknown>,
            ...(args.expectedWar === undefined ? {} : { expectedWar: args.expectedWar }),
            source: args.source,
            ownerId: args.ownerId,
            now: args.now,
            leaseMs: 30_000,
        },
        reservationPlan: {
            pairId,
            warKey,
            villages,
            generation,
            declarationId,
            fingerprint,
            source: args.source,
            ownerId: args.ownerId,
            now: args.now,
            leaseMs: 30_000,
        },
    };
}

function sealedFighterVillage(battle: ReadBattle, side: 'p1' | 'p2'): string {
    return String(battle[side]?.character?.village ?? '').trim();
}

function safeTerminalClock(battle: ReadBattle): { createdAt: number; endedAt: number } | null {
    const createdAt = battle.createdAt;
    const endedAt = battle.endedAt;
    return typeof createdAt === 'number' && Number.isSafeInteger(createdAt) && createdAt > 0
        && typeof endedAt === 'number' && Number.isSafeInteger(endedAt) && endedAt >= createdAt
        ? { createdAt, endedAt }
        : null;
}

function receiptParticipant(receipt: SectorWarResolutionReceipt, playerName: string): boolean {
    return playerName === receipt.p1Name || playerName === receipt.p2Name;
}

function sendSectorResolutionReceipt(res: VercelResponse, receipt: SectorWarResolutionReceipt) {
    return res.status(200).json({
        ok: true,
        outcome: receipt.outcome,
        attackerWon: receipt.attackerWon,
        points: receipt.points,
        attackerPoints: receipt.attackerPoints,
        defenderPoints: receipt.defenderPoints,
        replayed: true,
    });
}

async function loadTerminalSectorBattle(battleId: string): Promise<ReadBattle | null> {
    const live = await kv.get<ReadBattle>(`pvp:${battleId}`);
    // A publication fence is not a battle row: keep falling through to the
    // durable terminal snapshot rather than reading the fence as the battle.
    if (live && !pvpSessionPublicationTombstoneFor(live, battleId)) return live;
    return await loadPvpRewardRecoverySnapshot(kv, battleId);
}

async function abortChangedSectorAuthority(context: SectorFundingContext, now: number): Promise<SectorFundingOutcome> {
    const { fundingPlan } = context;
    const current = await kv.get<Record<string, unknown>>(fundingPlan.warKey);
    const marker = warDeclarationFundingMarkerFromRow(current);
    if (!marker
        || marker.status !== 'funding'
        || marker.declarationId !== fundingPlan.declarationId
        || marker.fingerprint !== fundingPlan.fingerprint) {
        return { status: 'ownership-changed' };
    }
    const reservation = await reserveWarDeclarationFunding(kv, { ...fundingPlan, now });
    if (reservation.status === 'busy') return { status: 'busy' };
    if (reservation.status === 'conflict') return { status: 'conflict' };
    if (reservation.status === 'active') return { status: 'conflict' };
    const aborted = await abortWarDeclarationFunding(
        kv,
        fundingPlan.warKey,
        reservation.row,
        'authority-changed',
        now,
    );
    if (aborted.status === 'aborted') return { status: 'ownership-changed' };
    // A pre-existing debit under changed authority must never activate a stale
    // attacker-vs-old-owner contest. New code prevents this state by making the
    // hidden funding row block every territory-owner writer; legacy/corrupt
    // occurrences fail closed for explicit administrative resolution.
    return { status: 'conflict' };
}
function territoryKey(sector: number): string {
    return `world:territory:${Math.floor(Number(sector) || 0)}`;
}

async function continueSectorDeclaration(context: SectorFundingContext): Promise<SectorFundingOutcome> {
    const { session, fundingPlan, reservationPlan } = context;
    const admission = await claimVillageWarReservations(kv, reservationPlan);
    if (admission.status === 'busy') return { status: 'busy' };
    if (admission.status === 'blocked') return { status: 'village-war' };

    try {
        return await withKvLock(sectorDeclareLockKey(session.sector), async () => {
            return withKvLock(territoryKey(session.sector), async () => {
            // The debit lands on the attacker's War Resource record. Every other
            // writer of that record (merc hires and ticks, the daily stores pass,
            // intel, Anbu skims) rewrites it whole under this lock, so a debit
            // CAS'd past them without it could be erased by the rewrite, receipt
            // and all. The village-war declaration already holds it.
            return withKvLock(fundingPlan.source.recordKey, async () => {
            // Territory ownership is declaration authority, not an advisory
            // pre-read. Share the exact writer lock and bind the owner again
            // across publication, debit, and activation. A due older contest is
            // also an in-flight ownership writer, so let it settle first.
            const authorityNow = Date.now();
            const ownerNow = await getSectorOwnerVillage(session.sector);
            if (ownerNow !== session.defenderVillage) {
                return abortChangedSectorAuthority(context, authorityNow);
            }
            // Strict scans: an unreadable contest row blocks the declaration
            // rather than vanishing from it (see SectorWarScanOptions).
            const dueOnSector = (await listUnsettledDueSectorWars(authorityNow, kv, { strict: true }))
                .some(candidate => candidate.sector === session.sector);
            if (dueOnSector) return abortChangedSectorAuthority(context, authorityNow);

            const live = await activeContestOnSector(session.sector, authorityNow, { strict: true });
            if (live) {
                const marker = warDeclarationFundingMarkerFromRow(live);
                if (live.id === session.id
                    && live.declarationGeneration === session.declarationGeneration
                    && marker?.declarationId === fundingPlan.declarationId
                    && marker.fingerprint === fundingPlan.fingerprint) {
                    return { status: 'active' as const, session: live, chargedNow: false, cost: fundingPlan.source.amount };
                }
                return { status: 'taken' as const };
            }

            // The two exact village rows bridge the last cross-protocol window.
            // Ignore only this declaration while checking for a competing
            // all-out village war immediately before row-first publication.
            const ignoreReservation = {
                declarationId: fundingPlan.declarationId,
                fingerprint: fundingPlan.fingerprint,
            };
            const [attackerNowInWar, defenderNowInWar] = await Promise.all([
                villageHasActiveWar(session.attackerVillage, ignoreReservation),
                villageHasActiveWar(session.defenderVillage, ignoreReservation),
            ]);
            if (attackerNowInWar || defenderNowInWar) return { status: 'village-war' as const };

            // Publication is deliberately NON-PLAYABLE (`funding`). Only after
            // the exact source CAS co-writes the permanent debit receipt does an
            // exact activation CAS make the contest visible to sector scans.
            const reservation = await reserveWarDeclarationFunding(kv, fundingPlan);
            if (reservation.status === 'busy') return { status: 'busy' as const };
            if (reservation.status === 'conflict') return { status: 'conflict' as const };
            const promoted = await reserveClaimedVillageWarReservations(kv, reservationPlan);
            if (promoted.status !== 'reserved') {
                // The non-playable row was just published, but the two village
                // rows could not be bound to it. No debit has run, so abort the
                // row (as the village-war declaration does) instead of leaving a
                // hidden `funding` row that blocks both villages until this exact
                // declaration happens to be retried.
                if (reservation.status === 'acquired') {
                    await abortWarDeclarationFunding(kv, fundingPlan.warKey, reservation.row, 'source-fenced', Date.now())
                        .catch((error) => console.warn('[village/sector-war] could not abort an unbound declaration row', safeLogValue(error)));
                }
                return { status: 'conflict' as const };
            }
            const settlementNow = Date.now();
            const funded = await settleReservedSectorWarDeclarationFunding(
                kv,
                fundingPlan,
                reservation,
                session.endsAt,
                settlementNow,
            );
            if (funded.status === 'expired') {
                return { status: 'expired' as const, activated: funded.activated };
            }
            if (funded.status === 'insufficient') return funded;
            if (funded.status !== 'active') return { status: funded.status } as SectorFundingOutcome;
            const active = normalizeSectorWarSession(funded.row);
            if (!active || !isSectorWarActive(active, settlementNow)) return { status: 'conflict' as const };
            const chargedNow = funded.receipt.ownerId === fundingPlan.ownerId
                && funded.receipt.debitedAt === settlementNow;
            return {
                status: 'active' as const,
                session: active,
                chargedNow,
                cost: funded.receipt.amount,
            };
            }, { failClosed: true });
            }, { failClosed: true });
        }, { failClosed: true });
    } finally {
        // `active` is the atomic hand-off to the authoritative sector scan;
        // `aborted` proves no contest exists. Funding rows keep their durable
        // reservations, so a crash cannot reopen the village-war race.
        await releaseVillageWarReservations(
            kv,
            reservationPlan,
            'sector-published',
            Date.now(),
        ).catch(() => undefined);
    }
}

async function sendSectorFundingOutcome(
    res: VercelResponse,
    outcome: SectorFundingOutcome,
    session: SectorWarSession,
    intel?: { tier: IntelTier; baseCost: number },
) {
    if (outcome.status === 'taken') return res.status(409).json({ error: declineMessage('already-contested') });
    if (outcome.status === 'village-war') {
        return res.status(409).json({ error: 'One of those villages entered an active village war.' });
    }
    if (outcome.status === 'ownership-changed') {
        return res.status(409).json({ error: 'That sector changed owners while the declaration was settling.' });
    }
    if (outcome.status === 'expired') {
        if (outcome.activated) await settleDueSectorWars();
        return res.status(409).json({ error: 'That sector-war declaration window expired before it could activate.' });
    }
    if (outcome.status === 'insufficient') {
        return res.status(400).json({ error: `Declaring this sector war costs ${outcome.cost} War Resources.` });
    }
    if (outcome.status !== 'active') {
        return res.status(503).json({ error: 'Sector-war funding is still settling. Try again.' });
    }
    if (outcome.chargedNow) {
        logWarEvent('contest-declared', {
            contestId: outcome.session.id,
            instance: sectorWarInstanceTag(outcome.session),
            sector: outcome.session.sector,
            attackerVillage: outcome.session.attackerVillage,
            defenderVillage: outcome.session.defenderVillage,
            winCondition: outcome.session.winCondition,
            cost: outcome.cost,
            endsAt: outcome.session.endsAt,
        });
    }
    // Receipts below are keyed on the contest INSTANCE (sectorWarInstanceTag), not
    // the bare generation: a defended war's record ages out a day after it
    // settles, and the next siege of that sector starts again at generation 1,
    // so a `:g1` receipt still sitting in the capped herald feed, the clan's
    // notices or the telemetry list silently swallowed the new war's.
    const instance = sectorWarInstanceTag(outcome.session);
    if (outcome.cost > 0) {
        void recordWarEcoEvent({
            eventId: `declare:${session.id}:${instance}`,
            village: session.attackerVillage,
            kind: 'wr.spend.declare',
            amount: outcome.cost,
            meta: `sector:${session.sector}`,
        });
    }
    // World Herald: the declaration is durable, so let every village hear the
    // drums. A replayed/recovered declaration has the same instance, so it never
    // re-announces. Best-effort.
    {
        const live = outcome.session;
        try {
            await announce({
                type: 'sector_war_declared',
                importance: 'high',
                title: 'War Drums',
                message: `${live.attackerVillage} has declared war on Sector ${live.sector}, held by ${live.defenderVillage}. The contest runs 72 hours.`,
                village: live.attackerVillage,
                meta: { sector: live.sector, contestId: live.id, attackerVillage: live.attackerVillage, defenderVillage: live.defenderVillage, endsAt: live.endsAt },
            }, { receiptId: `sector-war-declared:${live.id}:${instance}` });
        } catch { /* announcements never fail the declaration */ }
    }
    // The world-wide herald above is the public drumbeat; this is the private
    // notice to the CLAN that actually holds the sector, which is a different
    // audience with a different call to action. Both fire; neither may fail the
    // declaration.
    await notifyTerritoryClanOfSectorWar(outcome.session).catch((error) => {
        console.error('[sector-war] clan owner notice failed:', safeLogValue(error));
    });
    return res.status(200).json({
        ok: true,
        cost: outcome.chargedNow ? outcome.cost : 0,
        alreadyOpen: !outcome.chargedNow,
        // Village Stores — Intel: which tier discounted this declare and the base
        // it reduced 250 WR to (the comeback multiplier then applied on top).
        intelTier: intel?.tier ?? 'none',
        intelBaseCost: intel?.baseCost ?? SECTOR_WAR_WR,
        // The declarer is the attacking village's own member.
        contest: projectSectorWarForClient(outcome.session, outcome.session.attackerVillage),
    });
}

/**
 * A declaration-funding fault: the war chest's bookkeeping for this sector could
 * not be trusted, so nothing was charged and nothing was written.
 *
 * The player gets ONE plain sentence telling them what happened and what to do;
 * the diagnostic code and context go to the SERVER LOG, never the response body.
 * (These used to read "Sector-war funding fingerprint is invalid; an
 * administrator must inspect it." straight into a Kage's face.)
 */
function declarationFault(res: VercelResponse, code: string, message: string, detail: Record<string, unknown>): VercelResponse {
    // Serialized first: safeLogValue stringifies, and an object printed as
    // "[object Object]", which hid every one of these diagnostics.
    console.warn('[village/sector-war] declaration-fault', safeLogValue(JSON.stringify({ code, ...detail }), 600));
    return res.status(503).json({ error: message, code });
}

async function notifyTerritoryClanOfSectorWar(session: SectorWarSession): Promise<void> {
    const territory = await kv.get<Record<string, unknown>>(territoryKey(session.sector));
    const ownerClan = String(territory?.ownerClan ?? '').trim();
    if (!ownerClan) return;
    // Keyed on the instance, not the bare generation (see sendSectorFundingOutcome).
    const noticeId = `sector-war:${session.id}:${sectorWarInstanceTag(session)}`;
    const clanKey = clanRecordKey(ownerClan);
    await withKvLock(clanKey, async () => {
        const clan = await kv.get<Record<string, unknown>>(clanKey);
        if (!clan) return;
        const existing = Array.isArray(clan.notices)
            ? clan.notices.filter((notice): notice is Record<string, unknown> => !!notice && typeof notice === 'object')
            : [];
        if (existing.some((notice) => notice.id === noticeId)) return;
        const notice: Record<string, unknown> = {
            id: noticeId,
            type: 'guard',
            title: `Sector ${session.sector} is under siege`,
            body: `${session.attackerVillage} opened a 72-hour sector war against ${session.defenderVillage}. If the attacker finishes ahead, your clan loses this sector. Rally defenders before ${new Date(session.endsAt).toLocaleString('en-US', { timeZone: 'UTC' })} UTC.`,
            author: 'System',
            authorRole: 'System',
            createdAt: session.startedAt,
            pinned: true,
            sector: session.sector,
        };
        const notices = [notice, ...existing]
            .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
                || Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0))
            .slice(0, 24);
        const next = { ...clan, notices };
        if (!(await kv.compareSet(clanKey, clan, next))) throw new Error('sector-war-clan-notice-conflict');
    }, { failClosed: true });
}

async function doDeclare(req: VercelRequest, res: VercelResponse, identity: Identity, playerName: string, body: Record<string, unknown>) {
    const village = typeof body.village === 'string' ? body.village.trim() : ''; // attacker
    const sector = Math.floor(Number(body.sector) || 0);
    // Cinderhold (NPC) declares only through the admin-approved proposal
    // (api/_npc-village-war.ts), which arrives here as an admin; nobody holds
    // its Kage seat, so the seated-Kage check below refuses everyone else.
    if (!isSectorWarVillage(village)) return res.status(400).json({ error: 'Not a war village.' });
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'sector-war-declare', 20, 60_000, identity.name))) return;

    // Settle anything whose 72 hours just closed BEFORE reading ownership: a due
    // war on this very sector may be about to flip it, and declaring over an
    // unsettled record would erase a finished war's verdict.
    await settleDueSectorWars();

    const defender = await getSectorOwnerVillage(sector);
    if (!defender) return res.status(409).json({ error: 'That sector has no current owner. It must be seeded first.' });
    // With Cinderhold switched off (or no session tokens, so no NPC can act)
    // its shinobi are gone from the world, so no new war may be opened with it
    // on either side.
    if (npcVillageClosed() && (isNpcVillage(village) || isNpcVillage(defender))) {
        return res.status(409).json({ error: 'Cinderhold is closed on this server, so no war can be declared with it.' });
    }

    // Hidden funding rows are keyed by their SEALED defender. Discover them by
    // sector+attacker, not by the current owner-derived contest id: ownership may
    // have changed while the original process was down, in which case recovery
    // must exact-abort/fence the old authority rather than strand it forever.
    const pendingFunding = (await listFundingSectorWars(kv, { strict: true }))
        .filter(candidate => candidate.sector === sector && candidate.attackerVillage === village);
    if (pendingFunding.length > 1) {
        return declarationFault(res, 'multiple-funding-rows',
            'Another declaration on this sector is still being settled. Nothing was spent. Try again in a few minutes, and tell an administrator if it keeps happening.',
            { sector, village, rows: pendingFunding.length });
    }
    const pendingSession = pendingFunding[0];
    if (pendingSession) {
        const pendingMarker = pendingSession.declarationFunding;
        if (!pendingMarker
            || pendingMarker.source.kind !== 'war-resources'
            || pendingMarker.source.recordKey !== villageWarKey(village)
            || pendingMarker.source.accountId !== village) {
            return declarationFault(res, 'funding-identity-invalid',
                'Your village war chest could not be verified for this declaration, so nothing was spent. Try again in a few minutes.',
                { sector, village, sectorWarId: pendingSession.id, sourceKind: pendingMarker?.source.kind ?? null });
        }
        const resumed = sectorFundingContext({
            session: pendingSession,
            source: pendingMarker.source,
            ownerId: newWarDeclarationFundingOwnerId(),
            now: Date.now(),
        });
        if (resumed.fundingPlan.declarationId !== pendingMarker.declarationId
            || resumed.fundingPlan.fingerprint !== pendingMarker.fingerprint) {
            return declarationFault(res, 'funding-fingerprint-mismatch',
                'This declaration no longer matches your village war chest, so nothing was spent. Try again in a few minutes.',
                { sector, village, sectorWarId: pendingSession.id, expected: pendingMarker.declarationId, got: resumed.fundingPlan.declarationId });
        }
        return sendSectorFundingOutcome(res, await continueSectorDeclaration(resumed), pendingSession);
    }

    // The last war on this sector is past its whistle but still inside the
    // settlement grace: its verdict may yet flip the sector, so it still owns
    // it. (The locked check in continueSectorDeclaration would refuse this
    // too, but as "changed owners", which is not what happened.)
    if ((await listUnsettledDueSectorWars(Date.now(), kv, { strict: true })).some((due) => due.sector === sector)) {
        return res.status(409).json({ error: 'The last war on this sector is still being settled. Try again in a few minutes.' });
    }

    const contestId = sectorWarId(sector, village, defender);
    const contestKey = sectorWarKey(contestId);
    const rawContest = await kv.get<Record<string, unknown>>(contestKey);
    const storedMarker = warDeclarationFundingMarkerFromRow(rawContest);
    const storedSession = rawContest ? normalizeSectorWarSession(rawContest) : null;
    if (rawContest && Object.prototype.hasOwnProperty.call(rawContest, WAR_DECLARATION_FUNDING_FIELD) && !storedMarker) {
        return declarationFault(res, 'funding-state-invalid',
            'This sector’s war record is in an unusual state and was left untouched. Try again in a few minutes.',
            { sector, village, contestId });
    }

    if (!identity.admin && !(await isSeatedKage(village, playerName))) {
        return res.status(403).json({ error: 'Only the seated Kage can declare a sector war.' });
    }

    // Live held count (NOT the static home table) so the comeback discount can
    // actually fire for a village that has been pushed off the map.
    const attackerSectorsHeld = await heldSectorsForVillage(village);
    // Village Stores — Intel: mapped (250) → 175 WR base, infiltrated (500) → 125,
    // applied BEFORE the comeback multiplier. Read failure = full price.
    const intel = await sectorIntelFor(village, sector).catch(() => ({ points: 0, tier: 'none' as IntelTier }));
    const intelBaseCost = intelDeclareCost(SECTOR_WAR_WR, intel.tier);
    const atkKey = villageWarKey(village);
    const [attackerInWar, defenderInWar, existing, atkRecord, defRaw, mySieges] = await Promise.all([
        villageHasActiveWar(village),
        // Cinderhold too (Push 4b): it fights village wars now, so a sector war
        // on its land waits out its village war like any village's.
        isSectorWarVillage(defender) ? villageHasActiveWar(defender) : Promise.resolve(false),
        activeContestOnSector(sector, Date.now(), { strict: true }),
        kv.get<Record<string, unknown>>(atkKey),
        isSectorWarVillage(defender) ? kv.get<Record<string, unknown>>(villageWarKey(defender)) : Promise.resolve(null),
        activeSectorWarsForVillage(village, Date.now(), { strict: true })
            .then((all) => all.filter((c) => c.attackerVillage === village).length),
    ]);
    // A lingering FAILED record (expired/abandoned, not a capture) for this exact
    // attacker+sector is the re-siege cooldown — its TTL is the clock.
    const priorFailedSiegeActive = !!storedSession && !storedSession.flipped && !!storedSession.expiredAt;
    const attackerRecord = normalizeVillageWarRecord(village, atkRecord ?? undefined);
    const defenderRecord = isSectorWarVillage(defender) ? normalizeVillageWarRecord(defender, defRaw ?? undefined) : null;
    // The HOLDER's rules for the sector decide the war, home sector or captured
    // (owner ruling 2026-10-08), and both are sealed into the contest now: a
    // mid-war change of win-condition or terrain moves nothing for this war.
    const sectorRules = sectorConfigFor(defenderRecord ?? normalizeVillageWarRecord(defender, undefined), sector);
    // One exception (owner ruling 2026-11-11, "Cinderhold retakes it"):
    // Cinderhold taking back one of its own home sectors (68-74) fights it in
    // Combat whatever the holder set, because its shinobi win wars by duelling
    // and striking (api/_npc-war-party.ts presses Combat wars). Every other
    // war, a player's anywhere included, keeps the holder's rule.
    const winCondition: WinCondition = npcReclaimsHomeSector(village, sector) ? 'combat' : sectorRules.winCondition;

    const check = canDeclareSectorWar({
        attackerVillage: village,
        defenderVillage: defender,
        sector,
        sectorOwnerVillage: defender,
        winCondition,
        attackerInActiveVillageWar: attackerInWar,
        defenderInActiveVillageWar: defenderInWar,
        contestAlreadyActive: !!existing,
        attackerWr: attackerRecord.warResources,
        attackerSectorsHeld,
        attackerActiveSieges: mySieges,
        priorFailedSiegeActive,
        allowedWinConditions: WIRED_WIN_CONDITIONS,
        baseCost: intelBaseCost,
    });
    if (!check.ok) return res.status(declineStatus(check.error)).json({ error: declineMessage(check.error, check.cost) });
    if (rawContest && !storedSession) {
        return declarationFault(res, 'existing-state-invalid',
            'This sector’s war record could not be read and was left untouched. Try again in a few minutes.',
            { sector, village, contestId });
    }

    const priorGeneration = Math.floor(Number(storedSession?.declarationGeneration) || 0);
    const generation = priorGeneration + 1;
    if (!Number.isSafeInteger(generation) || generation <= 0) {
        return declarationFault(res, 'generation-exhausted',
            'This sector has been declared on too many times to record another war. An administrator has to reset it.',
            { sector, village, contestId, priorGeneration });
    }
    const now = Date.now();
    const session: SectorWarSession = {
        ...newSectorWarSession({ sector, attackerVillage: village, defenderVillage: defender, winCondition, terrain: sectorRules.terrain, now }),
        declarationGeneration: generation,
    };
    if (!isNpcVillage(village) && !isNpcHomeSector(sector) && !isDeathsGateStronghold(sector)
        && process.env.DISABLE_STRONGHOLD_SIEGE !== '1' && hushInfiltrationEnabled()) {
        const { entries } = await readPublicPlayerIndex({ backfill: false, logContext: 'sector-declaration' });
        let active = 0;
        for (const [name, entry] of entries) {
            if (isPublicPlayerIndexKey(name) && !isNpcAccount(name) && entry.village === village
                && entry.level >= STRONGHOLD_MIN_LEVEL && entry.lastSeen >= now - 7 * 86400_000 && entry.lastSeen <= now) active++;
        }
        session.infiltration = newInfiltration(active);
    }
    const source: WarDeclarationFundingSource = {
        kind: 'war-resources',
        recordKey: atkKey,
        accountId: village,
        amount: check.cost,
    };
    const context = sectorFundingContext({
        session,
        source,
        ownerId: newWarDeclarationFundingOwnerId(),
        now,
        expectedWar: rawContest,
    });
    return sendSectorFundingOutcome(res, await continueSectorDeclaration(context), session, { tier: intel.tier, baseCost: intelBaseCost });
}

// ── attack (register a battle → mint the single-use token) ────────────────────
// Either warring side may register a battle they fought over the sector (so the
// defender's wins count for regen, §17.6). The token records the CONTEST's
// villages, so resolve maps the authoritative winner by village regardless of
// who registered — an attacker can't suppress the defender's regen by only
// reporting their own wins.
async function doAttack(req: VercelRequest, res: VercelResponse, identity: Identity, playerName: string, body: Record<string, unknown>) {
    const sector = Math.floor(Number(body.sector) || 0);
    const battleId = String(body.battleId ?? '').trim();
    if (!battleId) return res.status(400).json({ error: 'Missing battleId.' });
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'sector-war-attack', 40, 60_000, identity.name))) return;

    const contest = await activeContestOnSector(sector);
    // Most world PvP is not part of a Combat sector contest. Registration is
    // still an idempotent prerequisite for the client, so absence is a
    // canonical success/no-op rather than a permanent completion error.
    //
    // `reason` distinguishes the two very different no-ops behind that shared
    // 200. Without it the client could not tell "there is no war here" from
    // "this sector's war is fought with decks, so the punches you just threw
    // scored nothing" — and it told the player neither, which is the whole
    // reason a Card/Pet sector silently ate world PvP.
    if (!contest) {
        return res.status(200).json({ ok: true, registered: false, battleId, noContest: true, reason: 'no-contest' });
    }
    if (contest.winCondition !== 'combat') {
        return res.status(200).json({
            ok: true, registered: false, battleId, noContest: true,
            reason: 'win-condition', winCondition: contest.winCondition, sectorWarId: contest.id,
        });
    }
    const { attackerVillage, defenderVillage } = contest;

    // The battle must be a real PvP session fought between a member of the
    // attacking village and a member of the defending village (the sanctioned
    // sector-attack). We seal the contest binding into the token; resolve trusts
    // only the authoritative session winner.
    const battle = await kv.get<ReadBattle>(`pvp:${battleId}`);
    if (!battle) return res.status(404).json({ error: 'Battle session not found or expired.' });
    if (!identity.admin && battle.rewardAuthority !== 'world') {
        return res.status(409).json({ error: 'That battle is not an authorized world-sector match.' });
    }
    if (!Number.isSafeInteger(battle.createdAt) || battle.createdAt < contest.startedAt) {
        return res.status(409).json({ error: 'That battle predates this sector war.' });
    }
    // The battle's sector is the one the server sealed at creation (both
    // fighters were present there), never the body's. A token bound to another
    // sector is refused by the terminal continuation, which used to leave both
    // fighters unable to finish the battle, claim, or start another for the
    // token's whole life. Not this sector's battle, so a no-op, like any other.
    if (pvpWorldBattleSector(battle) !== sector) {
        return res.status(200).json({ ok: true, registered: false, battleId, noContest: true, reason: 'other-sector' });
    }
    const p1 = safeName(battle.p1?.name ?? '');
    const p2 = safeName(battle.p2?.name ?? '');
    if (!p1 || !p2) return res.status(409).json({ error: 'That battle is not a two-fighter PvP session.' });
    if (!identity.admin && identity.name !== p1 && identity.name !== p2) {
        return res.status(403).json({ error: 'Only a fighter in that battle may register it for the sector war.' });
    }
    const v1 = sealedFighterVillage(battle, 'p1');
    const v2 = sealedFighterVillage(battle, 'p2');
    if (v1 === v2 || !(v1 === attackerVillage || v2 === attackerVillage) || !(v1 === defenderVillage || v2 === defenderVillage)) {
        return res.status(200).json({ ok: true, registered: false, battleId, noContest: true, reason: 'not-contest-villages' });
    }

    const existingToken = await loadSectorWarToken(battleId);
    if (existingToken) {
        const exactBinding = existingToken.sectorWarId === contest.id
            && existingToken.sector === sector
            && existingToken.p1Name === p1
            && existingToken.p2Name === p2
            && existingToken.p1Village === v1
            && existingToken.p2Village === v2;
        if (!exactBinding) return res.status(409).json({ error: 'That battle is already bound to a different sector contest.' });
        return res.status(200).json({ ok: true, registered: true, replayed: true, battleId, sectorWarId: contest.id });
    }

    // Seal the DEFENDER's chosen sector terrain into the fight as its biome, so the
    // home-terrain school bonus actually applies (+10% to the terrain's jutsu school
    // via api/pvp/move.ts terrainMultiplier — §17.3 "defender home advantage"; the
    // valid terrains forest/snow/volcano/shadow are exactly the buffed biomes, central
    // is neutral). This is server-authoritative and runs at battle registration —
    // BEFORE any move resolves and reads session.biome — so an attacker can't dodge
    // the defender's home terrain by opening the duel on a biome that suits their own
    // school. Registration is fail-closed: the fight stays unsanctioned unless
    // the authoritative terrain and durable contest token are both sealed first.
    const battleKey = `pvp:${battleId}`;
    const lockKey = `${battleKey}:lock`;
    const lockToken = `sector-war:${randomUUID()}`;
    let lockResult: unknown = null;
    for (let attempt = 0; attempt < 4; attempt++) {
        lockResult = await kv.set(lockKey, lockToken, { nx: true, ex: 3 } as never);
        if (lockResult) break;
        if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)));
    }
    if (!lockResult) return res.status(503).json({ error: 'That battle is busy; retry registration before making a move.' });

    try {
        const fresh = await kv.get<ReadBattle>(battleKey);
        const freshP1 = safeName(fresh?.p1?.name ?? '');
        const freshP2 = safeName(fresh?.p2?.name ?? '');
        if (!fresh || freshP1 !== p1 || freshP2 !== p2) {
            return res.status(409).json({ error: 'Battle participants changed before registration completed.' });
        }
        if (!identity.admin && fresh.rewardAuthority !== 'world') {
            return res.status(409).json({ error: 'Battle authorization changed before registration completed.' });
        }
        const pristine = fresh.status === 'active'
            && Number(fresh.round) === 1
            && Number(fresh.actionsThisTurn) === 0
            && (!Array.isArray(fresh.recentMoveTokens) || fresh.recentMoveTokens.length === 0)
            && Array.isArray(fresh.log)
            && fresh.log.length === 1;
        if (!pristine) {
            return res.status(409).json({ error: 'Register the sector-war battle before either fighter makes a move.' });
        }

        // The terrain sealed into the contest at declaration; a war declared
        // before that reads the holder's current setting.
        const terrain = contest.terrain ?? sectorConfigFor(
            normalizeVillageWarRecord(defenderVillage, (await kv.get<Record<string, unknown>>(villageWarKey(defenderVillage))) ?? undefined),
            sector,
        ).terrain;
        if (terrain && fresh.biome !== terrain) {
            // Through the shared PvP commit so the terrain write bumps
            // stateRevision like every other session writer: a client already
            // holding revision 1 must see this row as newer, not as a conflict.
            const committed = await commitPvpSessionMutation(kv, battleKey, fresh, { ...fresh, biome: terrain });
            if (committed.status !== 'committed') {
                return res.status(503).json({ error: 'Battle advanced before terrain registration completed; retry.' });
            }
        }

        await mintSectorWarToken(newSectorWarBattleToken({
            battleId,
            sectorWarId: contest.id,
            sector,
            attackerVillage,
            defenderVillage,
            registeredBy: playerName,
            winCondition: 'combat',
            p1Name: p1,
            p2Name: p2,
            p1Village: v1,
            p2Village: v2,
            biome: terrain || fresh.biome || 'central',
            now: battle.createdAt,
        }));
    } finally {
        await kv.delIfEqual(lockKey, lockToken);
    }
    return res.status(200).json({ ok: true, registered: true, battleId, sectorWarId: contest.id });
}

// ── resolve (apply the authoritative outcome; flip on capture) ─────────────────
async function doResolve(req: VercelRequest, res: VercelResponse, identity: Identity, playerName: string, body: Record<string, unknown>) {
    const battleId = String(body.battleId ?? '').trim();
    if (!battleId) return res.status(400).json({ error: 'Missing battleId.' });
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'sector-war-resolve', 40, 60_000, identity.name))) return;

    const priorResolution = await loadSectorWarResolutionReceipt(battleId);
    if (priorResolution) {
        if (!identity.admin && !receiptParticipant(priorResolution, playerName)) {
            return res.status(403).json({ error: 'Only a fighter in that battle may replay its sector result.' });
        }
        return sendSectorResolutionReceipt(res, priorResolution);
    }

    const battle = await loadTerminalSectorBattle(battleId);
    const clock = battle ? safeTerminalClock(battle) : null;
    if (!battle || battle.status !== 'done' || !battle.winner || !clock) {
        return res.status(409).json({ error: 'Battle is not a valid finished PvP session.' });
    }
    if (battle.rewardAuthority !== 'world' || !pvpSessionMayScoreWar(battle)) {
        return res.status(409).json({ error: 'The battle was not authorized for world progression.' });
    }
    const battleP1 = safeName(battle.p1?.name ?? '');
    const battleP2 = safeName(battle.p2?.name ?? '');
    if (!battleP1 || !battleP2) return res.status(409).json({ error: 'Battle participants are invalid.' });
    if (!identity.admin && playerName !== battleP1 && playerName !== battleP2) {
        return res.status(403).json({ error: 'Only a fighter in that battle may resolve its sector result.' });
    }

    // The authority is pvp/_sector-war-continuation.ts, so this route and the
    // terminal replay share one server-owned path (an inline resolver used to
    // sit here, commented out, long after it stopped being the truth).
    const canonical = await settlePvpSectorWarContinuation(battle);
    return sendSectorResolutionReceipt(res, canonical);
}

// ── garrison-start (assault the sector's Anbu when no defender turns up) ──────
// The liveness fallback (§17.6). Every win-condition needs a live online enemy,
// so at a small population a contested sector could sit unplayable — an attacker
// pays the WR to declare and then has nobody to fight. A held sector is not empty
// though: what remains when the defence stops showing up is its GARRISON — and
// per owner ruling, that garrison IS the defending village's real appointed Anbu
// (their actual equipped jutsu/gear/weapons/items, sealed once per UTC day —
// api/_hush-infiltration-store.ts, reused verbatim), not a generic bot.
//
// SERVER-AUTHORITATIVE: the fight is a genuine multi-turn Solo PvE session
// (api/_sector-war-garrison-encounter.ts) resolved over /solo-pve/action, the
// same engine every other AI encounter uses, so the client can neither report
// nor influence the outcome. Unlocks only after GARRISON_UNLOCK_IDLE_MS with no
// LIVE battle, and a single real defender turning up re-locks it — a village
// that defends never meets the garrison at all.
//
// The attacker's OWN assault on this sector is handled before any of those
// gates: one still being fought resumes (a refresh, or the garrison re-locking
// mid-fight, must never strand it), and one that FINISHED without ever being
// reported is settled now — score and physical cost, exactly once — and its
// result returned instead of a new assault. It used to be silently orphaned.
async function doGarrisonStart(req: VercelRequest, res: VercelResponse, identity: Identity, playerName: string, body: Record<string, unknown>) {
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'sector-war-garrison-start', 12, 60_000, identity.name))) return;
    if (!identity.admin && await findTowerBattleStartConflict([playerName])) {
        return res.status(409).json(towerBattleActiveErrorBody());
    }
    const sector = Math.floor(Number(body.sector) || 0);
    if (!sector) return res.status(400).json({ error: 'Missing sector.' });

    const { resumeRunId } = body;
    if (resumeRunId !== undefined && (typeof resumeRunId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(resumeRunId))) {
        return res.status(400).json({ error: 'Invalid assault reference.' });
    }
    const activeKey = garrisonActiveRunKey(playerName, sector);
    const started = await withKvLock(activeKey, async () => {
        const existing = await existingGarrisonAssault(activeKey, playerName, identity, sector, resumeRunId);
        if (existing) return existing;
        if (resumeRunId) return { status: 409, body: { error: 'This assault is no longer active. Check the War Map.' } };

        const contest = await activeContestOnSector(sector);

        if (!contest) return { status: 409 as const, body: { error: 'No active sector war on that sector.' } };
        if (contest.winCondition !== 'combat') {
            return { status: 409 as const, body: { error: 'Only a Combat sector has a garrison to assault.' } };
        }
        if (npcVillageWarFrozen(contest)) {
            return { status: 409 as const, body: { error: 'Cinderhold is closed on this server, so this war is on hold.' } };
        }
        // Must be an attacker; the defence has no garrison to assault on its own sector.
        if (!identity.admin && (await villageOf(playerName)) !== contest.attackerVillage) {
            return { status: 403 as const, body: { error: 'Only the attacking village can assault the garrison.' } };
        }

        const now = Date.now();
        if (!isGarrisonAssaultable(contest, now)) {
            if (contest.infiltration) return { status: 409 as const, body: { error: 'Complete the stronghold infiltration orders to draw out the Anbu.' } };
            const lastLive = Math.max(contest.lastLiveBattleAt ?? 0, contest.startedAt);
            const mins = Math.max(1, Math.ceil((GARRISON_UNLOCK_IDLE_MS - (now - lastLive)) / 60_000));
            return { status: 409 as const, body: {
                error: `The defence is still contesting this sector. The garrison can be assaulted in ${mins} min if no defender fights.`,
            } };
        }

        // Every fight this player is holding is settled before the assault is
        // sealed from the save, so it is never fought on HP an earlier fight
        // already spent (api/pve/_held-fights.ts). It runs after the gates
        // above, so an assault refused there ends no open fight.
        const held = await settleHeldFights(playerName);
        if (!held.ok) return { status: held.status, body: { error: held.error, errorCode: held.reason } };

        const rec = await augmentSaveWithForgedDefs(await kv.get<Record<string, unknown>>(`save:${playerName}`));
        const char = rec?.character as Record<string, unknown> | undefined;
        if (!char) return { status: 404 as const, body: { error: 'Your save was not found.' } };

        // An assault already on the board resumed above; a NEW one is not
        // sealed for a hospitalized attacker. buildGarrisonEncounter seeds the
        // attacker from the save's CURRENT HP, so it would start them at zero
        // and spend the garrison window on a fight they cannot play.
        if (!identity.admin && isIncapacitated(char)) {
            return { status: 409 as const, body: { error: 'You are in the hospital. Recover before starting a fight.', errorCode: 'hospitalized' } };
        }

        // Defenders: the village's appointed Anbu in rotation order, then its
        // seated Kage (also a real appointed leader) — the first of them with a
        // sealable save holds the garrison. Shared with the Card and Pet
        // garrisons (api/_sector-war-garrison-defender.ts), so one Anbu who
        // cannot be prepared never leaves the garrison unassaultable while the
        // rest of the village stands ready.
        const fielded = await fieldGarrisonDefender(contest.defenderVillage, (slug) => getOrSealHushSnapshot(contest.defenderVillage, slug));
        if (!fielded.ok) {
            return { status: 409 as const, body: { error: fielded.reason === 'no-defender'
                ? NO_GARRISON_DEFENDER_ERROR
                : 'No defending Anbu could be prepared. Try again shortly.' } };
        }
        const snapshot = fielded.fielded;

        // The terrain sealed into the contest at declaration (the holder's
        // current setting for a war declared before that).
        const terrain: string = contest.terrain ?? sectorConfigFor(
            normalizeVillageWarRecord(contest.defenderVillage, (await kv.get<Record<string, unknown>>(villageWarKey(contest.defenderVillage))) ?? undefined),
            sector,
        ).terrain;
        const attackerCharacter = hydrateCharacterFromSave(char, {}, rec ?? null, await loadAdminCombatContent());

        const runId = `garrison-${randomUUID().replace(/-/g, '')}`;
        // Masked, like Anbu Infiltration's own defender, and numbered by roster
        // position (owner ruling) so a returning attacker can tell whether they
        // face the same Anbu again or a rotation.
        const maskedHushName = maskedGarrisonDefenderName(contest.defenderVillage, fielded.defender, fielded.appointees);
        const session = buildGarrisonEncounter({
            runId, now,
            attacker: { slug: playerName, name: String(char.name ?? playerName), character: attackerCharacter, itemCharges: sealItemCharges(attackerCharacter, char) },
            hush: { slug: snapshot.slug, name: maskedHushName, character: snapshot.character },
            terrain, sector, contestId: contest.id,
            attackerVillage: contest.attackerVillage, defenderVillage: contest.defenderVillage,
            // The sector's sky, as the human sector-war duel this stands in for seals it.
            weather: await sealedSectorWeather(sector, now),
        });
        const run: GarrisonRun = {
            runId, attackerName: playerName, attackerVillage: contest.attackerVillage,
            sector, contestId: contest.id, defenderVillage: contest.defenderVillage,
            hushSlug: snapshot.slug, hushName: maskedHushName, terrain,
            createdAt: now,
            startState: 'ready',
        };
        try {
            await writeSoloPveSession(session);
            await writeGarrisonRun(run);
            await alertSectorPreparation(contest, runId, 'combat', now).catch(() => undefined);
            await kv.set(activeKey, runId, { ex: GARRISON_RUN_TTL });
        } catch (error) {
            // Without the active pointer the assault can never be resumed, and
            // its session would hold the attacker "in battle" until it lapsed.
            await discardFailedStart({ playerName, sessionId: runId, keys: [garrisonRunKey(runId)] });
            throw error;
        }
        return { status: 200 as const, body: {
            ok: true, replayed: false, runId, sector, contestId: contest.id,
            defenderVillage: contest.defenderVillage, hush: { name: maskedHushName }, session,
        } };
    }, { failClosed: true, ttlSec: 30 });
    return res.status(started.status).json(started.body);
}

type GarrisonStartReply = { status: number; body: Record<string, unknown> };

/**
 * The assault `playerName` already has on this sector, if its pointer still
 * binds one. Called under the active-run lock, ahead of every start gate:
 *
 *   - still being fought → resume it, and re-arm the run's TTL. Whatever has
 *     happened to the war since (a defender re-locking the garrison, the war
 *     ending), a fight that was legitimately started is never stranded; the
 *     settle reads the battle's own clock to decide whether it still scores.
 *   - lapsed (left idle past its window) → terminalize it as the walk-out it
 *     is, from the session's own evidence, then settle it below.
 *   - finished but never reported → settle it now, through the same exactly-
 *     once settle garrison-resolve uses, and return THAT result
 *     (`settledPrevious`) instead of opening another assault.
 *
 * null means there is nothing to resume, and a new assault may be considered.
 */
async function existingGarrisonAssault(
    activeKey: string, playerName: string, identity: Identity, sector: number, resumeRunId?: string,
): Promise<GarrisonStartReply | null> {
    const current = await kv.get<string>(activeKey);
    const runId = resumeRunId ?? current;
    if (!runId) return null;
    // Renewal must never overwrite a settlement recorded while the screen was reloading.
    return withKvLock(garrisonRunKey(runId), () =>
        resumeGarrisonLocked(activeKey, playerName, identity, sector, runId, current === runId, !!resumeRunId),
    { failClosed: true, ttlSec: 30 });
}

async function resumeGarrisonLocked(
    activeKey: string, playerName: string, identity: Identity, sector: number,
    activeRunId: string, isCurrent: boolean, requested: boolean,
): Promise<GarrisonStartReply | null> {
    const activeRun = await readGarrisonRun(activeRunId);
    if (!activeRun || activeRun.runId !== activeRunId || activeRun.attackerName !== playerName || activeRun.sector !== sector) {
        if (requested) return { status: 404, body: { error: 'This assault could not be found. Check the War Map.' } };
        await kv.del(activeKey);
        return null;
    }
    const identityOf = { runId: activeRunId, sector, contestId: activeRun.contestId, defenderVillage: activeRun.defenderVillage, hush: { name: activeRun.hushName } };
    if (requested && activeRun.settlement) {
        return { status: 200, body: { ok: true, settledPrevious: true, ...identityOf, result: activeRun.settlement.response } };
    }
    if (!isCurrent) return null;
    let activeSession = await readSoloPveSession(activeRunId);
    if (activeRun.settlement || !garrisonSessionMatches(activeRun, activeSession)) {
        await kv.del(activeKey);
        return null;
    }
    if (isSoloPveSessionLapsed(activeSession)) {
        const lapsed = await terminalizeLapsedSoloPveSession(activeRunId);
        if (lapsed.ok && lapsed.session) activeSession = lapsed.session;
    }
    if (activeSession.status === 'done') {
        const settled = await settleGarrisonRunLocked(activeRunId, { name: playerName, admin: identity.admin });
        // Never trap the attacker behind a run that cannot settle: the pointer
        // goes either way, and the run itself stays for garrison-resolve.
        await kv.del(activeKey);
        if (settled.status !== 200) return settled;
        return { status: 200, body: { ok: true, settledPrevious: true, ...identityOf, result: settled.body } };
    }
    await writeGarrisonRun(activeRun);
    await kv.set(activeKey, activeRunId, { ex: GARRISON_RUN_TTL });
    return { status: 200, body: { ok: true, replayed: true, ...identityOf, session: activeSession } };
}

// ── garrison-resolve (apply the authoritative solo-pve outcome to the contest) ─
// The settle itself is api/_sector-war-garrison-settle.ts, shared with the
// garrison-start catch-up above and with the Solo-PvE terminal hook
// (api/solo-pve/action.ts, state.ts), which settles the fight the moment it
// ends — so this call is usually a replay of an answer already cached.
async function doGarrisonResolve(req: VercelRequest, res: VercelResponse, identity: Identity, playerName: string, body: Record<string, unknown>) {
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'sector-war-garrison-resolve', 20, 60_000, identity.name))) return;
    const runId = String(body.runId ?? '').trim();
    if (!runId) return res.status(400).json({ error: 'Missing runId.' });

    const reply = await settleGarrisonRun(runId, { name: playerName, admin: identity.admin });
    return res.status(reply.status).json(reply.body);
}

// ── abandon (the attacking Kage calls off their own siege) ────────────────────
// The counterpart to the village war's "call peace". Without it a Kage who
// mis-declared had to wait out the idle timeout before that sector — or a village
// war — could be opened again. Only the ATTACKER may withdraw: letting a defender
// dismiss a siege would be free defence.
async function doAbandon(req: VercelRequest, res: VercelResponse, identity: Identity, playerName: string, body: Record<string, unknown>) {
    const sector = Math.floor(Number(body.sector) || 0);
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'sector-war-abandon', 10, 60_000, identity.name))) return;

    const contest = await activeContestOnSector(sector);
    if (!contest) return res.status(409).json({ error: 'No active sector war on that sector.' });
    if (!identity.admin && !(await isSeatedKage(contest.attackerVillage, playerName))) {
        return res.status(403).json({ error: 'Only the attacking village’s seated Kage can call off a sector war.' });
    }

    // The conceded record expires with the cooldown, so its battle receipts must
    // be copied out first (idempotent; the bulk runs before the lock).
    const confirmed = await externalizeSectorWarLedger(contest, Date.now()).catch(() => new Set<string>());
    const out = await withKvLock(sectorWarKey(contest.id), async () => {
        const fresh = await loadSectorWar(contest.id);
        if (!fresh || !isSectorWarActive(fresh, Date.now())) return { ok: false as const };
        const { session, changed } = abandonSectorWar(fresh, Date.now());
        // The stamped record carries the re-siege cooldown TTL. (It previously had
        // NO ttl here, so an abandoned siege lingered in the keyspace forever.)
        if (!changed) return { ok: true as const, session, changed: false };
        const drained = await drainSectorWarLedger(session, Date.now(), kv, confirmed);
        await saveSectorWar(drained, SECTOR_RESIEGE_COOLDOWN_SEC);
        return { ok: true as const, session: drained, changed: true, before: fresh };
    }, { failClosed: true });

    if (!out.ok) return res.status(409).json({ error: 'That sector war is already over.' });
    if (out.changed) {
        // Calling a war off is the supported way to cancel one, so it leaves a
        // trail: GET /api/admin/audit-log?domain=sector.
        const instance = sectorWarInstanceTag(out.session);
        logWarEvent('contest-abandoned', {
            contestId: out.session.id,
            instance,
            sector: out.session.sector,
            actor: identity.admin ? 'admin' : 'kage',
            attackerPoints: out.session.attackerPoints,
            defenderPoints: out.session.defenderPoints,
        });
        await recordAudit({
            domain: 'sector',
            action: 'sector-war.abandon',
            actor: identity.admin ? 'admin' : playerName,
            entityType: 'sector-war',
            entityId: out.session.id,
            receiptId: `sector-war-abandon:${out.session.id}:${instance}`,
            before: {
                attackerPoints: out.before?.attackerPoints,
                defenderPoints: out.before?.defenderPoints,
                endsAt: out.before?.endsAt,
            },
            after: { expiredReason: out.session.expiredReason, expiredAt: out.session.expiredAt },
            meta: { sector: out.session.sector, attackerVillage: out.session.attackerVillage, defenderVillage: out.session.defenderVillage },
        });
        // A called-off war ends the scouting on that sector for both sides, as
        // a settled one does. Calling it off used to keep the attacker's intel,
        // so a losing siege could be conceded instead of settled and declared
        // again at the intel discount once the cooldown ran out.
        await zeroSectorIntel(out.session.sector, [out.session.attackerVillage, out.session.defenderVillage], Date.now());
    }
    // The WR spent declaring is NOT refunded — a called-off siege still cost the
    // village, which is what keeps declare-spam from being free.
    // Only the attacking Kage (or an admin) can call a war off.
    return res.status(200).json({ ok: true, sector, contest: projectSectorWarForClient(out.session, out.session.attackerVillage, { admin: identity.admin }) });
}

// ── garrison-feed (Village Stores) ─────────────────────────────────────────────
async function doGarrisonFeed(req: VercelRequest, res: VercelResponse, identity: Identity, playerName: string, body: Record<string, unknown>) {
    if (!villageStoresEnabled()) return res.status(404).json({ error: 'Not found.' });
    const sectorWarId = String(body.sectorWarId ?? '').trim();
    const on = body.on === true;
    if (!sectorWarId) return res.status(400).json({ error: 'Missing sectorWarId.' });
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'sector-war-garrison-feed', 10, 60_000, identity.name))) return;

    const contest = await loadSectorWar(sectorWarId);
    if (!contest || !isSectorWarActive(contest, Date.now())) return res.status(409).json({ error: 'No active sector war with that id.' });

    // The caller may only touch THEIR OWN village's entry: the seated Kage or an
    // Anbu appointee of a participant acts for that participant; an admin may
    // name either side via body.village (defaults to the defender).
    const participants = [contest.attackerVillage, contest.defenderVillage];
    let village = '';
    for (const v of participants) {
        if (await isSeatedKage(v, playerName) || (await loadHushAppointees(v)).includes(playerName)) { village = v; break; }
    }
    if (!village && identity.admin) {
        const asked = typeof body.village === 'string' ? body.village.trim() : '';
        village = participants.includes(asked) ? asked : contest.defenderVillage;
    }
    if (!village) return res.status(403).json({ error: 'Only a seated Kage or an Anbu appointee of a warring village can feed the garrison.' });

    const now = Date.now();
    const today = utcDay(now);
    const out = await withKvLock(sectorWarKey(contest.id), async () => {
        const fresh = await loadSectorWar(contest.id);
        if (!fresh || !isSectorWarActive(fresh, now)) return null;
        const feed = { ...(fresh.garrisonFeed ?? {}) };
        const prev = feed[village];
        // `covered` is a fact about the DAY'S RATIONS, not about the switch: once
        // the daily pass has burned this war's GARRISON_RATIONS_PER_DAY, flipping
        // the toggle off and back on the same day must not throw that payment
        // away (the old code zeroed it on every toggle, so a Kage lost the cap
        // for the rest of the day AND paid again on the next pass).
        //
        // It survives a toggle only while all of these hold, which is what keeps
        // a stale verdict from granting the raised cap for free:
        //  - the pass's verdict is for TODAY (`storesDate`), and
        //  - the entry has not crossed a day boundary since it was covered —
        //    either it is still switched ON (so today's pass saw it on and paid
        //    for it), or it was toggled off earlier TODAY (`updatedAt`).
        // An entry switched off on an earlier day therefore starts uncovered
        // again, because today's pass skipped it and bought nothing.
        const covered = prev?.covered === true
            && fresh.storesDate === today
            && (prev.on === true || utcDay(prev.updatedAt) === today);
        feed[village] = { on, covered, updatedAt: now, by: playerName };
        const session: SectorWarSession = { ...fresh, garrisonFeed: feed };
        await saveSectorWar(session);
        return session;
    }, { failClosed: true });
    if (!out) return res.status(409).json({ error: 'That sector war is already over.' });

    if (on) {
        // Receipt keyed on war + village + UTC day (the shape the unfed herald
        // uses), so a retry or a double-click posts the line ONCE a day instead
        // of once per request — a Date.now() suffix could never dedupe.
        void postVillageHerald(village, 'Garrison fed',
            `${village} is feeding the Sector ${out.sector} garrison with ${GARRISON_RATIONS_PER_DAY} rations a day from the Town Hall stores.`,
            { receiptId: `garrison-feed:${out.id}:${village.toLowerCase().replace(/[^a-z0-9]/g, '')}:${today}` });
    }
    return res.status(200).json({ ok: true, village, garrisonFed: on, contest: projectSectorWarForClient(out, village) });
}

// ── status (read-only) ─────────────────────────────────────────────────────────
async function doStatus(_req: VercelRequest, res: VercelResponse, identity: Identity, playerName: string, body: Record<string, unknown>) {
    // Settles every due war first. No client screen calls this action: the
    // war map polls GET /api/village/war-map, which does not settle. A war
    // whose 72 hours closed flips (or holds) within 5 minutes on the
    // scheduler's sector-war tick, or sooner on the next declaration or an
    // explicit `status` call (the staffed-event runbook uses one).
    await settleDueSectorWars();
    // The viewer's village drives the projection's compatibility `garrisonFed*`
    // mirror (their OWN per-village feed entry only).
    const viewer = identity.admin ? undefined : (await villageOf(playerName)) || undefined;
    const sector = Math.floor(Number(body.sector) || 0);
    if (sector) {
        const [ownerVillage, contest] = await Promise.all([getSectorOwnerVillage(sector), activeContestOnSector(sector)]);
        return res.status(200).json({ ok: true, sector, ownerVillage, contest: contest ? projectSectorWarForClient(contest, viewer, { admin: identity.admin }) : null });
    }
    const contests = await listActiveSectorWars();
    return res.status(200).json({ ok: true, contests: contests.map((c) => projectSectorWarForClient(c, viewer, { admin: identity.admin })) });
}

// ── seed (admin, Phase 4d) ─────────────────────────────────────────────────────
async function doSeed(res: VercelResponse, identity: Identity) {
    if (!identity.admin) return res.status(403).json({ error: 'Admin only.' });
    const seeded = await seedHomeSectorOwnership(Date.now());
    return res.status(200).json({ ok: true, ...seeded });
}
