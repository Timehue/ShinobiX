import { settleRankedRelicReward } from './_relic-reward.js';
import { kv } from '../_storage.js';
import { isCancelledUnstartedPvpDuel } from '../../shared/pvp-cancellation.js';
import { withKvLock } from '../_lock.js';
import { hasRecentIpOrFpOverlapStrict } from '../_player-ips.js';
import {
    RECEIPT_TTL_SEC,
    buildBattleReceipt,
    indexBattleForParticipants,
    receiptKey,
    type BattleReceipt,
} from '../_receipts.js';
import { safeName } from '../_utils.js';
import { recordPvpCombatUsage } from '../_combat-usage.js';
import {
    discoverAcceptedKageDuelPointer,
    kageDuelKey,
    parseKageDuelPointer,
    recordPendingKageSettle,
    settleKageDuelFromSession,
} from '../village/_kage-settle.js';
import { confirmPlayerRankedTerminalEffects } from './_ranked-terminal-effects.js';
import { grantVanguardRewardsForSession } from './_vanguard-rewards.js';
import {
    isPlayerRankedV2Session,
    pvpSessionMayGrantProgress,
    pvpSessionMayScoreClanWar,
    pvpSessionMayScoreWar,
    type PvpSession,
} from './session.js';
import type { PlayerRankedJournal } from './_player-ranked-journal.js';
import { replayCommittedPvpActionReceipt } from './_action-receipt-replay.js';
import { ensurePvpTerminalRecoveryPublication } from './_reward-recovery.js';
import { releaseBattleChallengeNotices } from './_challenge-inbox-release.js';
import { settlePvpTerminalVitals } from './_vitals-settlement.js';
import { settleTerminalWorldRaid, type TerminalWorldSettlement } from './_terminal-world-raid.js';
import { pvpWorldBattleSector, settlePvpSectorWarContinuation } from './_sector-war-continuation.js';
import { settleCoastContestDuel } from '../coast/_land-duel.js';
import { settleMerchantDuel } from '../world/_merchant-run.js';
import { settleMessengerDuel } from '../world/_sealed-messenger.js';
import { damageRuinsForWorldBattle } from '../sector/_ruin-battle-damage.js';
import type { SectorWarResolutionReceipt } from '../_sector-war-store.js';
import { cancelUnjoinedClanWarChallenge, settlePvpClanWarContinuation } from '../clan/war/_pvp-settlement.js';
import type { PvpClanWarSettlement } from '../clan/war/_pvp-settlement.js';
import { settlePvpLegacyProgress } from '../_legacy-pvp-settlement.js';
import { settleNpcDuelWin } from '../_npc-duel.js';

export type CommittedPvpTerminalReplay = {
    playerRankedJournal?: PlayerRankedJournal;
    clanWarSettlement?: PvpClanWarSettlement;
    sectorWarSettlement?: SectorWarResolutionReceipt;
    /**
     * What the barrier's own world-raid step settled, when it succeeded. The
     * claim reuses `raid` instead of settling the same proof a second time;
     * absent means "not settled here", never "nothing to settle".
     */
    worldSettlement?: TerminalWorldSettlement;
};

export type CommittedPvpTerminalReplayOptions = {
    /**
     * The caller has just sealed this exact terminal row's recovery snapshot
     * (claim-rewards does so before anything else), so the barrier may skip
     * re-reading and re-comparing that multi-hundred-KB row. Pointer and
     * presence publication still run.
     */
    recoverySnapshotSealed?: boolean;
};

function jsonCanonical<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

function committedTerminalAt(session: PvpSession): number {
    for (const candidate of [session.endedAt, session.lastMoveAt, session.createdAt]) {
        const value = Number(candidate);
        if (Number.isSafeInteger(value) && value > 0) return value;
    }
    // Malformed legacy data remains deterministic across every helper retry.
    return 1;
}

function isBattleReceiptFor(value: unknown, battleId: string): value is BattleReceipt {
    return !!value
        && typeof value === 'object'
        && !Array.isArray(value)
        && (value as Partial<BattleReceipt>).battleId === battleId;
}

