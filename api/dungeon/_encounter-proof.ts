import { createHash } from 'node:crypto';
import { dungeonWardenWasDefeated } from './_ai-fight.js';
import { safeName } from '../_utils.js';
import {
    DUNGEON_CARD_AUTHORITY_VERSION,
    DUNGEON_PET_AUTHORITY_VERSION,
    DUNGEON_PROOF_SLOTS,
    cleanPetIds,
    cleanProofId,
    dungeonCardHoldAttempt,
    dungeonPetHoldLosses,
    dungeonCardWasWon,
    dungeonGuardiansBeaten,
    dungeonPetSessionField,
    dungeonPetWasWon,
    dungeonRunFightsGuardiansFirst,
    isDungeonProofSlot,
    proofFields,
    type DungeonProofSlot,
} from './_proof-state.js';

export {
    DUNGEON_CARD_AUTHORITY_VERSION,
    DUNGEON_PET_AUTHORITY_VERSION,
    DUNGEON_PROOF_SLOTS,
    dungeonCardWasWon,
    dungeonPetSessionField,
    dungeonPetWasWon,
    isDungeonProofSlot,
};
export type { DungeonProofSlot };

export type DungeonCardOutcome = 'player' | 'opponent' | 'draw';
export type DungeonPetOutcome = 'win' | 'loss' | 'draw';

/**
 * Each Elemental Relic Dungeon run holds two proofs of each kind
 * (docs/elemental-relic-dungeons-plan.md): the **guardian** duel in its own
 * room, and the **hold** duel the boss fight pauses into. The guardian slot
 * keeps the match id and the `card*` / `pet*` run fields every run has always
 * used. The hold slot has its own match id and `cardHold*` / `petHold*`
 * fields, and opens only once both guardians are beaten: the boss fight pauses
 * into it (The Hold, `api/solo-pve/_boss-hold.ts`). The predicates live in the
 * leaf module `_proof-state.ts` so the boss start authority can read them too.
 *
 * An elemental run is fought card guardian, beast guardian, boss. A run with
 * no element keeps the old order (Warden, card, beast).
 */

/** Why a slot's Card duel may not start yet, or null when it may. */
function cardSlotBlocked(activeRun: Record<string, unknown>, slot: DungeonProofSlot): string | null {
    if (slot === 'hold') {
        return dungeonGuardiansBeaten(activeRun)
            ? null : 'Both Dungeon guardians must be beaten before the Card hold.';
    }
    if (dungeonRunFightsGuardiansFirst(activeRun)) return null;
    return dungeonWardenWasDefeated(activeRun) ? null : 'The authoritative Dungeon Warden win is required before the Card seal.';
}

/** Why a slot's Pet battle may not start yet, or null when it may. */
function petSlotBlocked(activeRun: Record<string, unknown>, slot: DungeonProofSlot): string | null {
    if (slot === 'hold') {
        if (!dungeonGuardiansBeaten(activeRun)) return 'Both Dungeon guardians must be beaten before the beast hold.';
        return dungeonCardWasWon(activeRun, 'hold') ? null : 'The Card hold must be broken before the beast hold.';
    }
    if (!dungeonRunFightsGuardiansFirst(activeRun) && !dungeonWardenWasDefeated(activeRun)) {
        return 'The authoritative Dungeon Warden win is required before the Pet seal.';
    }
    return dungeonCardWasWon(activeRun) ? null : 'The authoritative Dungeon Card win is required before the Pet seal.';
}

type DungeonRunAuthority = {
    dungeonRunToken: string;
    activeRun: Record<string, unknown>;
};

type ApplyTerminalResult =
    | { ok: true; alreadyApplied: boolean; character: Record<string, unknown> }
    | { ok: false; error: string };

const RUN_TOKEN_RE = /^[A-Za-z0-9_-]{8,80}$/;

function cleanRunToken(value: unknown): string {
    const token = typeof value === 'string' ? value.trim().slice(0, 80) : '';
    return RUN_TOKEN_RE.test(token) ? token : '';
}

