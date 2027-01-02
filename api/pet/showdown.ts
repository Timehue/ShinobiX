import { SHOWDOWN_DAILY_WIN_CAP } from '../../shared/pet-showdown-contract.js';
import { grantShowdownParticipationXp } from './_showdown-xp.js';
import { admitShowdown, arenaAdmissionId, clearArenaAdmission, refundLapsedAdmission, showdownAdmissionKey, showdownPlayedKey, type AdmittedShowdown } from './_showdown-admission.js';
import { randomInt, randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { recordCircuitPendingVictory } from '../dojo-circuit/_store.js';
import { cors, safeName } from '../_utils.js';
import { publishShowdownPresence, retireShowdownPresence } from './_showdown-presence.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock, LockContendedError } from '../_lock.js';
import { bumpSaveVersion } from '../save/_save-version.js';
import { carriedRegenCursor, settleIdleRecovery } from '../save/_mutate-player-save.js';
import { advanceLastDailyReset } from '../_daily-reset-stamp.js';
import { recordEconomyTxn } from '../_economy.js';
import { activityPurseMinutes, creditActivityPurse, publicActivityPurse } from '../_activity-purse.js';
import { isPlayerSaveVersionConflict, retryOnSaveVersionConflict, writeSaveProjected } from '../save/_projected-write.js';
import { showdownBusyIssue } from './_showdown-readiness.js';
import { beginJourneyFight, settleJourneyFight, journeyOrderPlan, resolveJourneyRound, applyJourneyCourtBudget } from '../first-pact/_journey-battle.js';
import { courtTeam, JourneyError, requireCourtRegistrar } from '../first-pact/_journey-party.js';
import { withStoredCompanions } from '../first-pact/_journey-storage.js';
import { startNaturalWandererShowdown } from './_wanderer-showdown.js';
import {
    mintHollowGatePetReceipt,
    showdownHollowGateKey,
    startHollowGatePetShowdown,
    type ShowdownHollowGateBinding,
} from './_hollow-gate-showdown.js';
import { activeCarriedPets } from '../_entitlements.js';
import { projectCurrentPetSpecies } from './_owned-pet.js';
import type { Pet } from '../_pet-sim/pet-types.js';
import {
    SHOWDOWN_FORMAT_SIZE,
    showdownTeamSize,
    SHOWDOWN_PVP_TURN_SECONDS,
    type ShowdownCommand,
    type ShowdownFormat,
    type ShowdownTier,
} from '../../shared/pet-showdown-contract.js';
import {
    createShowdownSession,
    resolveShowdownRound,
    showdownStateView,
    type ShowdownSession as EngineShowdownSession,
} from '../_pet-showdown/engine.js';
type ShowdownSession = EngineShowdownSession & { circuitFinishedAt?: number } & DungeonShowdownSession;
import { startDungeonShowdown, settleDungeonShowdown, dungeonShowdownIsActive, type DungeonShowdownSession } from './_dungeon-showdown.js';
import { buildColosseumAiTeam, buildShowdownAiTeam, chooseShowdownAiCommands } from '../_pet-showdown/ai.js';
import {
    bumpLegacyStats,
    hasLegacyActivityReceipt,
    legacyBootstrapBeforeCounterIncrement,
    legacyEnabled,
    legacyStatsKey,
    type LegacyStats,
} from '../_legacy-track.js';
import { petWitnessReceiptForSettlement, recordPetArenaVictory } from '../card-clash/_pet-witness.js';
import { buildServerHollowHound } from './battle-start.js';
import { loadAdminEventObjects } from '../_admin-event-catalog.js';
import {
    buildAuthoredEventBeast,
    findAuthoredPetBattle,
} from './_authored-encounter.js';
import { hollowGateRunKey, type HollowGateRunToken } from '../hollow-gate/_run-token.js';
import {
    hollowGateCombatBindingKey,
    hollowGatePetAuthorityMatches,
    validateHollowGatePetClaim,
    type HollowGateCombatBinding,
} from '../hollow-gate/_combat-session.js';
import { isHollowHoundEncounterId, type HollowGateHoundKind } from '../../shared/hollow-gate-contract.js';
import {
    WORLD_CRISIS_80_ID,
    type WorldCrisis80Village,
} from '../../shared/world-crisis-80.js';
import {
    FIRST_PACT_MIN_LEVEL,
    FIRST_PACT_TEAM_SIZE,
    expectedFirstPactMainEncounter,
    expectedFirstPactTournamentEncounter,
    firstPactEncounter,
    firstPactMainEncounter,
    firstPactMirrorRoster,
    firstPactRosterOf,
    firstPactStandingCourtRound,
    expectedFirstPactStandingCourtRound,
    firstPactWritEncounter,
    firstPactWritOpen,
    firstPactExhibitionOpen,
    firstPactExhibitionRound,
    firstPactReplayOpen,
    expectedFirstPactUnbrokenRound,
    FIRST_PACT_HARD_GROWTH_BONUS,
    FIRST_PACT_HARD_LEVEL_BONUS,
    type FirstPactEncounterId,
    type FirstPactReplaySettings,
} from '../../shared/first-pact-contract.js';
import {
    ExhibitionError,
    beginExhibitionRound,
    settleExhibitionBattle,
} from '../first-pact/_exhibition.js';
import {
    clearPendingRunBattle, isRunBattle, PENDING_RUN_LOSS_NOTE, recordPendingRunBattle, settlePendingRunBattle, settleBoundCourtOutcome,
} from '../first-pact/_pending-run-battle.js';
import {
    FIRST_PACT_COURT_CAMPAIGN_CLOSED,
    readFirstPactProgress,
    settleFirstPactReplayBattle,
    settleFirstPactStandingCourtBattle,
} from '../first-pact/_state.js';
import {
    activeWorldCrisis80Encounter,
    recordWorldCrisis80Defense,
} from '../world-crisis-80/_state.js';
import { creditPetDuelWin } from './_pet-duel-objective.js';

/*
 * /api/pet/showdown — POST only. The flagship turn-based pet battle mode.
 *
 * actions:
 *   arena   — enter the paid Pet Coliseum. The server selects and seals the AI
 *             team; this is the sole new paid Coliseum admission.
 *   start   — seal the player's chosen pets from the save, build an AI team
 *             from the catalog, and mint an unpaid practice KV session. The
 *             ENGINE RUNS ONLY HERE on the server; the client is presentation.
 *   wanderer — validate a natural road beast, roll a fieldable 1v1/2v2/3v3
 *             format led by the pet the beast picked out, against a sparring
 *             team led by the beast's own species (shared/wanderer-beast.ts),
 *             and enter an unpaid interactive fight.
 *   hollow-gate — open or resume the Showdown duel a Pet-mode Hollow Gate
 *             encounter names: the road draw's random 1v1/2v2/3v3 against the
 *             run's own Hounds, unpaid here and settled by the Gate.
 *   turn    — submit one round of commands; the server resolves the round and
 *             returns the turn script + updated public state. The finishing
 *             turn also pays out (win only) under the save lock with an
 *             exactly-once receipt.
 *   forfeit — concede; ends the session as a loss, no payout.
 *   state   — resume view after a refresh.
 *   world-crisis-80 — seal exactly three ready carried pets against the
 *             current village pursuit pack; unpaid, server-built, and bound
 *             to the global crisis ledger by the terminal session proof.
 *
 * Rewards: `start` is practice and pays nothing. `arena` is the paid Coliseum
 * entry and seals reward eligibility before any turns. Parent-bound modes such
 * as Hollow Gate are detected before ordinary settlement and cannot enter this
 * faucet. Eligibility is sealed into the session (`rewardEligible`); the client
 * cannot nominate a reward-bearing opponent or promote a practice session.
 *
 * Reward integrity, for when a caller IS eligible: the payout magnitude
 * (opponent level) is SEALED at start from the AI team actually generated; the
 * outcome is engine-computed on the server; the paired receipt (`sd:<sessionId>`
 * in redeemedPetBattleTokens plus a TTL'd `pet:battle-paid:` key) makes the
 * credit idempotent for longer than the session stays redeemable; the shared
 * dailyPetWins cap bounds the faucet, floored server-side in api/save/[name].ts
 * so a stale save cannot re-open it. The client never reports an outcome, a
 * reward, or combat numbers.
 *
 * Kill switch: DISABLE_PET_SHOWDOWN=1 (ships ON by default).
 */

const SESSION_TTL_SECONDS = 45 * 60;
// The faucet ceiling lives in the shared contract so the server, the arena
// entry and the lobby copy all read one number.
const DAILY_ARENA_WIN_CAP = SHOWDOWN_DAILY_WIN_CAP;
// In-save receipt window. Derived from the cap so it is never narrower than the
// faucet it records: a hardcoded width silently becomes too small the day
// someone raises DAILY_ARENA_WIN_CAP. (Twin constant in pet/battle-result.ts —
// the two share the array.)
const RECEIPT_HISTORY = Math.max(64, DAILY_ARENA_WIN_CAP);
// Durable receipt lifetime. Must outlast anything that can still be presented
// for payment — a Showdown session leases 45 minutes, a coliseum battle token
// 15 — with room to spare on both.
const PAID_RECEIPT_TTL_SECONDS = 24 * 60 * 60;

// (No HOLLOW_GATE_PET_RECEIPT_TTL_SECONDS twin here, unlike pet/battle-result.ts:
// mintHollowGatePetReceipt (_hollow-gate-showdown.ts) writes the versioned
// receipt through writeHollowGatePetResult, which owns that lifetime itself.
// The raw `ex:` write it replaced was the constant's only reader.)

const sessionKey = (playerName: string, sessionId: string) => `pet:showdown:${playerName}:${sessionId}`;
const paidReceiptKey = (playerName: string, receipt: string) => `pet:battle-paid:${playerName}:${receipt}`;

function utcDateKey(): string {
    return new Date().toISOString().slice(0, 10);
}

function petArenaRyoReward(opponentLevel: number): number {
    // Same formula as /api/pet/battle-result — Showdown replaces that mode's
    // player-facing entry, so it inherits the identical economy faucet.
    return Math.max(20, opponentLevel * 2);
}

/** PvP command clock. The engine never reads a wall clock, so the deadline is
 *  ENDPOINT bookkeeping: stamped onto the session at start and re-armed by
 *  every resolved round, surfaced to the client via `turnDeadline` on the
 *  state view. Every entry this endpoint starts is an AI fight (`pvp: false`),
 *  so here it is a no-op. Live player-vs-player fights on this engine are Pet
 *  Arena rooms (api/_pet-tactics), which keep their own turn clock and resolve
 *  a lapsed round there. */
function armTurnDeadline(session: ShowdownSession): void {
    if (!session.pvp || session.finished) return;
    session.turnDeadlineAt = Date.now() + SHOWDOWN_PVP_TURN_SECONDS * 1000;
}

/** The public view plus the endpoint-owned deadline (PvP only). */
function viewOf(session: ShowdownSession): Record<string, unknown> {
    const plan=session.journeyEncounterId ? journeyOrderPlan(session) : null;
    const guard=plan?.orders.find(order=>order.kind==='guard');
    const threatened=plan ? session.player.filter(p=>!p.ko && !p.benched && (plan.lampTarget===p.id ||
        plan.orders.some(order=>order.kind==='super' || (order.kind==='move' && order.targetId===p.id)))).map(p=>p.id) : [];
    return {
        ...showdownStateView(session),
        ...(guard ? { journeyGuardId:guard.petId } : {}),
        ...(session.journeyEncounterId ? { journeyTell:plan?.tell ?? '', journeyThreats:threatened, journeyEncounterId:session.journeyEncounterId } : {}),
        ...(session.pvp && session.turnDeadlineAt && !session.finished
            ? { turnDeadline: session.turnDeadlineAt }
            : {}),
    };
}

export function parseCommands(raw: unknown, maxCount: number): ShowdownCommand[] {
    if (!Array.isArray(raw)) return [];
    const out: ShowdownCommand[] = [];
    for (const entry of raw.slice(0, maxCount)) {
        if (!entry || typeof entry !== 'object') continue;
        const c = entry as Record<string, unknown>;
        const petId = String(c.petId ?? '').slice(0, 96);
        if (!petId) continue;
        const kind = String(c.kind ?? '');
        const abilityId = typeof c.abilityId === 'string' ? c.abilityId.slice(0, 160) : undefined;
        if (kind === 'guard' || kind === 'rest') {
            out.push({ kind, petId });
        } else if (kind === 'switch') {
            const benchPetId = String(c.benchPetId ?? '').slice(0, 96);
            if (benchPetId) out.push({ kind, petId, benchPetId });
        } else if (kind === 'super') {
            out.push({ kind, petId, targetId: String(c.targetId ?? '').slice(0, 96), ...(abilityId !== undefined ? { abilityId } : {}) });
        } else if (kind === 'move') {
            const moveIndex = Math.max(0, Math.min(7, Math.floor(Number(c.moveIndex) || 0)));
            out.push({ kind, petId, moveIndex, targetId: String(c.targetId ?? '').slice(0, 96), ...(abilityId !== undefined ? { abilityId } : {}) });
        }
    }
    return out;
}

/** Parent details stay BESIDE the session as server-only bookkeeping the client
 *  must never see. The session carries only a non-public binding kind so the
 *  endpoint can renew the right sidecar. Keyed by session id, the session is
 *  still the receipt handle. (The Hollow Gate sidecar and its receipt writer
 *  live in _hollow-gate-showdown.ts, beside the admission that creates them.) */
interface ShowdownWorldCrisis80Binding {
    crisisId: typeof WORLD_CRISIS_80_ID;
    village: WorldCrisis80Village;
    sourceId: string;
    petIds: string[];
}
const showdownWorldCrisis80Key = (playerName: string, sessionId: string) => `sd-wcr80:${playerName}:${sessionId}`;

interface ShowdownFirstPactBinding {
    encounterId: FirstPactEncounterId;
    /** Orin's Stable Exhibition: the run this round belongs to. */
    exhibitionRunId?: string;
    /** The stable this Exhibition round faces; a win offers it in trade. */
    exhibitionOpponents?: Pet[];
    /** Court Replays: a cleared story battle fought again. Changes no story record. */
    replay?: FirstPactReplaySettings;
}

/** Court Replay settings from a start request: absent, or both flags as booleans. */
function firstPactReplaySettings(value: unknown): FirstPactReplaySettings | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const source = value as Record<string, unknown>;
    return { hard: source.hard === true, unbroken: source.unbroken === true };
}
const showdownFirstPactKey = (playerName: string, sessionId: string) => `sd-fp:${playerName}:${sessionId}`;

