import type { DuelChallenge } from "../types/duel-challenge";
import type { Screen } from "../types/core";
import type { SectorAttackOptions } from "./sector-attack";

/** The world and historical roads share one authenticated attack flow. Only
 * load its battle builder when a player actually challenges someone. */
export async function attackSectorPlayer(options: SectorAttackOptions): Promise<void> {
    const scope = options.capturePvpCreateScope(options.character.name);
    let battle: typeof import("./sector-attack");
    try {
        battle = await import("./sector-attack");
    } catch {
        if (scope.isCurrent()) alert("The challenge could not load. Try again.");
        return;
    }
    if (scope.isCurrent()) await battle.attackSectorPlayer({ ...options, capturePvpCreateScope: () => scope });
}

/** Dismiss each notice once. A player in transit cannot enter a sector battle. */
export function routeOpenSectorBattleNotice(
    notice: DuelChallenge,
    opts: { isTraveling: boolean; dismiss: (id: string) => void; setScreen: (screen: Screen) => void },
): boolean {
    if (!notice.sectorContest) return false;
    opts.dismiss(notice.id);
    if (!opts.isTraveling) void import("./sector-war-engagement").then((m) => m.openNoticedSectorBattle(notice, opts.setScreen), () => undefined);
    return true;
}
