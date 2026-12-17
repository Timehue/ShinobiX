import { randomInt } from 'node:crypto';
import type { LockOptions } from '../_lock.js';
import { withKvLock } from '../_lock.js';
import { applySoloPveAction, type SoloPveEngineOptions } from './_engine.js';
import {
    SOLO_PVE_MOVE_TOKEN_HISTORY,
    SOLO_PVE_SESSION_TTL_SECONDS,
    SOLO_PVE_TERMINAL_TTL_SECONDS,
    soloPveActiveTtlSeconds,
    soloPveSessionForResponse,
    type SoloPveAction,
    type SoloPveCombatEvent,
    type SoloPveRejectionEvent,
    type SoloPveSession,
} from './_session.js';
import {
    readSoloPveSession,
    soloPveSessionKey,
    writeSoloPveSession,
} from './_store.js';
import { recordSoloPveLifecycle, type SoloPveTelemetryDeps } from './_telemetry.js';
import { recordBetaFunnelStep } from '../_beta-funnel.js';
import { recordSoloPveCombatUsage } from '../_combat-usage.js';
import { reconcileLapsedBattle } from '../_battle-lapse.js';
import { readBossHoldProofs, settleRaisedBossHolds, type BossHoldProofReader } from './_boss-hold-proof.js';
import { receivePartyDamage, recordPartyDamage } from '../dungeon/_expedition-combat.js';
import { commitPartyMove } from './_party-victory.js';
import { extendAiFightAuthority } from '../missions/_ai-fight-extend.js';

export type SoloPveLock = <T>(
    target: string,
    fn: () => Promise<T>,
    options?: LockOptions,
) => Promise<T>;

export type SoloPveActionCommand = {
    sessionId: string;
    ownerSlug: string;
    expectedVersion: number;
    moveToken: string;
    action: SoloPveAction;
};

export type SoloPveActionServiceResult = {
    status: number;
    body: {
        applied?: boolean;
        duplicate?: boolean;
        reason?: string;
        error?: string;
        event?: SoloPveCombatEvent | SoloPveRejectionEvent;
        session?: SoloPveSession;
        /** F08: the session lapsed and was terminalized before this answer. */
        lapsed?: boolean;
    };
};

export type SoloPveActionServiceDeps = {
    read?: (sessionId: string) => Promise<SoloPveSession | null>;
    write?: (session: SoloPveSession) => Promise<void>;
    lock?: SoloPveLock;
    now?: () => number;
    engineOptions?: SoloPveEngineOptions;
    telemetry?: SoloPveTelemetryDeps;
    /** F08: terminalize a lapsed session (defaults to the real reconciler). */
    reconcileLapsed?: (sessionId: string, ownerSlug: string) => Promise<unknown>;
    /** Which hold duels a Dungeon run has won (defaults to the player's save). */
    holdProofs?: BossHoldProofReader;
    /** Keep an AI fight's reward authority alive while it is played (defaults
     *  to the real store unless `write` is stubbed). */
    extendAuthority?: (session: { sessionId: string; ownerSlug: string; expiresAt: number }, now: number) => Promise<void>;
};

const activeTtlSeconds = soloPveActiveTtlSeconds;