/** Keep parent sidecars on the same sliding lease as their Showdown session.
 * Without this, an actively played 45+ minute bound fight could outlive the
 * record that says which campaign result its terminal proof must settle. */
async function refreshShowdownBindings(playerName: string, session: ShowdownSession) {
    const hollowGateKey = showdownHollowGateKey(playerName, session.sessionId);
    const worldCrisis80Key = showdownWorldCrisis80Key(playerName, session.sessionId);
    const firstPactKey = showdownFirstPactKey(playerName, session.sessionId);
    let hollowGate: ShowdownHollowGateBinding | null = null;
    let worldCrisis80: ShowdownWorldCrisis80Binding | null = null;
    let firstPact: ShowdownFirstPactBinding | null = null;
    if (session.bindingKind === 'hollow-gate') hollowGate = await kv.get<ShowdownHollowGateBinding>(hollowGateKey);
    else if (session.bindingKind === 'world-crisis-80') worldCrisis80 = await kv.get<ShowdownWorldCrisis80Binding>(worldCrisis80Key);
    else if (session.bindingKind === 'first-pact') firstPact = await kv.get<ShowdownFirstPactBinding>(firstPactKey);
    else if (session.finished && !session.bindingKind) {
        // Compatibility for sessions created before bindingKind shipped.
        [hollowGate, worldCrisis80, firstPact] = await Promise.all([
            kv.get<ShowdownHollowGateBinding>(hollowGateKey),
            kv.get<ShowdownWorldCrisis80Binding>(worldCrisis80Key),
            kv.get<ShowdownFirstPactBinding>(firstPactKey),
        ]);
    }
    await Promise.all([
        hollowGate ? kv.set(hollowGateKey, hollowGate, { ex: SESSION_TTL_SECONDS }) : Promise.resolve(),
        worldCrisis80 ? kv.set(worldCrisis80Key, worldCrisis80, { ex: SESSION_TTL_SECONDS }) : Promise.resolve(),
        firstPact ? kv.set(firstPactKey, firstPact, { ex: SESSION_TTL_SECONDS }) : Promise.resolve(),
    ]);
    return { hollowGate, worldCrisis80, firstPact };
}

function isShowdownBindingMissing(
    session: ShowdownSession,
    bindings: Awaited<ReturnType<typeof refreshShowdownBindings>>,
): boolean {
    return (session.bindingKind === 'hollow-gate' && !bindings.hollowGate)
        || (session.bindingKind === 'world-crisis-80' && !bindings.worldCrisis80)
        || (session.bindingKind === 'first-pact' && !bindings.firstPact);
}

