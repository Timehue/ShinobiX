/**
 * What a Dungeon run has proved, read from the run alone. A leaf module: the
 * Warden authority (`_ai-fight.ts`), the duel proofs (`_encounter-proof.ts`)
 * and the boss-fight holds (`api/solo-pve/_boss-hold-proof.ts`) all read it,
 * and it imports none of them.
 *
 * Each Elemental Relic Dungeon run holds two proofs of each kind
 * (docs/elemental-relic-dungeons-plan.md): the **guardian** duel in its own
 * room, and the **hold** duel the boss fight pauses into. The guardian slot
 * keeps the match id and the `card*` / `pet*` run fields every run has always
 * used. The hold slot has its own match id and `cardHold*` / `petHold*` fields.
 *
 * **Run order.** An elemental run is fought card guardian, beast guardian,
 * then the boss, whose fight pauses into the card hold at 66% and the beast
 * hold at 33%. A run with no element (none is started any more) keeps the old
 * order: Warden, then card, then beast.
 */
import { isDungeonElement } from '../../shared/elemental-dungeons.js';

export const DUNGEON_CARD_AUTHORITY_VERSION = 1;
export const DUNGEON_PET_AUTHORITY_VERSION = 1;

export type DungeonProofSlot = 'guardian' | 'hold';
export const DUNGEON_PROOF_SLOTS: readonly DungeonProofSlot[] = Object.freeze(['guardian', 'hold']);

export function isDungeonProofSlot(value: unknown): value is DungeonProofSlot {
    return value === 'guardian' || value === 'hold';
}

const PROOF_ID_RE = /^[A-Za-z0-9_-]{8,96}$/;
const PET_ID_RE = /^[A-Za-z0-9:_-]{1,128}$/;

export function cleanProofId(value: unknown): string {
    const proofId = typeof value === 'string' ? value.trim().slice(0, 96) : '';
    return PROOF_ID_RE.test(proofId) ? proofId : '';
}

export function cleanPetIds(value: unknown): string[] | null {
    if (!Array.isArray(value) || value.length < 1 || value.length > 4) return null;
    const ids = value.map((entry) => typeof entry === 'string' ? entry.trim() : '');
    if (ids.some((id) => !PET_ID_RE.test(id)) || new Set(ids).size !== ids.length) return null;
    return ids;
}

/** The run-field names one slot's proof is kept under. */
export function proofFields(kind: 'card' | 'pet', slot: DungeonProofSlot) {
    const p = slot === 'hold' ? `${kind}Hold` : kind;
    return {
        version: `${p}AuthorityVersion`,
        lastOutcome: `${p}LastOutcome`,
        lastProofId: `${p}LastProofId`,
        settledAt: `${p}SettledAt`,
        defeated: `${p}Defeated`,
        proofId: `${p}ProofId`,
        defeatedAt: `${p}DefeatedAt`,
        lastPetIds: `${p}LastPetIds`,
        arenaSessionId: `${p}ArenaSessionId`,
    } as const;
}

/** Where a slot's Showdown session id is kept on the run. */
export function dungeonPetSessionField(slot: DungeonProofSlot = 'guardian'): string {
    return proofFields('pet', slot).arenaSessionId;
}

export function dungeonCardWasWon(activeRun: Record<string, unknown> | null, slot: DungeonProofSlot = 'guardian'): boolean {
    const f = proofFields('card', slot);
    if (!activeRun || activeRun[f.version] !== DUNGEON_CARD_AUTHORITY_VERSION
        || activeRun[f.defeated] !== true
        || activeRun[f.lastOutcome] !== 'player'
        || !Number.isFinite(activeRun[f.settledAt])
        || !Number.isFinite(activeRun[f.defeatedAt])) return false;
    const proofId = cleanProofId(activeRun[f.proofId]);
    return !!proofId && activeRun[f.lastProofId] === proofId;
}

export function dungeonPetWasWon(activeRun: Record<string, unknown> | null, slot: DungeonProofSlot = 'guardian'): boolean {
    const f = proofFields('pet', slot);
    if (!activeRun || activeRun[f.version] !== DUNGEON_PET_AUTHORITY_VERSION
        || activeRun[f.defeated] !== true
        || activeRun[f.lastOutcome] !== 'win'
        || !Number.isFinite(activeRun[f.settledAt])
        || !Number.isFinite(activeRun[f.defeatedAt])
        || !cleanPetIds(activeRun[f.lastPetIds])) return false;
    const proofId = cleanProofId(activeRun[f.proofId]);
    return !!proofId && activeRun[f.lastProofId] === proofId;
}

/**
 * The Card hold's attempt number. A lost hold duel may be fought again while
 * the boss fight waits (the plan's default ruling), and each attempt is its
 * own Chronicle match, so the number is part of the hold's match id. Attempt 0
 * is the id the hold has always had. Guardian duels have no attempts.
 */
export function dungeonCardHoldAttempt(activeRun: Record<string, unknown> | null): number {
    const raw = Number(activeRun?.cardHoldAttempt);
    return Number.isSafeInteger(raw) && raw > 0 && raw < 10_000 ? raw : 0;
}

/** Each lost hold duel costs the paused boss fight this share of the
 * player's max HP (owner ruling 2026-12-04). */
export const DUNGEON_HOLD_LOSS_HP_PCT = 20;

/** Lost (or drawn) beast hold duels on this run. */
export function dungeonPetHoldLosses(activeRun: Record<string, unknown> | null): number {
    const raw = Number(activeRun?.petHoldLosses);
    return Number.isSafeInteger(raw) && raw > 0 && raw < 10_000 ? raw : 0;
}

/** Lost (or drawn) hold duels on this run, by duel. A Card hold attempt
 * number counts exactly the Card hold duels that were not won. */
export function dungeonHoldLosses(activeRun: Record<string, unknown> | null): { card: number; pet: number } {
    return { card: dungeonCardHoldAttempt(activeRun), pet: dungeonPetHoldLosses(activeRun) };
}

/** True when the run is fought guardians first (every run with an element). */
export function dungeonRunFightsGuardiansFirst(activeRun: Record<string, unknown> | null): boolean {
    return !!activeRun && isDungeonElement(activeRun.element);
}

/** Both guardians are beaten: the boss (and its holds) may be fought. */
export function dungeonGuardiansBeaten(activeRun: Record<string, unknown> | null): boolean {
    return dungeonCardWasWon(activeRun) && dungeonPetWasWon(activeRun);
}

/** Both holds of the boss fight are broken. */
export function dungeonHoldsBroken(activeRun: Record<string, unknown> | null): boolean {
    return dungeonCardWasWon(activeRun, 'hold') && dungeonPetWasWon(activeRun, 'hold');
}