export function isValidSoloPveMoveToken(value: string): boolean {
    return /^[A-Za-z0-9_-]{8,96}$/.test(value);
}
export async function executeSoloPveAction(
    command: SoloPveActionCommand,
    deps: SoloPveActionServiceDeps = {},
): Promise<SoloPveActionServiceResult> {
    if (!command.sessionId || !command.ownerSlug) {
        return { status: 400, body: { error: 'Missing solo-PvE session identity.' } };
    }
    if (!Number.isInteger(command.expectedVersion) || command.expectedVersion < 1) {
        return { status: 400, body: { error: 'A positive expectedVersion is required.' } };
    }
    if (!isValidSoloPveMoveToken(command.moveToken)) {
        return { status: 400, body: { error: 'A valid moveToken is required.' } };
    }

    const read = deps.read ?? readSoloPveSession;
    const write = deps.write ?? writeSoloPveSession;
    const lock = deps.lock ?? withKvLock;
    const now = deps.now ?? Date.now;
    const holdProofs = deps.holdProofs ?? readBossHoldProofs;
    const engineOptions: SoloPveEngineOptions = deps.engineOptions ?? {
        escapeSucceeds: () => randomInt(2) === 0,
    };

    const result: SoloPveActionServiceResult = await lock(soloPveSessionKey(command.sessionId), async () => {
        const session = await read(command.sessionId);
        if (!session) return { status: 404, body: { error: 'Solo-PvE session not found.' } };
        if (session.ownerSlug.toLowerCase() !== command.ownerSlug.toLowerCase()) {
            return { status: 403, body: { error: 'This solo-PvE session belongs to another player.' } };
        }
        if (session.expiresAt <= now()) {
            return { status: 410, body: { error: 'Solo-PvE session expired.', lapsed: true, session } };
        }
        if (session.recentMoveTokens.includes(command.moveToken)) {
            return { status: 200, body: { applied: false, duplicate: true, reason: 'duplicate-move-token', session } };
        }
        if (session.status === 'done' && session.expedition?.victory) {
            return { status: 200, body: { applied: false, reason: 'party-victory', session } };
        }
        if (session.version !== command.expectedVersion) {
            return { status: 409, body: { error: 'Solo-PvE session version is stale.', reason: 'stale-version', session } };
        }

        // A raised proof Hold (an Elemental Relic Dungeon boss waiting on its
        // Card or beast duel) breaks here once the run holds that duel's win,
        // so the action that follows the duel resumes the fight.
        const predecessor = session.expedition?.sharedBoss && !deps.write ? structuredClone(session) : null;
        const holdBroke = await settleRaisedBossHolds(session, holdProofs);
        const fighting = session.expedition && command.action.type !== 'abandon' && command.action.type !== 'flee'
            ? await receivePartyDamage(session, now()) : session;
        const resolved = applySoloPveAction(fighting, command.action, engineOptions);
        if (!resolved.applied) {
            if (holdBroke) {
                // The break itself is state: keep it even when the action is refused.
                const keptAt = now();
                const kept: SoloPveSession = {
                    ...session,
                    version: session.version + 1,
                    lastActionAt: keptAt,
                    expiresAt: keptAt + activeTtlSeconds(session) * 1000,
                };
                await write(kept);
                return { status: 200, body: { applied: false, reason: resolved.reason, event: resolved.event, session: kept } };
            }
            return { status: 200, body: { applied: false, reason: resolved.reason, event: resolved.event, session } };
        }
        // An action that raises a Hold the run has already won (a boss fight
        // retried on the same run) breaks it in the same step.
        if (fighting.expedition) recordPartyDamage(fighting, resolved.session);
        await settleRaisedBossHolds(resolved.session, holdProofs);

        const actionAt = now();
        const nextVersion = session.version + 1;
        const terminalEvidence = resolved.session.status === 'done' && resolved.session.winner && resolved.session.outcome
            ? {
                finishedAt: actionAt,
                finalMoveToken: command.moveToken,
                finalVersion: nextVersion,
                finalEventSeq: resolved.session.eventSeq,
                winner: resolved.session.winner,
                outcome: resolved.session.outcome,
                ...(resolved.session.terminalReason ? { reason: resolved.session.terminalReason } : {}),
                itemsUsed: { ...resolved.session.itemsUsed },
                ...(resolved.session.companionUsage ? { companionUsage: { ...resolved.session.companionUsage } } : {}),
                settlementState: resolved.session.settlementState,
            }
            : resolved.session.terminalEvidence;
        const next: SoloPveSession = {
            ...resolved.session,
            version: nextVersion,
            recentMoveTokens: [...session.recentMoveTokens, command.moveToken].slice(-SOLO_PVE_MOVE_TOKEN_HISTORY),
            lastActionAt: actionAt,
            expiresAt: actionAt + (resolved.session.status === 'done'
                ? SOLO_PVE_TERMINAL_TTL_SECONDS
                : activeTtlSeconds(resolved.session)) * 1000,
            ...(terminalEvidence ? { terminalEvidence } : {}),
        };
        let published: SoloPveSession[] | null;
        if (predecessor) published = await commitPartyMove(predecessor, next);
        else {
            await write(next);
            published = [next];
        }
        if (!published) {
            const fresh = await read(command.sessionId);
            if (fresh?.status === 'done' && fresh.expedition?.victory) {
                return { status: 200, body: { applied: false, reason: 'party-victory', session: fresh } };
            }
            return { status: 409, body: { error: 'The fight changed. Try again.', reason: 'stale-version', session: fresh ?? session } };
        }
        // The active -> done edge, recorded once per session. Emitted AFTER the
        // write so a failed persist cannot report a completion that no longer
        // exists, and fire-and-forget so telemetry never delays the response.
        if (session.status === 'active' && next.status === 'done') {
            for (const completed of published) {
                void recordSoloPveLifecycle('combat.session_completed', completed, deps.telemetry);
                // Balance telemetry (api/_combat-usage.ts): NX-gated per session.
                recordSoloPveCombatUsage(completed);
                // The same edge is also this player's FIRST completed combat, once
                // ever. Gated per player rather than per session, so it survives the
                // session TTL that the lifecycle gate above is scoped to.
                void recordBetaFunnelStep('combat.first_completed', completed.ownerSlug, {
                    level: Number(completed.encounter?.level),
                    source: String(completed.encounter?.kind ?? ''),
                });
            }
        }
        return { status: 200, body: { applied: true, event: resolved.event, session: published[0]! } };
    }, { failClosed: true, ttlSec: 10 });
    // F08: a lapsed session is a terminal event with the engine's own abandon
    // cost, recorded from the row's evidence and settled before the client is
    // told the fight is over. The reconciler takes the session lock itself,
    // so it runs once ours above has been released.
    if (result.status === 410 && result.body.lapsed && result.body.session) {
        const lapsedSession = result.body.session;
        const reconcile = deps.reconcileLapsed
            ?? ((sessionId: string, ownerSlug: string) => reconcileLapsedBattle({ kind: 'solo-pve', sessionId }, ownerSlug));
        await reconcile(lapsedSession.sessionId, lapsedSession.ownerSlug);
        const terminal = await read(lapsedSession.sessionId);
        if (terminal) result.body.session = terminal;
    }
    // A fight that is still being played keeps its AI-fight reward token, its
    // active pointer and any raid reservation alive past their mint life, so
    // a long fight is never won after its settlement authority lapsed. Run
    // outside the session lock; best-effort (missions/_ai-fight-extend.ts).
    const extend = deps.extendAuthority ?? (deps.write ? null : extendAiFightAuthority);
    if (extend && result.status === 200 && result.body.applied && result.body.session) {
        const acted = result.body.session;
        await extend({ sessionId: acted.sessionId, ownerSlug: acted.ownerSlug, expiresAt: acted.expiresAt }, now())
            .catch((error: unknown) => console.warn('[solo-pve] AI-fight authority extension deferred', acted.sessionId, (error as Error)?.message ?? error));
    }
    if (result.body.session) result.body.session = soloPveSessionForResponse(result.body.session);
    return result;
}
