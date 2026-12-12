import { createHash } from 'node:crypto';
import { recordSoloPveLifecycle } from '../solo-pve/_telemetry.js';
import { kv } from '../_storage.js';
import {
    appendSettlementReceipt,
    inspectSettlementReceipt,
} from '../_settlement-receipts.js';
import {
    mutatePlayerSave,
    type PlayerSaveMutationResult,
} from '../save/_mutate-player-save.js';
import {
    aiFightParticipantActor,
    applyAiFightOutcomeToCharacter,
    isPveFightMember,
    resolveAiFightOutcome,
    sessionHpIsDecreaseOnly,
    sessionIsSpar,
    sessionSeededVitals,
    sessionUsesContinuousVitals,
    settlementOwnsHpOnWin,
    vitalLostSinceSeal,
    type AiFightOutcome,
    type AiFightSession,
} from '../missions/_ai-fight-outcome.js';
import { isSoloPveSession, type SoloPveSession } from '../solo-pve/_session.js';
import { isHollowGateFightSession } from '../solo-pve/_abandon.js';
import { applySoloPveUsageCosts } from '../solo-pve/_settlement.js';
import { settleSoloPveTerminalUsage } from '../solo-pve/_usage-authority.js';

const OUTCOME_RECEIPT_TTL_SECONDS = 7 * 24 * 60 * 60;

type OutcomeMutationValue = {
    outcome: AiFightOutcome;
    applied: boolean;
    replayed: boolean;
    migratedLegacyReceipt?: boolean;
};

export type PveFightOutcomeSettlement = OutcomeMutationValue & {
    ok: true;
    character?: Record<string, unknown>;
    _saveVersion?: number;
    deferredToSettlement?: boolean;
};

export type PveFightOutcomeSettlementFailure = {
    ok: false;
    status: number;
    error: string;
};

export type PveFightOutcomeSettlementResult = PveFightOutcomeSettlement | PveFightOutcomeSettlementFailure;

type MutateSave = typeof mutatePlayerSave;

export type PveFightOutcomeSettlementDeps = {
    now?: () => number;
    readLegacyReceipt?: (key: string) => Promise<unknown>;
    writeLegacyReceipt?: (key: string, value: Record<string, unknown>, ttlSeconds: number) => Promise<void>;
    mutateSave?: MutateSave;
};

function sessionId(session: AiFightSession): string {
    return isSoloPveSession(session) ? session.sessionId : session.runId;
}

function sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
}

export function pveOutcomeReceiptKey(runId: string): string {
    return `pve-outcome:${runId}`;
}

/**
 * Whether the legacy `pve-outcome:<runId>` marker proves THIS player was
 * settled. The marker is one key per run, shared by every participant, and it
 * used to be read as a boolean — so the first teammate to settle a shared Tower
 * run wrote a marker that made every other teammate's settlement "replay"
 * without ever applying their consequence. Only a marker naming this player
 * counts; anything else is treated as evidence about someone else.
 */
export function legacyReceiptSettledPlayer(raw: unknown, playerName: string): boolean {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const name = (raw as { playerName?: unknown }).playerName;
    return typeof name === 'string' && name.toLowerCase() === playerName.toLowerCase();
}

export function pveOutcomeReceiptIdentity(
    session: AiFightSession,
    playerName: string,
    outcome = resolveAiFightOutcome(session),
): { requestId: string; fingerprint: string } {
    const runId = sessionId(session);
    const actor = aiFightParticipantActor(session, playerName);
    const encounter = isSoloPveSession(session)
        ? { kind: session.encounter.kind, id: session.encounter.id, bindingId: session.encounter.bindingId ?? '' }
        : { kind: 'tower', id: session.towerId, bindingId: session.runId };
    return {
        requestId: `pveoutcome_${sha256(runId).slice(0, 32)}`,
        fingerprint: sha256(JSON.stringify({
            runId,
            playerName: playerName.toLowerCase(),
            outcome,
            encounter,
            winner: session.winner,
            playerHp: Number(actor?.hp ?? -1),
            playerMaxHp: Number(actor?.maxHp ?? -1),
        })),
    };
}

/**
 * Apply the physical consequence and its idempotency receipt in one save write.
 * The legacy KV marker is treated as an already-applied result and migrated into
 * the save receipt so a retry stays safe after the old marker expires.
 */