function cleanPlayerName(value: unknown): string {
    return safeName(typeof value === 'string' ? value : '');
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
    return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** Resolve one exact, still-active Dungeon run. An abandoned, redeemed, or
 * replaced run never inherits encounter evidence from an earlier token. */
export function resolveExactDungeonRun(
    character: Record<string, unknown>,
    dungeonRunTokenRaw: unknown,
): DungeonRunAuthority {
    const dungeonRunToken = cleanRunToken(dungeonRunTokenRaw);
    const activeRun = character.activeDungeonRun
        && typeof character.activeDungeonRun === 'object'
        && !Array.isArray(character.activeDungeonRun)
        ? character.activeDungeonRun as Record<string, unknown>
        : null;
    if (!dungeonRunToken || !activeRun || activeRun.token !== dungeonRunToken) {
        throw new Error('The encounter proof no longer matches the active Dungeon run.');
    }
    return { dungeonRunToken, activeRun };
}

/** One run has one deterministic Chronicle session identity per slot. This
 * prevents a client from substituting an unrelated external-stakes win at a
 * Card seal, or the guardian win for the hold. The guardian id is the one every
 * run has always had. */
export function dungeonCardMatchId(playerNameRaw: unknown, dungeonRunTokenRaw: unknown, slot: DungeonProofSlot = 'guardian', attempt = 0): string {
    const playerName = cleanPlayerName(playerNameRaw);
    const dungeonRunToken = cleanRunToken(dungeonRunTokenRaw);
    if (!playerName || !dungeonRunToken) throw new Error('A player and valid Dungeon run token are required.');
    if (!isDungeonProofSlot(slot)) throw new Error('The Dungeon Card slot is invalid.');
    // Each Card hold attempt is its own match; attempt 0 keeps the first id.
    const suffix = slot === 'hold' ? `:hold${attempt > 0 ? `:${Math.floor(attempt)}` : ''}` : '';
    return createHash('sha256')
        .update(`shinobix:dungeon-card:v${DUNGEON_CARD_AUTHORITY_VERSION}:${playerName}:${dungeonRunToken}${suffix}`)
        .digest('hex');
}

export function resolveDungeonCardAuthority(params: {
    playerName: unknown;
    character: Record<string, unknown>;
    dungeonRunToken: unknown;
    slot?: DungeonProofSlot;
}): DungeonRunAuthority & { playerName: string; matchId: string; slot: DungeonProofSlot } {
    const slot = params.slot ?? 'guardian';
    if (!isDungeonProofSlot(slot)) throw new Error('The Dungeon Card slot is invalid.');
    const exact = resolveExactDungeonRun(params.character, params.dungeonRunToken);
    const blocked = cardSlotBlocked(exact.activeRun, slot);
    if (blocked) throw new Error(blocked);
    const playerName = cleanPlayerName(params.playerName);
    if (!playerName) throw new Error('A player is required for the Dungeon Card seal.');
    if (cleanPlayerName(params.character.name) !== playerName) {
        throw new Error('The Dungeon Card player does not match the active save.');
    }
    return {
        ...exact,
        playerName,
        slot,
        matchId: dungeonCardMatchId(playerName, exact.dungeonRunToken, slot, slot === 'hold' ? dungeonCardHoldAttempt(exact.activeRun) : 0),
    };
}

export function resolveDungeonPetAuthority(params: {
    character: Record<string, unknown>;
    dungeonRunToken: unknown;
    slot?: DungeonProofSlot;
}): DungeonRunAuthority & { slot: DungeonProofSlot } {
    const slot = params.slot ?? 'guardian';
    if (!isDungeonProofSlot(slot)) throw new Error('The Dungeon Pet slot is invalid.');
    const exact = resolveExactDungeonRun(params.character, params.dungeonRunToken);
    const blocked = petSlotBlocked(exact.activeRun, slot);
    if (blocked) throw new Error(blocked);
    return { ...exact, slot };
}

function cardTerminalMatches(
    activeRun: Record<string, unknown>,
    matchId: string,
    outcome: DungeonCardOutcome,
    slot: DungeonProofSlot,
): boolean {
    const f = proofFields('card', slot);
    if (activeRun[f.version] !== DUNGEON_CARD_AUTHORITY_VERSION
        || activeRun[f.lastProofId] !== matchId
        || activeRun[f.lastOutcome] !== outcome
        || !Number.isFinite(activeRun[f.settledAt])) return false;
    if (outcome !== 'player') return activeRun[f.defeated] !== true;
    return activeRun[f.defeated] === true
        && activeRun[f.proofId] === matchId
        && Number.isFinite(activeRun[f.defeatedAt]);
}

export function applyDungeonCardTerminal(params: {
    character: Record<string, unknown>;
    dungeonRunToken: unknown;
    matchId: unknown;
    outcome: DungeonCardOutcome;
    now?: number;
    slot?: DungeonProofSlot;
}): ApplyTerminalResult {
    const slot = params.slot ?? 'guardian';
    if (!isDungeonProofSlot(slot)) return { ok: false, error: 'The Dungeon Card slot is invalid.' };
    let exact: DungeonRunAuthority;
    try {
        exact = resolveExactDungeonRun(params.character, params.dungeonRunToken);
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'The Dungeon Card proof is invalid.' };
    }
    const blocked = cardSlotBlocked(exact.activeRun, slot);
    if (blocked) return { ok: false, error: blocked };
    if (!(['player', 'opponent', 'draw'] as const).includes(params.outcome)) {
        return { ok: false, error: 'The Dungeon Card outcome is invalid.' };
    }
    const matchId = cleanProofId(params.matchId);
    const attempt = slot === 'hold' ? dungeonCardHoldAttempt(exact.activeRun) : 0;
    let expectedMatchId = '';
    try {
        expectedMatchId = dungeonCardMatchId(params.character.name, exact.dungeonRunToken, slot, attempt);
    } catch {
        return { ok: false, error: 'The Dungeon Card proof has no authoritative player binding.' };
    }
    const f = proofFields('card', slot);
    const priorProofId = typeof exact.activeRun[f.lastProofId] === 'string'
        ? exact.activeRun[f.lastProofId]
        : '';
    // A lost Card hold moves the run to its next attempt, so the replay of
    // that lost match's own settlement is matched against the recorded proof.
    if (!matchId || (matchId !== expectedMatchId && !(slot === 'hold' && matchId === priorProofId))) {
        return { ok: false, error: 'The Chronicle proof does not belong to this Dungeon run.' };
    }
    if (priorProofId === matchId) {
        if (cardTerminalMatches(exact.activeRun, matchId, params.outcome, slot)) {
            return { ok: true, alreadyApplied: true, character: params.character };
        }
        return { ok: false, error: 'The Chronicle proof conflicts with its recorded Dungeon outcome.' };
    }
    if (exact.activeRun[f.defeated] === true) {
        return { ok: false, error: 'The Dungeon Card seal was already won by another proof.' };
    }

    const now = Number.isFinite(params.now) ? Number(params.now) : Date.now();
    const activeRun: Record<string, unknown> = {
        ...exact.activeRun,
        [f.version]: DUNGEON_CARD_AUTHORITY_VERSION,
        [f.lastOutcome]: params.outcome,
        [f.lastProofId]: matchId,
        [f.settledAt]: now,
        ...(params.outcome === 'player' ? {
            [f.defeated]: true,
            [f.proofId]: matchId,
            [f.defeatedAt]: now,
        } : slot === 'hold' ? {
            // A lost or drawn Card hold may be fought again as a new match.
            cardHoldAttempt: attempt + 1,
        } : {}),
    };
    return {
        ok: true,
        alreadyApplied: false,
        character: { ...params.character, activeDungeonRun: activeRun },
    };
}