/** Win payout under the save lock. Exactly-once via the paired receipts. */
export async function settleShowdownWin(playerName: string, session: ShowdownSession): Promise<Record<string, unknown>> {
    // PRACTICE AND PARENT-BOUND FIGHTS PAY NOTHING here, and pay it cheaply: no
    // lock, no save write, no receipt. Only the server-selected `arena` entry
    // seals reward eligibility for the paid Coliseum loop.
    //
    // This must ALSO leave the counters alone, which is the part that is easy
    // to get wrong: totalPetWins feeds the public 'pets' leaderboard
    // (api/player/_public-index.ts), the pet-100 achievement
    // (api/achievements/_catalog.ts) and a sector quest metric
    // (api/sector/_questbook.ts), and dailyPetWins is the shared 100/day faucet
    // counter. Incrementing either from a free, unlimited practice mode would
    // hand out leaderboard rank and achievement progress for nothing, and would
    // burn the player's real daily allowance on fights that never paid.
    if (!session.rewardEligible) {
        return { reward: 0, practice: true };
    }
    const saveKey = `save:${playerName}`;
    const receipt = `sd:${session.sessionId}`;
    const paidKey = paidReceiptKey(playerName, receipt);
    // A lost commit race re-runs the whole block once: it re-reads the save, and
    // the session receipt keeps the re-run from paying twice.
    return retryOnSaveVersionConflict(() => withKvLock(saveKey, async () => {
        const record = await kv.get<Record<string, unknown>>(saveKey);
        const char = record?.character as Record<string, unknown> | undefined;
        if (!record || !char) return { reward: 0 };
        const receipts = Array.isArray(char.redeemedPetBattleTokens)
            ? (char.redeemedPetBattleTokens as unknown[]).filter((e): e is string => typeof e === 'string').slice(-(RECEIPT_HISTORY - 1))
            : [];
        // Two records of the same fact, because neither is sufficient alone. The
        // in-save array is exact — it lands in the same write as the ryo — but it
        // is a rolling window shared with the legacy coliseum, and later battles
        // evict it faster than a session expires. The durable key does not move
        // when other battles are reported, so a settled fight cannot be cashed
        // again by flushing the array out from under its receipt.
        const paidReceipt = await kv.get(paidKey) as { legacyApplied?: boolean } | null;
        if (receipts.includes(receipt) || paidReceipt) {
            const witness = petWitnessReceiptForSettlement(char, receipt);
            const legacyReceipt = `pet-showdown:${session.sessionId}`;
            const legacyStats = legacyEnabled()
                ? await kv.get<LegacyStats>(legacyStatsKey(playerName))
                : null;
            // A save/payment write can succeed just before the best-effort
            // Legacy side effect fails. Re-enter that exact-once hook only while
            // its stable receipt is genuinely missing; normal terminal replays
            // do not even attempt progression again.
            const progressionRecoveryNeeded = legacyEnabled()
                && paidReceipt?.legacyApplied !== true
                && (!legacyStats || !hasLegacyActivityReceipt(legacyStats, legacyReceipt));
            if (!progressionRecoveryNeeded && legacyEnabled() && paidReceipt?.legacyApplied !== true) {
                // Heal the TTL'd marker from the exact Legacy receipt. This
                // keeps the finite 45-minute session replay-safe even if later
                // activity rolls the bounded Legacy receipt window forward.
                await kv.set(paidKey, { sessionId: session.sessionId, at: Date.now(), legacyApplied: true }, { ex: PAID_RECEIPT_TTL_SECONDS })
                    .catch(() => undefined);
            }
            return {
                reward: 0,
                progressionEligible: progressionRecoveryNeeded,
                circuitEligible: true,
                totalPetWins: Number(char.totalPetWins ?? 0),
                dailyPetWins: Number(char.dailyPetWins ?? 0),
                balances: { ryo: Number(char.ryo ?? 0) },
                chronicleCards: witness.granted,
                witnessedPets: witness.witnessed,
                livingWitnessProgress: witness.livingWitnessProgress,
                _saveVersion: Number(record._saveVersion ?? 0),
                character: char,
            };
        }
        const today = utcDateKey();
        const dailyPetWins = String(char.lastDailyReset ?? '') === today ? Number(char.dailyPetWins ?? 0) : 0;
        if (dailyPetWins >= DAILY_ARENA_WIN_CAP) {
            return {
                reward: 0,
                capped: true,
                totalPetWins: Number(char.totalPetWins ?? 0),
                dailyPetWins,
                balances: { ryo: Number(char.ryo ?? 0) },
                _saveVersion: Number(record._saveVersion ?? 0),
                character: char,
            };
        }
        // The payout settles the idle recovery earned since the last save and
        // carries the cursor, as mutatePlayerSave does.
        const recovery = await settleIdleRecovery(kv, playerName, record);
        const reward = petArenaRyoReward(session.sealedOpponentLevel);
        const paidCharacter = {
            ...recovery.character,
            // A first win of the UTC day rolls the day for every counter keyed
            // to lastDailyReset, not only the arena's (api/_daily-reset-stamp.ts).
            ...advanceLastDailyReset(recovery.character, today),
            redeemedPetBattleTokens: [...receipts, receipt],
            ryo: Number(char.ryo ?? 0) + reward,
            totalPetWins: Number(char.totalPetWins ?? 0) + 1,
            dailyPetWins: dailyPetWins + 1,
            lastDailyReset: today,
        };
        // The terminal session does not retain a full switch transcript. The
        // immutable opening field is the exact participation fact the server
        // can still prove; do not award Living Witness to merely selected bench
        // pets (or trust a client to claim which reserves entered later).
        const witnessedPlayerPets = session.player.slice(0, SHOWDOWN_FORMAT_SIZE[session.format]);
        const witness = recordPetArenaVictory(
            paidCharacter,
            witnessedPlayerPets.map((pet) => pet.id),
            Date.now(),
            receipt,
            witnessedPlayerPets as unknown as Pet[],
        );
        const petProgression = grantShowdownParticipationXp(witness.character, session);
        const updatedChar = arenaAdmissionId(petProgression.character) === session.sessionId
            ? { ...petProgression.character, petShowdownAdmission: undefined } : petProgression.character;
        const updated = bumpSaveVersion({ ...record, character: updatedChar }, {
            previousCharacter: char,
            regenAt: carriedRegenCursor(recovery.character, updatedChar, recovery.regen),
        });
        await writeSaveProjected(saveKey, updated, record);
        // AFTER the paying write, never before: a failed key write must not be
        // able to swallow a reward the player earned. Until it lands the array
        // receipt is still covering, and it is covering for a full day of wins.
        await kv.set(paidKey, { sessionId: session.sessionId, at: Date.now(), legacyApplied: false }, { nx: true, ex: PAID_RECEIPT_TTL_SECONDS })
            .catch(() => undefined);
        // Economy telemetry (I-19): the committed purse, once per session (a
        // replayed receipt returns above). Up to 100 wins a player a day, so it
        // updates the day rows but stays off the recent-txn list.
        void recordEconomyTxn({ txnId: `pet-arena:${session.sessionId}`, player: playerName, currency: 'ryo', delta: reward, source: 'pet.arena', balanceAfter: Number(updatedChar.ryo ?? 0) }, { list: false });
        return {
            reward,
            petXpTotal: petProgression.total,
            petXp: petProgression.awards,
            ...(petProgression.total > 0 ? { petXpMessage: `${petProgression.total} pet XP shared among ${petProgression.awards.length} participating companions.` } : {}),
            progressionEligible: true,
            circuitEligible: true,
            totalPetWins: updatedChar.totalPetWins,
            dailyPetWins: updatedChar.dailyPetWins,
            balances: { ryo: Number(updatedChar.ryo) },
            chronicleCards: witness.granted,
            witnessedPets: witness.witnessed,
            livingWitnessProgress: witness.livingWitnessProgress,
            _saveVersion: Number((updated as Record<string, unknown>)._saveVersion ?? 0),
            character: updatedChar,
        };
    }, { failClosed: true }));
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    if (process.env.DISABLE_PET_SHOWDOWN === '1') {
        return res.status(503).json({ error: 'Pet Showdown is temporarily disabled.' });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const action = String(body.action ?? '');
        if (!playerName) return res.status(400).json({ error: 'Invalid player name.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'Can only battle with your own pets.' });
        }

        // A Hollow Gate pet duel opens through its own `hollow-gate` entry below,
        // where the parent binding names the session and the server draws the
        // format and both teams. Older builds sent a run binding through the
        // paid arena request instead, with a format and pets of their own
        // choosing. Retire only that admission shape; ordinary arena matchmaking
        // below is unchanged, while state/turn still recover any session.
        if (action === 'arena' && body.hollowGate != null) {
            return res.status(409).json({ error: 'Hollow Gate pet encounters open through their own sealed duel.' });
        }

        if (action === 'world-crisis-80') {
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-showdown-world-crisis-80', 20, 60_000, identity.name))) return;
            const sourceId = String(body.sourceId ?? '').trim().slice(0, 160);
            const petIds: string[] = Array.isArray(body.petIds)
                ? body.petIds.map((value: unknown) => String(value).slice(0, 96)).slice(0, 3)
                : [];
            if (!sourceId || petIds.length !== 3 || new Set(petIds).size !== 3) {
                return res.status(400).json({ error: 'Choose exactly three distinct carried companions for the pursuit-pack front.' });
            }
            const mySave = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const myChar = mySave?.character as Record<string, unknown> | undefined;
            if (!myChar) return res.status(404).json({ error: 'No save found.' });
            const encounter = await activeWorldCrisis80Encounter({ character: myChar, sourceId, path: 'companion' });
            const myPets = activeCarriedPets<Record<string, unknown>>(myChar).map(projectCurrentPetSpecies);
            const chosen = petIds
                .map((id) => myPets.find((pet) => String(pet?.id ?? '') === id))
                .filter(Boolean) as unknown as Pet[];
            if (chosen.length !== petIds.length) return res.status(409).json({ error: 'A chosen companion is not in your carried roster.' });
            const busyIssue = showdownBusyIssue(myChar, chosen);
            if (busyIssue) return res.status(409).json({ error: busyIssue });

            const seed = randomInt(1, 0x7fffffff);
            const built = buildShowdownAiTeam(chosen, 3, 'champion', seed, { mirrorLevels: true });
            if (built.pets.length !== 3) return res.status(500).json({ error: 'The Hollow Gate pursuit pack could not be assembled.' });
            const enemyPets = built.pets.map((pet, index) => ({ ...pet, name: encounter.petNames[index] ?? pet.name }));
            const sessionId = randomUUID().replace(/-/g, '');
            const session = createShowdownSession({
                // Live fight: role partner bonds apply (SHOWDOWN_PARTNER_BONDS).
                partnerRules: true,
                sessionId,
                playerName,
                format: '3v3',
                tier: 'champion',
                seed,
                playerPets: chosen,
                enemyPets,
                enemyTeamName: encounter.petPackName,
                rewardEligible: false,
            });
            const binding: ShowdownWorldCrisis80Binding = {
                crisisId: WORLD_CRISIS_80_ID,
                village: encounter.village,
                sourceId: encounter.petSourceId,
                petIds: chosen.map((pet) => String(pet.id)),
            };
            session.bindingKind = 'world-crisis-80';
            armTurnDeadline(session);
            await kv.set(sessionKey(playerName, sessionId), session, { ex: SESSION_TTL_SECONDS });
            await publishShowdownPresence(kv, playerName, sessionId); // F01: a live showdown is provable presence
            await kv.set(showdownWorldCrisis80Key(playerName, sessionId), binding, { ex: SESSION_TTL_SECONDS });
            return res.status(200).json({ ok: true, state: viewOf(session), worldCrisis80: { village: binding.village } });
        }

        if (action === 'first-pact' && body.journey === true) {
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'first-pact-showdown', 20, 60_000, identity.name))) return;
            const session = await beginJourneyFight(playerName, body, SESSION_TTL_SECONDS);
            await publishShowdownPresence(kv, playerName, session.sessionId);
            return res.status(200).json({ ok: true, state: viewOf(session) });
        }
        if (action === 'first-pact') {
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'first-pact-showdown', 20, 60_000, identity.name))) return;
            const encounter = firstPactEncounter(body.encounterId);
            if (!encounter) return res.status(400).json({ error: 'Unknown First Pact encounter.' });

            const mySave = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const myChar = mySave?.character as Record<string, unknown> | undefined;
            if (!myChar) return res.status(404).json({ error: 'No save found.' });
            if (Math.floor(Number(myChar.level) || 0) < FIRST_PACT_MIN_LEVEL) {
                return res.status(403).json({ error: `The First Pact unlocks at level ${FIRST_PACT_MIN_LEVEL}.` });
            }
            // An Exhibition round, Unbroken fight or Standing Court sitting
            // walked away from is settled (as a loss, unless it finished)
            // before anything new is dealt. A refusal that follows says why.
            const admission = await readFirstPactProgress(playerName);
            const exhibitionRound = firstPactExhibitionRound(encounter.id);
            const replay = exhibitionRound ? null : firstPactReplaySettings(body.replay);
            const standingRound = firstPactStandingCourtRound(encounter.id);
            // The court campaign's own battles (main story, writs, Sena's
            // tournament) are closed for every account; only its postgame stays.
            if (!exhibitionRound && !standingRound && !replay) {
                return res.status(410).json({ error: FIRST_PACT_COURT_CAMPAIGN_CLOSED });
            }
            if (admission.journey) {
                const continuingReplay = replay?.unbroken && admission.replays.run &&
                    admission.replays.run.hard === replay.hard && expectedFirstPactUnbrokenRound(admission)?.id === encounter.id;
                if (!exhibitionRound && !standingRound && !continuingReplay) {
                    return res.status(409).json({ error: 'This Chronicle has closed. Return to the Tower to resume the Six Shrines.' });
                }
                requireCourtRegistrar(admission.journey);
            }
            const swept = await settlePendingRunBattle(playerName);
            const refuse = (error: string, status = 409) =>
                res.status(status).json({ error: swept === 'loss' ? `${PENDING_RUN_LOSS_NOTE} ${error}` : error });
            const progress = swept ? await readFirstPactProgress(playerName) : admission;
            const writEncounter = firstPactWritEncounter(encounter.id);
            if (exhibitionRound) {
                if (!firstPactExhibitionOpen(progress)) {
                    return res.status(409).json({ error: 'The registrar opens the Exhibition only after the crossing is closed.' });
                }
            } else if (replay) {
                // A replay re-fights a battle already won. It has its own
                // gates and never touches the story's record of the original.
                if (!firstPactReplayOpen(progress, encounter.id)) {
                    return res.status(409).json({ error: 'Clear that battle in the story before replaying it.' });
                }
                if (replay.unbroken) {
                    const due = expectedFirstPactUnbrokenRound(progress);
                    if (!progress.replays.run || progress.replays.run.hard !== replay.hard || due?.id !== encounter.id) {
                        return refuse('Begin an Unbroken attempt with the Arbiter, then fight the Balancing in order.');
                    }
                }
            } else if (writEncounter) {
                // A writ has no place in a queue: it is open while the Court has
                // served it and the district has not yet answered.
                if (!firstPactWritOpen(progress, writEncounter.id)) {
                    return res.status(409).json({
                        error: progress.writs.includes(writEncounter.id)
                            ? 'That district already answered its writ.'
                            : 'The Court has not served that writ yet.',
                    });
                }
            }
            const mainEncounter = firstPactMainEncounter(encounter.id);
            const expected = exhibitionRound || replay
                ? encounter
                : writEncounter
                ? writEncounter
                : standingRound
                ? expectedFirstPactStandingCourtRound(progress)
                : mainEncounter
                ? expectedFirstPactMainEncounter(progress)
                : expectedFirstPactTournamentEncounter(progress);
            if (!expected || expected.id !== encounter.id) {
                return refuse(standingRound
                    ? progress.mainStep === 'complete'
                        ? 'The Court is not sitting on that argument. Answer its sittings in order.'
                        : 'The Court sits again only for a claimant who has already closed the crossing.'
                    : mainEncounter
                    ? 'That Court confrontation is not open in the current chapter.'
                    : progress.stableQuest.status === 'not-started'
                    ? 'Speak with Sena Vale before entering her stable in the tournament.'
                    : progress.stableQuest.status === 'complete'
                        ? 'Vale Stable already holds its place in the Court.'
                        : 'That tournament round is not open yet.');
            }

            let chosen: Pet[];
            let exhibitionRunId: string | undefined;
            if (exhibitionRound) {
                // The Exhibition fields the run's rentals, read from the server's
                // own record; the browser's pet ids are not consulted at all.
                try {
                    const prepared = await beginExhibitionRound(playerName, exhibitionRound.id);
                    chosen = prepared.team;
                    exhibitionRunId = prepared.runId;
                } catch (error) {
                    if (error instanceof ExhibitionError) return refuse(error.message, error.status);
                    throw error;
                }
            } else if (standingRound && progress.journey) {
                chosen = courtTeam(progress.journey, body.petIds,
                    await withStoredCompanions(playerName, myChar, progress.journey.party));
            } else {
                const petIds: string[] = Array.isArray(body.petIds)
                    ? body.petIds.map((value: unknown) => String(value).slice(0, 96)).slice(0, FIRST_PACT_TEAM_SIZE)
                    : [];
                if (petIds.length !== FIRST_PACT_TEAM_SIZE || new Set(petIds).size !== FIRST_PACT_TEAM_SIZE) {
                    return res.status(400).json({ error: 'The First Pact requires exactly four distinct pets: two active and two in reserve.' });
                }
                const myPets = activeCarriedPets<Record<string, unknown>>(myChar).map(projectCurrentPetSpecies);
                chosen = petIds
                    .map((id) => myPets.find((pet) => String(pet?.id ?? '') === id))
                    .filter(Boolean) as unknown as Pet[];
                if (chosen.length !== FIRST_PACT_TEAM_SIZE) {
                    return res.status(409).json({ error: 'Every chosen pet must be in your carried roster.' });
                }
                const busyIssue = showdownBusyIssue(myChar, chosen);
                if (busyIssue) return res.status(409).json({ error: busyIssue });
            }

            const seed = randomInt(1, 0x7fffffff);
            /*
             * A mirrored roster is derived HERE, from `chosen` -- the pets this
             * handler has already proved the player owns and is not busy with.
             * The browser sends four ids and never a roster, so the Arbiter
             * cannot be talked into bringing something easier.
             */
            const authoredRoster = firstPactRosterOf(encounter);
            const roster = authoredRoster.mirrorsPlayer
                ? firstPactMirrorRoster(
                    chosen as unknown as { role?: unknown; element?: unknown }[],
                    authoredRoster.growthShareBonus,
                )
                : authoredRoster;
            // Hard replays: champion grade with gear, eight levels up (still
            // capped at 100) and a little more stat share (still under the
            // builder's .35 clamp). Every other fight is built as authored.
            const hard = replay?.hard === true;
            const tier = hard ? 'champion' : encounter.tier;
            const fightRoster = hard ? { ...roster, growthShareBonus: (roster.growthShareBonus ?? 0) + FIRST_PACT_HARD_GROWTH_BONUS } : roster;
            const levelReference = hard
                ? chosen.map((pet) => ({ ...pet, level: Math.min(100, (Number(pet.level) || 1) + FIRST_PACT_HARD_LEVEL_BONUS) }))
                : chosen;
            const built = buildShowdownAiTeam(levelReference, FIRST_PACT_TEAM_SIZE, tier, seed, { mirrorLevels: true, roster: fightRoster });
            if(standingRound && progress.journey) applyJourneyCourtBudget(built.pets,standingRound.round);
            if (built.pets.length !== FIRST_PACT_TEAM_SIZE) {
                return res.status(500).json({ error: 'The Court could not assemble the opposing stable.' });
            }
            const sessionId = randomUUID().replace(/-/g, '');
            const session = createShowdownSession({
                // Live fight: role partner bonds apply (SHOWDOWN_PARTNER_BONDS).
                partnerRules: true,
                sessionId,
                playerName,
                format: '2v2',
                tier,
                seed,
                playerPets: chosen,
                enemyPets: built.pets,
                enemyTeamName: encounter.opponent,
                rewardEligible: false,
            });
            session.bindingKind = 'first-pact';
            const binding: ShowdownFirstPactBinding = {
                encounterId: encounter.id,
                // An Exhibition win offers one of these companions in trade, so
                // the battle keeps the exact stable it faced.
                ...(exhibitionRunId ? { exhibitionRunId, exhibitionOpponents: built.pets } : {}),
                ...(replay ? { replay } : {}),
            };
            armTurnDeadline(session);
            await kv.set(sessionKey(playerName, sessionId), session, { ex: SESSION_TTL_SECONDS });
            await publishShowdownPresence(kv, playerName, sessionId); // F01: a live showdown is provable presence
            await kv.set(showdownFirstPactKey(playerName, sessionId), binding, { ex: SESSION_TTL_SECONDS });
            if (isRunBattle(binding)) await recordPendingRunBattle(playerName, { sessionId, ...binding });
            return res.status(200).json({ ok: true, state: viewOf(session), firstPact: { encounterId: encounter.id, progress } });
        }

        if (action === 'wanderer') {
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-showdown-wanderer', 20, 60_000, identity.name))) return;
            // The world encounter selects the format, both teams and the AI seed.
            // Accept only its selector so no arena or practice fields can steer it.
            if (body.format !== undefined || body.petIds !== undefined || body.tier !== undefined
                || body.sparring !== undefined || body.hollowGate !== undefined) {
                return res.status(400).json({ error: 'A road challenge only accepts its wanderer selector.' });
            }
            const started = await startNaturalWandererShowdown(playerName, body.wanderer);
            if (!started.ok) return res.status(started.status).json({ error: started.error });
            await publishShowdownPresence(kv, playerName, started.session.sessionId);
            return res.status(200).json({
                ok: true,
                state: viewOf(started.session),
                petIds: started.petIds,
                character: started.character,
                _saveVersion: started._saveVersion,
            });
        }

        if (action === 'hollow-gate') {
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-showdown-hollowgate', 20, 60_000, identity.name))) return;
            // The run's sealed encounter selects the format, both teams and the
            // AI seed, exactly as a road beast does. Accept only its selector so
            // no arena or practice field can steer it.
            const extraFields = Object.keys(body).filter((field) => !['action', 'playerName', 'hollowGate'].includes(field));
            if (extraFields.length) {
                return res.status(400).json({ error: 'A Hollow Gate pet duel only accepts its run selector.' });
            }
            const started = await startHollowGatePetShowdown(playerName, body.hollowGate);
            if (!started.ok) return res.status(started.status).json({ error: started.error });
            if (started.kind === 'decided') {
                // Nothing left to fight: the browser settles this receipt.
                return res.status(200).json({ ok: true, decided: { petReceipt: started.petReceipt, outcome: started.outcome } });
            }
            if (!started.session.finished) await publishShowdownPresence(kv, playerName, started.session.sessionId);
            return res.status(200).json({
                ok: true,
                state: viewOf(started.session),
                petIds: started.petIds,
                resumed: started.resumed,
            });
        }

        if (action === 'start') {
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-showdown-start', 20, 60_000, identity.name))) return;
            const format: ShowdownFormat = body.format === '2v2' ? '2v2' : body.format === '3v3' ? '3v3' : '1v1';
            /*
             * SPARRING — the practice door's default, and the answer to "give me
             * a fight right now that is worth practising against".
             *
             * The player is not choosing an opponent, they are asking the arena
             * for one. Use warrior tactics with random species matched to each
             * slot's rarity and level, so a rare pet cannot roll a standard
             * punching bag merely because both nameplates say level 1.
             *
             * Reading this flag off the body is safe in a way `body.tier` on the
             * arena entry is not: this entry seals rewardEligible FALSE
             * unconditionally below, so nothing a caller can say here reaches a
             * payout. All it can steer is its own practice.
             */
            const sparring = body.sparring === true;
            const tier: ShowdownTier = sparring
                ? 'warrior'
                : body.tier === 'champion' ? 'champion' : body.tier === 'warrior' ? 'warrior' : 'scrapper';
            const size = SHOWDOWN_FORMAT_SIZE[format];
            // Team = field + bench, and the bench is the same size in every
            // format (SHOWDOWN_BENCH_SIZE). The first `size` ids start on the
            // field; the rest wait as reserves.
            const teamSize = showdownTeamSize(format);
            const petIds: string[] = Array.isArray(body.petIds)
                ? body.petIds.map((v: unknown) => String(v)).slice(0, teamSize)
                : [];
            if (petIds.length < size || new Set(petIds).size !== petIds.length) {
                return res.status(400).json({ error: `Pick at least ${size} distinct pets for ${format} (up to ${teamSize} with a bench).` });
            }

            const mySave = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const myChar = mySave?.character as Record<string, unknown> | undefined;
            const myPets = activeCarriedPets<Record<string, unknown>>(myChar ?? {}).map(projectCurrentPetSpecies);
            const chosen = petIds
                .map((id) => myPets.find((pet) => String(pet?.id ?? '') === id))
                .filter(Boolean) as unknown as Pet[];
            if (chosen.length !== petIds.length) return res.status(409).json({ error: 'A chosen pet is not in your carried roster.' });
            // Busy gating is deliberately ONE-directional for v1: a pet that is
            // breeding/on expedition cannot ENTER a Showdown, but an
            // in-flight Showdown session does not stamp the pet as busy for
            // other systems — the sealed snapshot is independent, the session
            // pays a flat level-based reward, and a 45-min KV lease is not a
            // durable assignment worth save-field + manifest churn. Revisit if
            // Showdown ever grants per-pet progression.
            const busyIssue = showdownBusyIssue(myChar ?? {}, chosen);
            if (busyIssue) return res.status(409).json({ error: busyIssue });

            const seed = randomInt(1, 0x7fffffff);
            // The AI fields a team the same SIZE as the player's (bench parity),
            // and in a sparring bout at the same level AND rarity, pet for pet.
            const { pets: enemyPets, teamName } = buildColosseumAiTeam(chosen, chosen.length, tier, seed, sparring);
            if (enemyPets.length !== chosen.length) return res.status(500).json({ error: 'Could not assemble an opponent team.' });
            const sessionId = randomUUID().replace(/-/g, '');
            const session = createShowdownSession({
                // Live fight: role partner bonds apply (SHOWDOWN_PARTNER_BONDS).
                partnerRules: true,
                sessionId, playerName, format, tier, seed,
                playerPets: chosen, enemyPets, enemyTeamName: teamName,
                // This entry point is the player choosing a tier and an AI team
                // to fight, on demand and without limit — practice, so it pays
                // nothing. Sealed at start, never taken from the request body.
                rewardEligible: false,
            });
            armTurnDeadline(session);
            await kv.set(sessionKey(playerName, sessionId), session, { ex: SESSION_TTL_SECONDS });
            await publishShowdownPresence(kv, playerName, sessionId); // F01: a live showdown is provable presence
            return res.status(200).json({ ok: true, state: viewOf(session) });
        }

        if (action === 'arena') {
            /*
             * THE PAID ARENA BOUT — the Coliseum's reward loop, on the Showdown
             * engine. This is deliberately a SEPARATE entry from 'start', and
             * the difference is the whole reason the split exists:
             *
             *   start  — you choose the tier and the fight, without limit. That
             *            is sparring: rewardEligible false, no counters, no cap
             *            consumed. (See settleShowdownWin.)
             *   arena  — the ARENA matches you. You do not pick the tier, the
             *            opponent is scaled to you, the daily cap is enforced,
             *            and a win pays. A player-chosen tier here would make
             *            the faucet a difficulty slider.
             *
             * Everything that decides the payout is SEALED into the session at
             * kickoff and never read from the request body afterwards — the
             * mint-token pattern this repo requires for client-reported
             * rewards. settleShowdownWin pays from session.sealedOpponentLevel
             * and nothing else.
             */
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-showdown-arena', 20, 60_000, identity.name))) return;
            const format: ShowdownFormat = body.format === '2v2' ? '2v2' : body.format === '3v3' ? '3v3' : '1v1';
            const size = SHOWDOWN_FORMAT_SIZE[format];
            const teamSize = showdownTeamSize(format);
            const petIds: string[] = Array.isArray(body.petIds)
                ? body.petIds.map((v: unknown) => String(v)).slice(0, teamSize)
                : [];
            if (petIds.length < size || new Set(petIds).size !== petIds.length) {
                return res.status(400).json({ error: `Pick at least ${size} distinct pets for ${format} (up to ${teamSize} with a bench).` });
            }

            const mySave = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const myChar = mySave?.character as Record<string, unknown> | undefined;
            if (!myChar) return res.status(404).json({ error: 'No save found.' });
            const pendingId = arenaAdmissionId(myChar);
            if (pendingId) {
                const pending = await kv.get<ShowdownSession>(showdownAdmissionKey(playerName, pendingId));
                if (pending?.playerName === playerName && pending.rewardEligible && !pending.finished) {
                    return res.status(200).json({ ok: true, resumed: true, state: viewOf(pending), character: myChar, _saveVersion: Number(mySave?._saveVersion ?? 0) });
                }
            }
            const myPets = activeCarriedPets<Record<string, unknown>>(myChar).map(projectCurrentPetSpecies);
            const chosen = petIds
                .map((id) => myPets.find((pet) => String(pet?.id ?? '') === id))
                .filter(Boolean) as unknown as Pet[];
            if (chosen.length !== petIds.length) return res.status(409).json({ error: 'A chosen pet is not in your carried roster.' });

            // Same busy gating as the practice entry: a pet that is breeding
            // or away cannot be fielded. Training can continue during combat.
            const busyIssue = showdownBusyIssue(myChar, chosen);
            if (busyIssue) return res.status(409).json({ error: busyIssue });

            /*
             * HOLLOW GATE BINDING (optional). A Hollow Gate pet encounter is
             * still an arena bout — same engine, same bench, same cinematics —
             * but the world started it, the opponent is the run's own Hound,
             * and it pays HOLLOW GATE rewards, not the arena faucet. So it is
             * validated exactly as battle-start validated it (run token +
             * combat binding + claim check), fields the server-built Hound, and
             * seals itself reward-INELIGIBLE so a run cannot also farm ryo.
             */
            const hgBody = body.hollowGate && typeof body.hollowGate === 'object'
                ? body.hollowGate as Record<string, unknown>
                : null;
            let hollowGate: ShowdownHollowGateBinding | null = null;
            let hollowHound: Pet | null = null;
            if (hgBody) {
                const runId = String(hgBody.runId ?? '').slice(0, 96);
                const runToken = String(hgBody.token ?? '').slice(0, 64);
                const houndId = String(hgBody.houndId ?? '').slice(0, 96);
                if (!runId || !runToken || format !== '1v1' || !isHollowHoundEncounterId(houndId)) {
                    return res.status(400).json({ error: 'Invalid Hollow Gate pet encounter.' });
                }
                const [binding, run] = await Promise.all([
                    kv.get<HollowGateCombatBinding>(hollowGateCombatBindingKey(runId)),
                    kv.get<HollowGateRunToken>(hollowGateRunKey(playerName, runToken)),
                ]);
                const validation = validateHollowGatePetClaim({
                    binding, activeEncounter: run?.activeEncounter, playerName, token: runToken,
                });
                if (!validation.ok) {
                    return res.status(409).json({ error: `Hollow Gate pet encounter rejected: ${validation.reason}.` });
                }
                if (binding?.runId !== runId) {
                    return res.status(409).json({ error: 'Hollow Gate pet encounter binding drifted.' });
                }
                hollowHound = buildServerHollowHound(chosen[0], binding.floor, houndId, binding.kind as HollowGateHoundKind);
                hollowGate = { runId, petIds: chosen.map((p) => String(p.id)) };
            }

            // The cap is checked BEFORE the fight, not only at settlement. A
            // capped player would otherwise fight a full bout and be told at
            // the end that it was never going to pay. A Hollow Gate bout skips
            // it: it never touches the arena faucet.
            if (!hollowGate) {
                const today = utcDateKey();
                const capped = String(myChar.lastDailyReset ?? '') === today ? Number(myChar.dailyPetWins ?? 0) : 0;
                if (capped >= DAILY_ARENA_WIN_CAP) {
                    return res.status(409).json({ error: 'You have hit the daily arena win limit. Come back tomorrow.', capped: true });
                }
            }

            // The ARENA picks the opposition, scaled to the team you brought —
            // never a tier from the body, which would let a player dial the
            // faucet's difficulty down and farm it.
            const strongestLevel = Math.max(1, ...chosen.map(p => Math.min(100, Number(p.level) || 1)));
            const tier: ShowdownTier = strongestLevel >= 60 ? 'champion' : strongestLevel >= 30 ? 'warrior' : 'scrapper';
            const seed = randomInt(1, 0x7fffffff);
            // A Hollow Gate encounter fields the run's own Hound; everything
            // else gets the arena's scaled AI team.
            const built = hollowHound
                ? { pets: [hollowHound], teamName: hollowHound.name }
                : buildColosseumAiTeam(chosen, chosen.length, tier, seed);
            const enemyPets = built.pets;
            const teamName = built.teamName;
            if (!enemyPets.length) return res.status(500).json({ error: 'Could not assemble an opponent team.' });

            const opened = await admitShowdown(playerName, async admittedCharacter => {
                let character = admittedCharacter;
                const existingId = arenaAdmissionId(character);
                const existing = existingId ? await kv.get<ShowdownSession>(showdownAdmissionKey(playerName, existingId)) : null;
                if (existing?.playerName === playerName && existing.rewardEligible && !existing.finished) {
                    return { ok: true as const, session: existing, character, write: false };
                }
                // The previous admission's row expired: a paid fight that lapsed
                // unplayed returns the consumables it spent, in this same write.
                if (existingId && !existing) {
                    const played = !!(await kv.get(showdownPlayedKey(playerName, existingId)));
                    character = refundLapsedAdmission(character, played);
                }
                const currentRoster = activeCarriedPets<Pet>(character);
                const currentChosen = petIds.map(id => currentRoster.find(pet => pet.id === id)).filter(Boolean) as Pet[];
                if (currentChosen.length !== petIds.length) return { ok: false as const, status: 409, error: 'A selected companion is no longer carried.' };
                const busy = showdownBusyIssue(character, currentChosen);
                if (busy) return { ok: false as const, status: 409, error: busy };
                const daily = String(character.lastDailyReset ?? '') === utcDateKey() ? Number(character.dailyPetWins ?? 0) : 0;
                if (daily >= DAILY_ARENA_WIN_CAP) return { ok: false as const, status: 409, error: 'You have hit the daily arena win limit. Come back tomorrow.' };
                const currentLevel = Math.max(1, ...currentChosen.map(pet => Math.min(100, Number(pet.level) || 1)));
                const currentTier: ShowdownTier = currentLevel >= 60 ? 'champion' : currentLevel >= 30 ? 'warrior' : 'scrapper';
                const currentEnemy = hollowHound ? { pets: [hollowHound], teamName: hollowHound.name }
                    : buildColosseumAiTeam(currentChosen, currentChosen.length, currentTier, seed);
                const sessionId = randomUUID().replace(/-/g, '');
                const session = createShowdownSession({
                    // Live fight: role partner bonds apply (SHOWDOWN_PARTNER_BONDS).
                    partnerRules: true,
                    sessionId, playerName, format, tier: currentTier, seed,
                    playerPets: currentChosen, enemyPets: currentEnemy.pets, enemyTeamName: currentEnemy.teamName,
                    // Parent-bound battles settle their own purse; paid arena eligibility is server-sealed.
                    rewardEligible: !hollowGate,
                });
                if (hollowGate) session.bindingKind = 'hollow-gate';
                armTurnDeadline(session);
                return { ok: true as const, session, character: { ...character, petShowdownAdmission: { sessionId, at: Date.now() } } };
            });
            if (!opened.ok) return res.status(opened.status).json({ error: opened.error });
            const session = opened.session;
            const sessionId = session.sessionId;
            await publishShowdownPresence(kv, playerName, sessionId); // F01: a live showdown is provable presence
            if (hollowGate) {
                // Server-only bookkeeping, stored beside the session and never
                // surfaced to the client.
                await kv.set(showdownHollowGateKey(playerName, sessionId), hollowGate, { ex: SESSION_TTL_SECONDS });
            }
            return res.status(200).json({ ok: true, state: viewOf(session), dailyCap: DAILY_ARENA_WIN_CAP, character: opened.character, _saveVersion: opened._saveVersion });
        }

        if (action === 'encounter') {
            /*
             * THE AUTHORED ENCOUNTER — the last entry that fights an opponent
             * neither the arena nor a ladder picked: the relic-dungeon Rare Beast
             * Seal, and an admin-authored VN choice with a pet battle in it.
             *
             * These are why the legacy client sim survived. Showdown had no entry
             * that would fight a caller-specified opponent, and the obvious fix —
             * letting the client post the opponent's stats — is exactly the
             * surface this repo does not allow. So the request carries a SELECTOR
             * and nothing else: a dungeon run token, or an event id plus the
             * authored (petId, difficulty) pair naming which choice it is. The
             * server rebuilds the opponent from ITS OWN authored content
             * (_authored-encounter.ts) and never reads a stat, level, kit or name
             * off the wire.
             *
             * IT PAYS NOTHING — the seal below is a hard false. The dungeon's
             * rewards belong to its own run settlement and the event's to its
             * completion;
             * this endpoint decides an OUTCOME, not a purse. That also means the
             * daily arena cap is untouched, exactly as a Hollow Gate bout is.
             *
             * FORMAT IS 1v1 WITH NO BENCH, on purpose. Every other Showdown entry
             * carries reserves, but this one replaces a fight that was one pet
             * against one beast — handing the player three pets against a single
             * authored boss would move the difficulty far more than the engine
             * swap does, and the whole point of porting these is that the ENGINE
             * is the only thing that changes.
             */
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-showdown-encounter', 20, 60_000, identity.name))) return;
            const spec = body.encounter && typeof body.encounter === 'object' && !Array.isArray(body.encounter)
                ? body.encounter as Record<string, unknown>
                : null;
            const kind = String(spec?.kind ?? '');
            if (kind !== 'dungeon-seal' && kind !== 'story-event') {
                return res.status(400).json({ error: 'Unknown authored encounter.' });
            }
            const myPetId = Array.isArray(body.petIds) ? String(body.petIds[0] ?? '').slice(0, 96) : '';
            if (!myPetId) return res.status(400).json({ error: 'Pick one pet for this encounter.' });

            if (kind === 'dungeon-seal') {
                // `slot: 'hold'` is the beast duel an elemental boss fight pauses into.
                if (spec?.slot !== undefined && spec.slot !== 'guardian' && spec.slot !== 'hold') {
                    return res.status(400).json({ error: 'The Dungeon Pet slot is invalid.' });
                }
                const opened = await startDungeonShowdown(playerName, String(spec?.runToken ?? ''), myPetId, spec?.slot === 'hold' ? 'hold' : 'guardian');
                if (!opened.ok) return res.status(409).json({ error: opened.error });
                return res.status(200).json({ ok: true, ...('session' in opened ? { state: viewOf(opened.session) } : { completed: true }), character: opened.character, _saveVersion: opened._saveVersion });
            }

            const mySave = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const myChar = mySave?.character as Record<string, unknown> | undefined;
            if (!myChar) return res.status(404).json({ error: 'No save found.' });
            const myPets = activeCarriedPets<Record<string, unknown>>(myChar).map(projectCurrentPetSpecies);
            const mine = myPets.find((pet) => String(pet?.id ?? '') === myPetId) as unknown as Pet | undefined;
            if (!mine) return res.status(409).json({ error: 'That pet is not in your carried roster.' });
            const encounterBusy = showdownBusyIssue(myChar, [mine]);
            if (encounterBusy) return res.status(409).json({ error: encounterBusy });

            let beast: Pet | null = null;
            let tier: ShowdownTier = 'champion';
            {
                const eventId = String(spec?.eventId ?? '').trim().slice(0, 120);
                if (!eventId) return res.status(400).json({ error: 'An event id is required.' });
                const events = await loadAdminEventObjects();
                const authored = findAuthoredPetBattle(events.get(eventId), spec?.petId, spec?.difficulty);
                if (!authored) {
                    return res.status(409).json({ error: 'That event has no such authored pet encounter.' });
                }
                beast = buildAuthoredEventBeast(authored);
                // The authored difficulty is the only thing that may steer the
                // AI's sharpness, and it comes from the AUTHORED row, not the
                // request — the same reason the arena derives its own tier.
                tier = authored.difficulty === 'easy' ? 'scrapper'
                    : authored.difficulty === 'hard' || authored.difficulty === 'impossible' ? 'champion'
                        : 'warrior';
            }
            if (!beast) return res.status(409).json({ error: 'This encounter has no opponent to field.' });

            const seed = randomInt(1, 0x7fffffff);
            const sessionId = randomUUID().replace(/-/g, '');
            const session = createShowdownSession({
                // Live fight: role partner bonds apply (SHOWDOWN_PARTNER_BONDS).
                partnerRules: true,
                sessionId, playerName, format: '1v1', tier, seed,
                playerPets: [mine], enemyPets: [beast], enemyTeamName: beast.name,
                rewardEligible: false,
            });
            armTurnDeadline(session);
            await kv.set(sessionKey(playerName, sessionId), session, { ex: SESSION_TTL_SECONDS });
            await publishShowdownPresence(kv, playerName, sessionId); // F01: a live showdown is provable presence
            return res.status(200).json({ ok: true, state: viewOf(session) });
        }

        const sessionIdRaw = String(body.sessionId ?? '').trim();
        if (!/^[A-Za-z0-9]{8,64}$/.test(sessionIdRaw)) {
            return res.status(400).json({ error: 'Invalid session id.' });
        }
        const key = sessionKey(playerName, sessionIdRaw);

        if (action === 'state') {
            // A resume view is one read per screen entry, so this ceiling is far
            // above honest use; it is here so an unlimited KV read loop can't be
            // pointed at the session store, same as every sibling pet endpoint.
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-showdown-state', 30, 60_000, identity.name))) return;
            const session = await kv.get<ShowdownSession>(key);
            if (!session || session.playerName !== playerName) return res.status(404).json({ error: 'No active showdown.' });
            if (!(await dungeonShowdownIsActive(playerName, session))) return res.status(409).json({ error: 'This battle no longer belongs to the active Dungeon run.' });
            return res.status(200).json({ ok: true, state: viewOf(session) });
        }

        if (action === 'forfeit') {
            /*
             * A FORFEIT IS A CONCESSION, not an escape.
             *
             * This used to delete the session and answer ok. For a practice bout
             * that is harmless — a loss pays nothing either way — but the moment
             * a bout became BOUND to something (a Hollow Gate encounter), it
             * turned into a way to walk out of a fight the run is waiting on:
             * the receipt is minted by the finishing turn, so a deleted session
             * left the Gate with a sealed encounter and no outcome to settle,
             * and no path back to one.
             *
             * So a forfeit now DECIDES the session as a loss and runs the same
             * bound-encounter handshake the finishing turn runs. Conceding is
             * still free of reward consequences (a loss never pays), but it can
             * no longer strand the thing that was waiting for the answer.
             */
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-showdown-forfeit', 20, 60_000, identity.name))) return;
            const conceded = await withKvLock(key, async () => {
                const session = await kv.get<ShowdownSession>(key);
                if (!session || session.playerName !== playerName) return null;
                if (!(await dungeonShowdownIsActive(playerName, session))) return { bindingMissing: true as const };
                const bindings = await refreshShowdownBindings(playerName, session);
                if (isShowdownBindingMissing(session, bindings)) return { bindingMissing: true as const };
                if (!session.finished) {
                    // A concession is a decided loss, never a refundable lapse.
                    if ((session as AdmittedShowdown).consumablesCommitted) {
                        await kv.set(showdownPlayedKey(playerName, session.sessionId), 1);
                    }
                    session.finished = true;
                    session.outcome = 'loss';
                    session.turnDeadlineAt = undefined;
                    await kv.set(key, session, { ex: SESSION_TTL_SECONDS });
                    await retireShowdownPresence(kv, playerName, session.sessionId);
                }
                return { session, bindings };
            }, { failClosed: true });
            if (!conceded) return res.status(200).json({ ok: true });
            if ('bindingMissing' in conceded) {
                return res.status(503).json({ error: 'This bound Showdown is safe, but its campaign record is unavailable. Retry before conceding.' });
            }
            const { session: concededSession, bindings } = conceded;
            if (concededSession.bindingKind === 'journey') {
                const progress = await settleJourneyFight(playerName, concededSession);
                return res.status(200).json({ ok: true, conceded: true, state: viewOf(concededSession), firstPact: { progress } });
            }
            if (concededSession.dungeonRun) {
                const recorded = await settleDungeonShowdown(playerName, concededSession);
                if (!recorded.ok) return res.status(409).json({ error: recorded.error });
                return res.status(200).json({ ok: true, conceded: true, state: viewOf(concededSession), character: recorded.character, _saveVersion: recorded._saveVersion });
            }
            const hgBinding = bindings.hollowGate;
            if (hgBinding) {
                // `nx`, so a concession cannot overwrite an outcome the fight
                // already reached — and a re-posted forfeit is a no-op.
                await mintHollowGatePetReceipt(playerName, concededSession.sessionId, hgBinding, concededSession.outcome ?? 'loss');
                return res.status(200).json({
                    ok: true,
                    conceded: true,
                    state: viewOf(concededSession),
                    hollowGate: { runId: hgBinding.runId, petReceipt: concededSession.sessionId },
                });
            }
            const crisisBinding = bindings.worldCrisis80;
            if (crisisBinding?.crisisId === WORLD_CRISIS_80_ID) {
                const crisis = await recordWorldCrisis80Defense({
                    playerName,
                    village: crisisBinding.village,
                    sourceId: crisisBinding.sourceId,
                    proofId: `showdown:${concededSession.sessionId}`,
                    path: 'companion',
                    outcome: 'loss',
                });
                return res.status(200).json({
                    ok: true,
                    conceded: true,
                    state: viewOf(concededSession),
                    worldCrisis80: { crisis, contributed: false, village: crisisBinding.village },
                });
            }
            const firstPactBinding = bindings.firstPact;
            if (firstPactBinding) {
                const standingRound = firstPactStandingCourtRound(firstPactBinding.encounterId);
                const exhibitionRound = firstPactExhibitionRound(firstPactBinding.encounterId);
                const concededProof = `showdown:${concededSession.sessionId}`;
                // Conceding ends a run (Exhibition, Unbroken, Standing Court) the
                // way a loss would. Story battles and plain replays record nothing.
                const settled = exhibitionRound && firstPactBinding.exhibitionRunId
                    ? await settleExhibitionBattle(playerName, firstPactBinding.exhibitionRunId, exhibitionRound.id,
                        concededSession.outcome ?? 'loss', concededProof, firstPactBinding.exhibitionOpponents ?? [])
                    : firstPactBinding.replay?.unbroken
                    ? await settleFirstPactReplayBattle(playerName, firstPactBinding.encounterId, firstPactBinding.replay,
                        concededSession.outcome ?? 'loss', concededProof)
                    : standingRound && !firstPactBinding.replay
                    ? await settleFirstPactStandingCourtBattle(playerName, standingRound.id,
                        concededSession.outcome ?? 'loss', concededProof)
                    : { progress: await readFirstPactProgress(playerName), advanced: false };
                await clearPendingRunBattle(playerName, concededSession.sessionId);
                return res.status(200).json({
                    ok: true,
                    conceded: true,
                    state: viewOf(concededSession),
                    firstPact: { encounterId: firstPactBinding.encounterId, ...settled },
                });
            }
            // A lost finishing response can leave a won bout awaiting payout.
            // A concession must not delete that result before it is recovered.
            if (concededSession.outcome === 'win') return res.status(409).json({ error: 'Your pets have already won. Recover the battle result before leaving.' });
            // Unbound bout: nothing is waiting on it, so the session goes away
            // as before rather than lingering for a full lease.
            if (concededSession.rewardEligible) await clearArenaAdmission(playerName, concededSession.sessionId);
            await kv.del(key).catch(() => undefined);
            return res.status(200).json({ ok: true, conceded: true });
        }

        if (action === 'turn') {
            if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-showdown-turn', 60, 60_000, identity.name))) return;
            const expectedRound = body.expectedRound;
            if (expectedRound !== undefined && (!Number.isSafeInteger(expectedRound) || Number(expectedRound) < 0)) {
                return res.status(400).json({ error: 'Invalid expected round.' });
            }
            // Bind new-client commands to the displayed round under the same
            // session lock. Serialization alone lets a retry spend the next round.
            const turnResult = await withKvLock(key, async () => {
                const session = await kv.get<ShowdownSession>(key);
                if (!session || session.playerName !== playerName) return { error: 404 as const };
                if (!(await dungeonShowdownIsActive(playerName, session))) return { error: 409 as const };
                const bindings = await refreshShowdownBindings(playerName, session);
                if (isShowdownBindingMissing(session, bindings)) return { error: 503 as const };
                if (session.finished) {
                    // Already resolved (e.g. payout retry after a 503): no new
                    // events; fall through to settlement below. Flagged so the
                    // settle path can tell a genuine finish from a re-post.
                    return { session, events: [], replayed: true, bindings };
                }
                if (expectedRound !== undefined && expectedRound !== session.round) {
                    // A dropped response can be retried safely. Return the latest
                    // authoritative state without advancing combat or its lease.
                    // Omitted round remains compatible with older clients and
                    // existing terminal-settlement recovery callers.
                    return { session, events: [], replayed: true, bindings };
                }
                const playerIds = new Set(session.player.map((p) => p.id));
                const commands = parseCommands(body.commands, session.player.length)
                    .filter((c) => playerIds.has(c.petId));
                // Before the first round of a paid admission: once played, its
                // spent items are used (refundLapsedAdmission). A failed write
                // refuses the round rather than leaving it refundable.
                if (session.round === 0 && (session as AdmittedShowdown).consumablesCommitted) {
                    await kv.set(showdownPlayedKey(playerName, session.sessionId), 1);
                }
                const events = session.journeyEncounterId ? resolveJourneyRound(session,commands)
                    : resolveShowdownRound(session,commands,chooseShowdownAiCommands(session));
                if (session.finished) session.circuitFinishedAt = Date.now();
                armTurnDeadline(session);
                await kv.set(key, session, { ex: SESSION_TTL_SECONDS });
                if (session.finished) await retireShowdownPresence(kv, playerName, session.sessionId);
                return { session, events, replayed: false, bindings };
            }, { failClosed: true });

            if ('error' in turnResult) {
                if (turnResult.error === 409) return res.status(409).json({ error: 'This battle no longer belongs to the active Dungeon run.' });
                return turnResult.error === 404
                    ? res.status(404).json({ error: 'No active showdown.' })
                    : res.status(503).json({ error: 'This bound Showdown is safe, but its campaign record is unavailable. Retry this turn.' });
            }
            const { session, events, replayed, bindings } = turnResult;

            if (!session.finished) {
                return res.status(200).json({ ok: true, events, state: viewOf(session) });
            }
            if (session.bindingKind === 'journey') {
                const progress = await settleJourneyFight(playerName, session);
                return res.status(200).json({ ok: true, events, state: viewOf(session), reward: 0, firstPact: { progress } });
            }

            if (session.dungeonRun) {
                const recorded = await settleDungeonShowdown(playerName, session);
                if (!recorded.ok) return res.status(409).json({ error: recorded.error });
                return res.status(200).json({ ok: true, events, state: viewOf(session), reward: 0, practice: true, character: recorded.character, _saveVersion: recorded._saveVersion });
            }

            // Finishing turn: settle, then KEEP the finished session for one
            // normal TTL instead of deleting it. Deleting made a dropped reply
            // unrecoverable — the ryo was already paid under the save lock, but
            // the retry found no session and the client told the winner "no
            // result was recorded". Retaining it lets the retry hit the
            // already-resolved branch above, which returns the terminal state
            // and no new events.
            //
            // Only the turn that FINISHES the fight stamps that lease. Stamping
            // it on every re-post kept a settled session warm for as long as
            // someone kept posting, with no expiry to run out.
            // Read the server-only parent sidecar BEFORE ordinary settlement.
            // A retained pre-cutover Hollow Gate win must never receive paid
            // arena ryo, counters, witness cards, or Legacy progress while its
            // (possibly ambiguous) parent proof is being rejected below.
            const hgBinding = bindings.hollowGate;
            const crisisBinding = bindings.worldCrisis80;
            const firstPactBinding = bindings.firstPact;
            let settlement: Record<string, unknown> = { reward: 0 };
            if (!hgBinding && !crisisBinding && !firstPactBinding && session.outcome === 'win') {
                settlement = await settleShowdownWin(playerName, session);
                if (settlement.circuitEligible === true && session.circuitFinishedAt !== undefined) {
                    await recordCircuitPendingVictory(playerName, 'pets', { matchId: session.sessionId, startedAt: session.createdAt, finishedAt: session.circuitFinishedAt });
                }
                if (settlement.progressionEligible === true) {
                    const legacyApplied = await bumpLegacyStats(
                        playerName,
                        { petDuelWins: 1 },
                        {
                            receiptId: `pet-showdown:${session.sessionId}`,
                            characterForBootstrap: legacyBootstrapBeforeCounterIncrement(
                                settlement.character as Record<string, unknown> | undefined,
                                'totalPetWins',
                            ),
                        },
                    );
                    if (legacyApplied) {
                        await kv.set(
                            paidReceiptKey(playerName, `sd:${session.sessionId}`),
                            { sessionId: session.sessionId, at: Date.now(), legacyApplied: true },
                            { ex: PAID_RECEIPT_TTL_SECONDS },
                        ).catch(() => undefined);
                        // Clan objective bars: the committed paying win, once by its
                        // session (a replayed finishing turn credits nothing twice).
                        const clanObjectiveCredit = await creditPetDuelWin(playerName, `pet-showdown:${session.sessionId}`);
                        if (clanObjectiveCredit) settlement = { ...settlement, clanObjectiveCredit };
                    } else {
                        return res.status(503).json({
                            error: 'The arena win is safe, but its Legacy record is still being sealed. Retry the finishing turn.',
                            code: 'legacy-delivery-pending',
                            retryable: true,
                        });
                    }
                }
            }
            if (session.rewardEligible) await clearArenaAdmission(playerName, session.sessionId);
            if (!replayed) await kv.set(key, session, { ex: SESSION_TTL_SECONDS }).catch(() => undefined);
            /*
             * HOLLOW GATE HANDSHAKE. A bound bout mints the receipt the run's
             * settlement endpoint consumes — on a LOSS as well as a win, because
             * a defeat is a real Hollow Gate outcome (it ends the run) and
             * combat-settle.ts must be able to read it. The durable writer means
             * a re-posted finishing turn cannot rewrite a decided encounter, and the receipt
             * is keyed by session id, so the session the player fought IS the
             * handle they settle with — nothing client-supplied in between.
             *
             * Minted AFTER the finished session is persisted: the receipt
             * points at this session id, so the thing it points to has to be
             * durable first. Same discipline as the paid-receipt write.
             */
            if (hgBinding) {
                const parent = await kv.get<HollowGateCombatBinding>(hollowGateCombatBindingKey(hgBinding.runId));
                if (!session.outcome
                    || !hollowGatePetAuthorityMatches(parent, 'showdown', session.sessionId)
                    || parent?.playerName !== playerName
                    || parent.status !== 'active'
                    || parent.settledAt) {
                    return res.status(409).json({ error: 'This Hollow Gate encounter is bound to a different pet battle proof.' });
                }
                if (!await mintHollowGatePetReceipt(playerName, session.sessionId, hgBinding, session.outcome)) {
                    return res.status(503).json({ error: 'Could not seal the exact Hollow Gate pet result. Please retry.' });
                }
                settlement = { ...settlement, hollowGate: { runId: hgBinding.runId, petReceipt: session.sessionId } };
            }
            if (crisisBinding?.crisisId === WORLD_CRISIS_80_ID && session.outcome) {
                const crisis = await recordWorldCrisis80Defense({
                    playerName,
                    village: crisisBinding.village,
                    sourceId: crisisBinding.sourceId,
                    proofId: `showdown:${session.sessionId}`,
                    path: 'companion',
                    outcome: session.outcome,
                });
                // A won companion-front deployment pays the side-mode purse
                // (owner amendment A7), as the shinobi front does
                // (api/world-crisis-80/combat-settle.ts). Receipted in the save,
                // so a re-post of the finished turn answers with the same purse.
                const purse = session.outcome === 'win'
                    ? await creditActivityPurse({
                        mode: 'crisis80',
                        playerSlug: playerName,
                        outcomeId: `showdown:${session.sessionId}`,
                        startedAt: session.createdAt,
                        minutes: activityPurseMinutes(session.createdAt, session.circuitFinishedAt),
                    })
                    : null;
                settlement = {
                    ...settlement,
                    worldCrisis80: {
                        crisis,
                        contributed: session.outcome === 'win',
                        village: crisisBinding.village,
                        ...(purse ? { purse: publicActivityPurse(purse) } : {}),
                    },
                    ...(purse?.save ? { character: purse.save.character, _saveVersion: purse.save._saveVersion } : {}),
                };
            }
            if (firstPactBinding && session.outcome) {
                const firstPact = await settleBoundCourtOutcome(playerName, { ...firstPactBinding, sessionId: session.sessionId },
                    session.outcome, session.player.map(pet => pet.id));
                await clearPendingRunBattle(playerName, session.sessionId);
                settlement = {
                    ...settlement,
                    firstPact: { encounterId: firstPactBinding.encounterId, ...firstPact },
                };
            }
            return res.status(200).json({ ok: true, events, state: viewOf(session), ...settlement });
        }

        return res.status(400).json({ error: 'Unknown action.' });
    } catch (err) {
        if (err instanceof JourneyError) return res.status(err.status).json({ error: err.message });
        // A lost commit race wrote nothing and the finished session replays its
        // settle exactly, so it gets the same retryable 503 the client auto-retries.
        if (err instanceof LockContendedError || isPlayerSaveVersionConflict(err)) {
            return res.status(503).json({ error: 'Showdown is busy. Please retry.' });
        }
        console.error('[pet/showdown]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