export function applyPveOutcomeWithReceipt(params: {
    character: Record<string, unknown>;
    session: AiFightSession;
    playerName: string;
    outcome: AiFightOutcome;
    now: number;
    legacyReceiptExists?: boolean;
}): { ok: true; character: Record<string, unknown>; value: OutcomeMutationValue } | PveFightOutcomeSettlementFailure {
    const identity = pveOutcomeReceiptIdentity(params.session, params.playerName, params.outcome);
    const inspected = inspectSettlementReceipt(params.character, identity.requestId, identity.fingerprint);
    if (inspected.status === 'conflict' || inspected.status === 'invalid') {
        return { ok: false, status: 409, error: 'The fight outcome receipt is invalid or conflicts with this run.' };
    }
    if (inspected.status === 'replay') {
        return {
            ok: true,
            character: params.character,
            value: { outcome: params.outcome, applied: false, replayed: true },
        };
    }

    const legacyReplay = params.legacyReceiptExists === true;
    const participant = aiFightParticipantActor(params.session, params.playerName);
    // A member with no body of their own in this run (a companion-only or
    // malformed roster) has nothing a physical outcome could be written to.
    // Refuse WITHOUT a receipt: stamping "done" over an unapplied consequence is
    // the exact failure this module exists to prevent.
    if (!legacyReplay && !participant && params.outcome !== 'unknown') {
        return { ok: false, status: 409, error: 'No fighter of yours was found in that run.' };
    }
    const usageSettledCharacter = !legacyReplay
        && isSoloPveSession(params.session)
        && ['mission', 'caravan', 'stronghold-patrol','first-pact-drill'].includes(params.session.encounter.kind)
        ? applySoloPveUsageCosts(params.character, params.session)
        : params.character;
    const settledCharacter = legacyReplay
        ? params.character
        : applyAiFightOutcomeToCharacter(
            usageSettledCharacter,
            params.outcome,
            participant,
            params.now,
            // Read off the SEALED session, never a battle kind or anything the
            // caller says. This is the settlement boundary for three paths that
            // all seed from the player's real vitals when the encounter is
            // continuous: the field-mission claim (queue-combat-claim.ts), the
            // client-callable /api/pve/fight-outcome, and the automatic lapse
            // reconciler (_battle-lapse.ts).
            //
            // Omitting it defaulted to `false`, so an open-world fight charged
            // the player HP but silently REFUNDED the chakra and stamina it
            // cost — half the owner's 2026-09-08 ruling. Missions got strictly
            // harder (you enter on the bar you actually have) at no resource
            // price, and abandoning a losing open-world fight was cheaper in
            // the scarce resource than finishing it.
            sessionUsesContinuousVitals(params.session),
            // Likewise sealed: a spar (the Academy spar, a practice bout) writes
            // no physical consequence on any path, including the lapse
            // reconciler's abandon of one the player walked away from.
            sessionIsSpar(params.session),
            // A Tower run seats its squad at full HP, and an Anbu Vault raid or a
            // garrison assault settles against a save that kept changing with no
            // seed to charge: their remainder may only lower the save's HP. The
            // Tower lapse settles every member here, and the vault and garrison
            // settlements apply the same rule, so it does not matter which path
            // writes their body first.
            sessionHpIsDecreaseOnly(params.session),
            // A fight seeded from the save charges what the save has lost since,
            // so this write cannot undo damage taken while it was outstanding:
            // the lapse reconciler and a client report can both land late.
            sessionSeededVitals(params.session, params.playerName),
        );
    if(!legacyReplay && isSoloPveSession(params.session) && params.session.encounter.kind==='first-pact-drill'
        && settledCharacter.hospitalized && settledCharacter.hospitalizedAt===params.now){
        settledCharacter.firstPactHospitalReturn={sessionId:params.session.sessionId,admittedAt:params.now};
    }
    // Caravan sessions are created only from the real current pools and held
    // behind the normal battle lock. Their terminal record includes legitimate
    // potion/skill recovery, which must survive the trip back to the wagons.
    // Keep the generic fresh-start/decrease-only guard unchanged for other modes.
    // Like HP, the absolute value is less whatever the bar lost since the fight
    // was sealed, or a late write would hand that back.
    if (!legacyReplay && isSoloPveSession(params.session)
        && params.session.encounter.kind === 'caravan'
        && sessionUsesContinuousVitals(params.session) && participant) {
        const seeded = sessionSeededVitals(params.session);
        for (const field of ['chakra', 'stamina'] as const) {
            const value = participant[field];
            const maximum = Number(params.character[field === 'chakra' ? 'maxChakra' : 'maxStamina']);
            if (typeof value === 'number' && Number.isFinite(value) && Number.isFinite(maximum)) {
                const lost = vitalLostSinceSeal(params.character, field, seeded);
                settledCharacter[field] = Math.max(0, Math.min(maximum, Math.floor(value) - lost));
            }
        }
    }
    const value: OutcomeMutationValue = {
        outcome: params.outcome,
        applied: !legacyReplay,
        replayed: legacyReplay,
        ...(legacyReplay ? { migratedLegacyReceipt: true } : {}),
    };
    return {
        ok: true,
        character: appendSettlementReceipt(settledCharacter, inspected.receipts, {
            requestId: identity.requestId,
            fingerprint: identity.fingerprint,
            value: { kind: 'pve-outcome', runId: sessionId(params.session), ...value },
            settledAt: params.now,
        }),
        value,
    };
}