/** Persist the receipt body itself as the CAS authority (no marker/body gap). */
async function ensureCommittedBattleReceipt(session: PvpSession): Promise<BattleReceipt | null> {
    if (process.env.DISABLE_COMBAT_RECEIPTS === '1') return null;
    const key = receiptKey(session.battleId);
    const desired = jsonCanonical(buildBattleReceipt(session, committedTerminalAt(session)));
    const current = await kv.get<unknown>(key);
    // Existing pre-upgrade receipts and later settlement patches remain valid;
    // never overwrite an immutable battle record merely to normalize its shape.
    if (isBattleReceiptFor(current, session.battleId)) return current;
    if (current !== null) throw new Error('pvp-battle-receipt-conflict');
    try {
        if (await kv.compareSet(key, null, desired, { ex: RECEIPT_TTL_SEC })) {
            // This branch wins exactly once per battle, so it is where the
            // balance telemetry counts the fight. Fire-and-forget, never throws.
            recordPvpCombatUsage(session);
            return desired;
        }
    } catch (error) {
        const recovered = await kv.get<unknown>(key).catch(() => null);
        if (isBattleReceiptFor(recovered, session.battleId)) return recovered;
        throw error;
    }
    const recovered = await kv.get<unknown>(key);
    if (isBattleReceiptFor(recovered, session.battleId)) return recovered;
    throw new Error('pvp-battle-receipt-unconfirmed');
}

/*
 * One process serves every player, and a finishing move plus BOTH players'
 * reward claims all replay this saga for the same frozen terminal row within
 * about a second of each other: Realtime (or its SSE fallback) pushes the
 * terminal row to both clients within ~100ms of the move's CAS, so their claims
 * start while the mover's copy is still running. Side by side, the copies contend for the same fail-closed
 * save locks; each loser sleeps through the lock backoff and can 503 the player
 * into a manual Retry. Callers for the SAME committed row therefore share one
 * in-flight run. The entry is dropped the moment that run settles, so a failure
 * is never handed to a later caller, and a caller arriving afterwards still does
 * its own (idempotent) replay. Separate processes (a deploy overlap) still
 * serialize through the distributed locks inside, exactly as before.
 */
const inFlightTerminalReplays = new Map<string, Promise<CommittedPvpTerminalReplay>>();

function terminalReplayKey(session: PvpSession): string {
    return JSON.stringify([
        session.battleId,
        session.stateRevision ?? null,
        session.winner ?? null,
        session.createdAt ?? null,
        session.endedAt ?? null,
        session.lastMoveAt ?? null,
    ]);
}

/**
 * Help a terminal session's idempotent side effects forward.
 *
 * Callers must pass a projection that is already the exact committed KV row.
 * Nothing here mutates that row, so a failed/retried helper cannot publish an
 * uncommitted combat outcome. Ranked V2 intentionally propagates failures: its
 * non-expiring terminal row remains the durable recovery anchor until the
 * journal, item, Elo, Vanguard, and admission saga completes.
 */
export function replayCommittedPvpTerminalEffects(
    session: PvpSession,
    options: CommittedPvpTerminalReplayOptions = {},
): Promise<CommittedPvpTerminalReplay> {
    if (session.status !== 'done') return Promise.resolve({});
    const key = terminalReplayKey(session);
    const running = inFlightTerminalReplays.get(key);
    // Joiners read the settlement receipts; only the ranked journal is handed
    // on to further saga code, so each caller gets its own copy of it.
    if (running) {
        return running.then((replay) => (replay.playerRankedJournal
            ? { ...replay, playerRankedJournal: structuredClone(replay.playerRankedJournal) }
            : { ...replay }));
    }
    const timings = terminalStepTimings();
    const run = runCommittedPvpTerminalEffects(session, options, timings.mark);
    inFlightTerminalReplays.set(key, run);
    const release = () => {
        if (inFlightTerminalReplays.get(key) === run) inFlightTerminalReplays.delete(key);
    };
    run.then(release, release);
    run.then(() => timings.report(session.battleId, 'settled'), () => timings.report(session.battleId, 'failed'));
    return run;
}

/*
 * Both claims wait on this saga, so its length is the floor on how fast a PvP
 * result card can say "secured". On 2026-10-13 it took 2.5-2.9s in production
 * for two ordinary duels while every database statement it issues averaged
 * well under 10ms. A slow run names its slow step instead of being guessed at.
 */
const SLOW_TERMINAL_SAGA_MS = 1_500;

type TerminalStepMark = (step: string) => void;