function petTerminalMatches(
    activeRun: Record<string, unknown>,
    proofId: string,
    outcome: DungeonPetOutcome,
    petIds: readonly string[],
    slot: DungeonProofSlot,
): boolean {
    const f = proofFields('pet', slot);
    const recordedPetIds = cleanPetIds(activeRun[f.lastPetIds]);
    if (activeRun[f.version] !== DUNGEON_PET_AUTHORITY_VERSION
        || activeRun[f.lastProofId] !== proofId
        || activeRun[f.lastOutcome] !== outcome
        || !Number.isFinite(activeRun[f.settledAt])
        || !recordedPetIds
        || !sameStrings(recordedPetIds, petIds)) return false;
    if (outcome !== 'win') return activeRun[f.defeated] !== true;
    return activeRun[f.defeated] === true
        && activeRun[f.proofId] === proofId
        && Number.isFinite(activeRun[f.defeatedAt]);
}

export function applyDungeonPetTerminal(params: {
    character: Record<string, unknown>;
    dungeonRunToken: unknown;
    proofId: unknown;
    outcome: DungeonPetOutcome;
    petIds: unknown;
    now?: number;
    slot?: DungeonProofSlot;
}): ApplyTerminalResult {
    const slot = params.slot ?? 'guardian';
    let exact: DungeonRunAuthority;
    try {
        exact = resolveDungeonPetAuthority({
            character: params.character,
            dungeonRunToken: params.dungeonRunToken,
            slot,
        });
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'The Dungeon Pet proof is invalid.' };
    }
    if (!(['win', 'loss', 'draw'] as const).includes(params.outcome)) {
        return { ok: false, error: 'The Dungeon Pet outcome is invalid.' };
    }
    const proofId = cleanProofId(params.proofId);
    const petIds = cleanPetIds(params.petIds);
    if (!proofId || !petIds) {
        return { ok: false, error: 'The Dungeon Pet proof is incomplete.' };
    }

    const f = proofFields('pet', slot);
    const priorProofId = typeof exact.activeRun[f.lastProofId] === 'string'
        ? exact.activeRun[f.lastProofId]
        : '';
    if (priorProofId === proofId) {
        if (petTerminalMatches(exact.activeRun, proofId, params.outcome, petIds, slot)) {
            return { ok: true, alreadyApplied: true, character: params.character };
        }
        return { ok: false, error: 'The Pet proof conflicts with its recorded Dungeon outcome.' };
    }
    if (exact.activeRun[f.defeated] === true) {
        return { ok: false, error: 'The Dungeon Pet seal was already won by another proof.' };
    }
    // A Showdown session proves only the slot it was opened for.
    const otherSlot: DungeonProofSlot = slot === 'hold' ? 'guardian' : 'hold';
    if (exact.activeRun[proofFields('pet', otherSlot).arenaSessionId] === proofId) {
        return { ok: false, error: 'This battle belongs to the other Dungeon Pet seal.' };
    }

    const now = Number.isFinite(params.now) ? Number(params.now) : Date.now();
    const activeRun: Record<string, unknown> = {
        ...exact.activeRun,
        [f.version]: DUNGEON_PET_AUTHORITY_VERSION,
        [f.lastOutcome]: params.outcome,
        [f.lastProofId]: proofId,
        [f.settledAt]: now,
        [f.lastPetIds]: petIds,
        ...(params.outcome === 'win' ? {
            [f.defeated]: true,
            [f.proofId]: proofId,
            [f.defeatedAt]: now,
        } : slot === 'hold' ? {
            // Each lost beast hold duel costs the paused boss fight health
            // (api/solo-pve/_boss-hold-proof.ts), counted here once per battle.
            petHoldLosses: dungeonPetHoldLosses(exact.activeRun) + 1,
        } : {}),
    };
    return {
        ok: true,
        alreadyApplied: false,
        character: { ...params.character, activeDungeonRun: activeRun },
    };
}