/*
 * A mode that settles a fight's physical consequence under its OWN receipt (an
 * Endless wave, the Weekly Boss, a sealed AI fight, the Sunscar caravan ambush)
 * writes it through the helpers below, so the body lands AT MOST ONCE across
 * that settlement and the generic pve-outcome path: /api/pve/fight-outcome and
 * the lapse reconciler (api/_battle-lapse.ts), which write it from the SAME
 * sealed session. Each path used to write it under its own receipt, so the
 * second write landed later, on a save that had moved on: HP went back UP to
 * the fight's end value after the player had lost HP since, and a knockout
 * re-ran its hospital stay. Whichever path writes first wins; the other leaves
 * HP and the hospital alone.
 *
 * The generic path's evidence is its in-save receipt and its run marker
 * (`pve-outcome:<runId>` naming the player). The save keeps only its latest
 * SERVER_SETTLEMENT_RECEIPT_LIMIT receipts while the marker lasts as long as
 * a finished session can still be read, so a mode reads the marker before
 * its save write (readPveOutcomeMarker) and sets it after one that wrote the
 * body (markPveOutcomeSettled), as the generic path does.
 */

/** Whether the generic path has already written this fight's body for this player. Pure. */
export function pveOutcomeBodyWritten(
    character: Record<string, unknown>,
    session: AiFightSession,
    playerName: string,
): boolean {
    const identity = pveOutcomeReceiptIdentity(session, playerName);
    // A conflicting or unreadable receipt is no proof the body is unwritten,
    // and a body written twice is the failure this guards against.
    return inspectSettlementReceipt(character, identity.requestId, identity.fingerprint).status !== 'fresh';
}

/** Stamp the generic receipt for a body the mode has just written, so a later
 *  generic call replays instead of writing it again. Pure. */
export function stampPveOutcomeBody(
    character: Record<string, unknown>,
    session: AiFightSession,
    playerName: string,
    now: number,
): Record<string, unknown> {
    const outcome = resolveAiFightOutcome(session);
    const identity = pveOutcomeReceiptIdentity(session, playerName, outcome);
    const inspected = inspectSettlementReceipt(character, identity.requestId, identity.fingerprint);
    if (inspected.status !== 'fresh') return character;
    return appendSettlementReceipt(character, inspected.receipts, {
        requestId: identity.requestId,
        fingerprint: identity.fingerprint,
        value: { kind: 'pve-outcome', runId: sessionId(session), outcome, applied: true, replayed: false },
        settledAt: now,
    });
}

/**
 * The common case: write the body with applyAiFightOutcomeToCharacter unless the
 * generic path already has, and stamp its receipt in the same character. When it
 * already has, HP and the hospital stay as they are. So do chakra and stamina,
 * unless the generic path did not charge them: it charges them only for a
 * session it sees as continuous, and the caravan ambush is a Tower run whose
 * mode settles them as continuous. They cannot simply settle again: a fight
 * seeded from the save charges what the bar lost since it was sealed, and the
 * generic path's own charge would count as that loss a second time. Pure.
 */
