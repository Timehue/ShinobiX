/** Saved duel evidence shared by Dungeon progression, admission and recovery. */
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