function terminalStepTimings() {
    const startedAt = Date.now();
    let lastAt = startedAt;
    const steps: string[] = [];
    return {
        mark: (step: string) => {
            const now = Date.now();
            steps.push(`${step}=${now - lastAt}`);
            lastAt = now;
        },
        report: (battleId: string, outcome: 'settled' | 'failed') => {
            const total = Date.now() - startedAt;
            if (total < SLOW_TERMINAL_SAGA_MS) return;
            console.warn(`[pvp/terminal] slow terminal saga ${battleId} ${outcome} in ${total}ms: ${steps.join(' ') || 'no step finished'}`);
        },
    };
}

/** Test seam: how many terminal replays are currently shared in flight. */
export function _inFlightPvpTerminalReplayCount(): number {
    return inFlightTerminalReplays.size;
}

async function runCommittedPvpTerminalEffects(
    session: PvpSession,
    options: CommittedPvpTerminalReplayOptions,
    mark: TerminalStepMark,
): Promise<CommittedPvpTerminalReplay> {
    // Refresh both real-player recovery pointers from the exact committed row
    // and seal the terminal snapshot before shorter-lived presentation work.
    // A private-mode/full reload can then discover and repair completion without
    // any browser storage breadcrumb.
    await ensurePvpTerminalRecoveryPublication(kv, session.battleId, session, {
        snapshotSealed: options.recoverySnapshotSealed === true,
    });
    mark('recovery');
    // The defender's sector-attack notice outlives the duel in their inbox and
    // would route them back into it, however it ended (cancel, flee, knockout).
    await releaseBattleChallengeNotices(session);
    mark('notices');
    // A clan-war duel nobody fully joined (cancelled, or a 90 s no-show)
    // releases its accepted challenge and settles nothing for the war.
    if (session.rewardAuthority === 'clan-war' && !pvpSessionMayScoreClanWar(session)) {
        await cancelUnjoinedClanWarChallenge(session);
        mark('clan-war');
        return {};
    }
    if (isCancelledUnstartedPvpDuel(session)) return {};
    // A Cinderhold duel the player WON spends their daily NPC pay slot here, at
    // its settlement, once per battle (api/_npc-duel.ts, owner ruling
    // 2026-11-11 "Only player wins"), before any reward gate below reads it.
    // A loss or a draw spends nothing. A storage failure propagates and the
    // next terminal reader retries it.
    await settleNpcDuelWin(session);

    // A terminal retry is also the final action's durable replay path. The
    // capsule lives in the exact committed session, so no uncommitted move can
    // publish history and a crash after combat CAS remains repairable.
    await replayCommittedPvpActionReceipt(kv, session);
    mark('action-receipt');
    await settlePvpLegacyProgress(session);
    mark('legacy');
    await settleRankedRelicReward(session);
    mark('relic');

    // What the fight cost the two bodies. Settled HERE rather than in
    // claim-rewards so a continuous engagement still charges its damage when
    // the winner's browser never claims at all — the exact failure mode that
    // trapped winners on the victory screen in 2026-09. Each fighter carries
    // its own durable receipt, so this replays safely; a transient storage
    // failure propagates and the next terminal reader retries it.
    await settlePvpTerminalVitals(kv, session, {});
    mark('vitals');

    // Receipt and history writers are battle-id idempotent. Indexing is retried
    // even when the receipt writer reports "already exists", which repairs a
    // crash after the receipt but before one participant's history projection.
    let receipt: BattleReceipt | null = null;
    try {
        receipt = await ensureCommittedBattleReceipt(session);
        if (receipt) await indexBattleForParticipants(receipt, {
            lock: withKvLock,
            safeName,
        });
    } catch (error) {
        console.error('[pvp/terminal] battle history index failed', error);
    }
    mark('receipt-history');

    // Persist the Kage outcome before attempting the immediate seat transfer.
    // A missing pointer is a legitimate non-Kage battle. Once a pointer exists,
    // malformed/conflicting evidence or an unconfirmed seat CAS must propagate:
    // reward completion cannot ACK away the only recovery path for an official
    // Kage duel. The session itself is passed into settlement so a 48-hour
    // recovery snapshot can help forward after the live combat row expires.
    if (session.winner) {
        const pointerValue = await kv.get<unknown>(kageDuelKey(session.battleId));
        const pointer = pointerValue === null
            ? await discoverAcceptedKageDuelPointer(session)
            : parseKageDuelPointer(pointerValue);
        if (pointerValue !== null && !pointer) throw new Error('kage-duel-pointer-malformed');
        if (pointer) {
            await recordPendingKageSettle(pointer.village, session, pointer.challengeId);
            const settled = await settleKageDuelFromSession(pointer.village, session, Date.now(), {
                expectChallengeId: pointer.challengeId,
            });
            if (!settled.ok) {
                throw new Error(`kage-settlement-unconfirmed:${settled.status}:${settled.error}`);
            }
        }
    }
    mark('kage');

    // World Combat contests are server settlement, never a browser callback.
    // This runs for either participant's retry (and terminal move replay) before
    // reward completion can ACK-clear the recovery pointer. Ordinary world PvP
    // durably records a canonical no-op when no contest binding exists.
    const sectorWarSettlement = session.rewardAuthority === 'world' && pvpSessionMayScoreWar(session)
        ? await settlePvpSectorWarContinuation(session)
        : undefined;
    mark('sector-war');

    // The terminal PvP row is the exact opposite-side Clan War proof. Settle
    // wins, losses, and draws here so every terminal replay (including either
    // participant's claim after a lost response) closes the accepted challenge
    // before browser completion can ACK away its recovery pointer.
    const clanWarSettlement = session.rewardAuthority === 'clan-war'
        ? await settlePvpClanWarContinuation(session) ?? undefined
        : undefined;
    mark('clan-war');

    // World-raid progression and the village-war row, the last two settlements
    // that still required a browser to claim. Settled together and in that
    // order because the war row may only apply a sealed raid against the raid's
    // own territory proof. This never throws: claim-rewards remains the
    // authority and retries, and both settlers are proof-idempotent, so its
    // call simply replays whatever landed here.
    const worldSettlement = await settleTerminalWorldRaid(session);
    mark('world-raid');

    // A verified world fight damages the ruins of the sector it was fought in.
    // Spars, ranked and arena fights have no world authority and never count.
    // Battle-id idempotent per building; a failure never blocks the settlement.
    // A Cinderhold NPC duel leaves the sector's ruins alone: no raid (above).
    if (!session.firstPactRoad && session.rewardAuthority === 'world' && pvpSessionMayGrantProgress(session) && session.npcDuel?.version !== 1) {
        const now = Date.now(), endedAt = Number(session.endedAt);
        await damageRuinsForWorldBattle(kv, session.battleId, pvpWorldBattleSector(session), now,
            Number.isSafeInteger(endedAt) && endedAt > 0 && endedAt <= now ? endedAt : now)
            .catch(error => console.error('[pvp/terminal] ruin damage failed', error));
    }
    mark('ruin-damage');

    // A duel fought in a coast sector whose holder is defending it scores for
    // the winner's clan (api/coast/_land-duel.ts). Counted once per battle id.
    // A failure never blocks the settlement. This runs again when the other
    // fighter's settlement is read, so a transient failure usually still lands.
    await settleCoastContestDuel(session).catch(error => console.error('[pvp/terminal] coast contest duel failed', error));
    mark('coast-contest');

    // A duel fought beside the walking merchant, between a player of the
    // guarding village and one of the raiding village, counts toward his run
    // (api/world/_merchant-run.ts). Counted once per battle id; never blocks.
    await settleMerchantDuel(session).catch(error => console.error('[pvp/terminal] merchant run duel failed', error));
    mark('merchant-run');
    // The same for a duel beside a courier of the sealed messenger, between a raider and its escort.
    await settleMessengerDuel(session).catch(error => console.error('[pvp/terminal] sealed messenger duel failed', error));
    mark('sealed-messenger');

    if (isPlayerRankedV2Session(session)) {
        const playerRankedJournal = await confirmPlayerRankedTerminalEffects(kv, session, {
            eligible: async (a, b) => !(await hasRecentIpOrFpOverlapStrict(a, b, kv)),
            lock: (saveKey, action) => withKvLock(saveKey, action, { failClosed: true }),
        });
        mark('ranked');
        return { playerRankedJournal, clanWarSettlement, sectorWarSettlement, worldSettlement };
    }

    // The receipt inside the Vanguard settlement is the authority; the old
    // session flag was only a fast path. Do not rewrite the terminal projection
    // after CAS merely to add a display log/flag.
    if (session.winner && session.winner !== 'draw' && pvpSessionMayGrantProgress(session)) {
        // This durable settlement is part of the terminal credit barrier. A
        // transient saga/storage failure must keep claim completion and the
        // player recovery pointer pending so the exact session can help it
        // forward; normal ineligible `{ granted:false }` results remain success.
        await grantVanguardRewardsForSession(session);
    }
    mark('vanguard');

    return { clanWarSettlement, sectorWarSettlement, worldSettlement };
}