export function applyPveOutcomeBodyOnce(params: {
    character: Record<string, unknown>;
    session: AiFightSession;
    playerName: string;
    now: number;
    /** The mode's own reading of the result (a flee settles as 'forfeit').
     *  Defaults to the session's; the receipt is always keyed on the session's. */
    outcome?: AiFightOutcome;
    continuousVitals?: boolean;
    spar?: boolean;
    /** readPveOutcomeMarker's answer for this run and player. */
    markedSettled?: boolean;
}): { character: Record<string, unknown>; bodyWritten: boolean } {
    const settled = applyAiFightOutcomeToCharacter(
        params.character,
        params.outcome ?? resolveAiFightOutcome(params.session),
        aiFightParticipantActor(params.session, params.playerName),
        params.now,
        params.continuousVitals === true,
        params.spar === true,
        sessionHpIsDecreaseOnly(params.session),
        sessionSeededVitals(params.session, params.playerName),
    );
    if (params.markedSettled === true || pveOutcomeBodyWritten(params.character, params.session, params.playerName)) {
        const kept = { ...params.character };
        if (params.continuousVitals === true && !sessionUsesContinuousVitals(params.session)) {
            for (const field of ['chakra', 'stamina'] as const) {
                if (settled[field] !== params.character[field]) kept[field] = settled[field];
            }
        }
        return { character: kept, bodyWritten: false };
    }
    return { character: stampPveOutcomeBody(settled, params.session, params.playerName, params.now), bodyWritten: true };
}

/** Whether the generic path's run marker already names this player. */
export async function readPveOutcomeMarker(
    session: AiFightSession,
    playerName: string,
    read: (key: string) => Promise<unknown> = (key) => kv.get(key),
): Promise<boolean> {
    return legacyReceiptSettledPlayer(await read(pveOutcomeReceiptKey(sessionId(session))), playerName);
}

/** Set the run marker once a mode's save write that wrote the body has
 *  committed. Best-effort: the in-save receipt already guards the next write. */
export async function markPveOutcomeSettled(
    session: AiFightSession,
    playerName: string,
    now: number,
    write: (key: string, value: Record<string, unknown>, ttlSeconds: number) => Promise<unknown>
        = (key, value, ttlSeconds) => kv.set(key, value, { ex: ttlSeconds, nx: true }),
): Promise<void> {
    const runId = sessionId(session);
    try {
        await write(pveOutcomeReceiptKey(runId), { runId, playerName, outcome: resolveAiFightOutcome(session), at: now }, OUTCOME_RECEIPT_TTL_SECONDS);
    } catch (err) {
        console.warn('[pve/fight-outcome] run marker deferred', runId, (err as Error)?.message ?? err);
    }
}

