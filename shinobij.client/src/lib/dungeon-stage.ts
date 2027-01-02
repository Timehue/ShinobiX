import { dungeonCardWasWon, dungeonPetWasWon } from '../../../shared/dungeon-duel-proof';
import type { Character } from '../types/character';

export type DungeonStage = 'intro' | 'tile' | 'pet' | 'boss' | 'complete';

type ActiveDungeonRun = NonNullable<Character['activeDungeonRun']>;

const WARDEN_PROOF_RE = /^[A-Za-z0-9]{8,96}$/;

function hasWardenWin(run: ActiveDungeonRun): boolean {
    return run.combatAuthorityVersion === 1
        && run.wardenDefeated === true
        && typeof run.wardenProofId === 'string'
        && WARDEN_PROOF_RE.test(run.wardenProofId);
}

const DUNGEON_ELEMENTS = new Set(['Fire', 'Water', 'Wind', 'Earth', 'Lightning']);

/** Reconstruct the next Dungeon screen from server-owned evidence after a
 * refresh or device change. `complete` means every seal is proved and the
 * reward remains claimable; only /api/dungeon/run clears the active run.
 *
 * An Elemental Relic Dungeon run is fought guardians first: the Card guardian
 * (`tile`), the beast guardian (`pet`), then the `boss`, whose fight pauses
 * into its two Holds. A run with no element keeps the old order: the Warden
 * (`intro`), then the Card seal, then the beast. */
export function dungeonRunIsElemental(run: Character['activeDungeonRun'] | undefined): run is ActiveDungeonRun {
    return !!run && DUNGEON_ELEMENTS.has(String((run as { element?: unknown }).element));
}

/** The VN page a stage reads. An Elemental run's pages are Card guardian,
 * beast guardian, then the Sanctum; an old run's are Warden, Card, beast. */
export function dungeonStagePage(stage: DungeonStage, elemental: boolean): number {
    if (elemental) return stage === 'pet' ? 1 : stage === 'boss' || stage === 'complete' ? 2 : 0;
    return stage === 'pet' ? 2 : stage === 'tile' ? 1 : 0;
}

export function resolveDungeonStage(run: Character['activeDungeonRun'] | undefined): DungeonStage {
    if (dungeonRunIsElemental(run)) {
        if (!dungeonCardWasWon(run)) return 'tile';
        if (!dungeonPetWasWon(run)) return 'pet';
        if (!hasWardenWin(run)) return 'boss';
        return 'complete';
    }
    if (!run || !hasWardenWin(run)) return 'intro';
    if (!dungeonCardWasWon(run)) return 'tile';
    if (!dungeonPetWasWon(run)) return 'pet';
    return 'complete';
}