/** Settle one server-owned fight outcome with atomic in-save replay evidence. */
export async function settlePveFightOutcome(
    session: AiFightSession,
    playerName: string,
    deps: PveFightOutcomeSettlementDeps = {},
): Promise<PveFightOutcomeSettlementResult> {
    if (!isPveFightMember(session, playerName)) {
        return { ok: false, status: 403, error: 'That fight belongs to another player.' };
    }
    // A fight inside a Hollow Gate dive is the DIVE's to settle
    // (api/hollow-gate/combat-settle.ts): its post-win HP, a second wind, and a
    // death with its clawbacks and hospital stay. The lapse reconciler already
    // voids a lapsed one rather than settling it here (api/solo-pve/_abandon.ts),
    // and no client reports one here. A request that did used to write the
    // fight's HP a second time, after the dive had moved on: a free heal.
    if (isSoloPveSession(session) && isHollowGateFightSession(session)) {
        return { ok: false, status: 409, error: 'That fight belongs to a Hollow Gate dive, which settles it.' };
    }
    // Only an IMMUTABLE terminal result may write the body. An active session
    // used to resolve here as a "forfeit" taken from its live HP, which stamped
    // a physical receipt while the owning store still held a playable fight —
    // the fight could go on, and its real terminal result then conflicted with
    // the receipt. An intentional abandon is a terminal transition in the owning
    // store (api/solo-pve/_abandon.ts) that the caller performs FIRST; this
    // settlement only ever reads what that store has already sealed.
    if (session.status !== 'done') {
        return { ok: false, status: 409, error: 'That fight has not reached a terminal result yet.' };
    }
    const outcome = resolveAiFightOutcome(session);
    // Practice has no physical consequences, including when a room lapses.
    if (!isSoloPveSession(session) && session.towerId === 'weekly-practice') {
        return { ok: true, outcome, applied: false, replayed: false };
    }
    // A Catacombs boss fight is the RUN's to settle (api/catacombs/_boss-fight.ts).
    // Its fighters carry their HP inside the run and a loss is a knockout there
    // (owner ruling C7: no hospital), so neither a client report nor the Tower
    // lapse reconciler writes this fight's HP or an admission to the save.
    if (!isSoloPveSession(session) && session.catacombs) {
        return { ok: true, outcome, applied: false, replayed: false, deferredToSettlement: true };
    }
    if (outcome === 'unknown') {
        // A finished fight whose winner cannot be derived is precisely the
        // "unresolved combat session" the daily report alerts on. That counter
        // had no emitter, so the alert could never fire.
        if (isSoloPveSession(session)) void recordSoloPveLifecycle('combat.session_unresolved', session);
        return { ok: true, outcome, applied: false, replayed: false };
    }
    if (outcome === 'win' && settlementOwnsHpOnWin(session)) {
        return { ok: true, outcome, applied: false, replayed: false, deferredToSettlement: true };
    }

    if (isSoloPveSession(session) && ['mission', 'caravan', 'stronghold-patrol','first-pact-drill'].includes(session.encounter.kind)) {
        const usage = await settleSoloPveTerminalUsage(session, playerName);
        if (!usage.ok) return usage;
        session = usage.session;
    }

    const runId = sessionId(session);
    const readLegacyReceipt = deps.readLegacyReceipt ?? ((key) => kv.get(key));
    const writeLegacyReceipt = deps.writeLegacyReceipt ?? (async (key, value, ttlSeconds) => {
        // NX: the marker is one key per run. Overwriting it with a later
        // participant's name would strip the legacy-replay protection of the
        // player it originally named (a save settled before in-save receipts
        // existed has nothing else to prove it). The first writer keeps it;
        // every current-generation settle is proven by its in-save receipt.
        await kv.set(key, value, { ex: ttlSeconds, nx: true });
    });
    const mutateSave = deps.mutateSave ?? mutatePlayerSave;
    const now = deps.now?.() ?? Date.now();
    // Inspect the legacy marker's CONTENTS: it is one key per run, so a marker
    // written for a teammate proves nothing about this player.
    const legacyReceiptExists = legacyReceiptSettledPlayer(await readLegacyReceipt(pveOutcomeReceiptKey(runId)), playerName);

    const mutation: PlayerSaveMutationResult<OutcomeMutationValue> = await mutateSave(playerName, ({ character }) => {
        const applied = applyPveOutcomeWithReceipt({
            character,
            session,
            playerName,
            outcome,
            now,
            legacyReceiptExists,
        });
        if (!applied.ok) return applied;
        return {
            ok: true as const,
            character: applied.character,
            value: applied.value,
            // A normal replay is already durable in this exact save. Legacy
            // replay migration still writes the new in-save receipt once.
            write: !(applied.value.replayed && !applied.value.migratedLegacyReceipt),
        };
    });
    if (!mutation.ok) return mutation;

    // Compatibility marker: old deployments read this key. The in-save receipt
    // above is already durable, so a failure here is safe to retry and cannot
    // apply HP/hospitalization twice.
    await writeLegacyReceipt(pveOutcomeReceiptKey(runId), {
        runId,
        playerName,
        outcome,
        at: now,
    }, OUTCOME_RECEIPT_TTL_SECONDS);
    // Settled once, on the first application only. A replay is durable in the
    // save already and must not add a second count; the recorder's nx gate is a
    // second line of defence rather than the only one.
    if (isSoloPveSession(session) && mutation.value.applied && !mutation.value.replayed) {
        void recordSoloPveLifecycle('combat.session_settled', session);
    }
    return {
        ok: true,
        ...mutation.value,
        character: mutation.character,
        _saveVersion: mutation._saveVersion,
    };
}

/**
 * Mission fights have no other HP writer. Story/Academy wins are already folded
 * into their reward settlement, while their losses still need reconciliation.
 */
export function soloPveNeedsAutomaticOutcome(session: SoloPveSession): boolean {
    if (session.status !== 'done') return false;
    if (['mission', 'caravan', 'stronghold-patrol'].includes(session.encounter.kind)) return true;
    if (session.encounter.kind !== 'story-boss' && session.encounter.kind !== 'academy-spar') return false;
    return resolveAiFightOutcome(session) !== 'win';
}

export async function reconcileTerminalSoloPveOutcome(
    session: SoloPveSession,
    playerName: string,
    deps: PveFightOutcomeSettlementDeps = {},
): Promise<PveFightOutcomeSettlementResult | null> {
    return soloPveNeedsAutomaticOutcome(session)
        ? settlePveFightOutcome(session, playerName, deps)
        : null;
}
