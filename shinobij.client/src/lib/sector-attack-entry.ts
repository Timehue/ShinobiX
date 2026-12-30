import { useLayoutEffect, useRef } from "react";
import { playerSlug } from "./utils";
import type { DuelChallenge } from "../types/duel-challenge";
import type { Screen } from "../types/core";
import type { SectorAttackOptions } from "./sector-attack";

type Capture = SectorAttackOptions["capturePvpCreateScope"];

/** A trip or a new login retires in-flight sector actions, even if the player
 * comes back to the same sector before a slow response or module arrives. */
export function useSectorAttackScope(sector: number, traveling: boolean, capture: Capture): Capture {
    const visit = useRef<symbol | null>(null);
    useLayoutEffect(() => {
        visit.current = traveling ? null : Symbol();
        return () => { visit.current = null; };
    }, [sector, traveling]);
    return (name) => {
        const account = capture(name);
        const at = visit.current;
        return { signal: account.signal, isCurrent: () => !!at && at === visit.current && account.isCurrent() };
    };
}

/** The server addresses open war battles to account keys. Other invitations
 * still carry their original display names. */
export function challengeTargetsPlayer(challenge: Pick<DuelChallenge, "toName" | "sectorAttack">, name: string): boolean {
    if (!challenge.sectorAttack) return challenge.toName.toLowerCase() === name.toLowerCase();
    const recipient = playerSlug(challenge.toName);
    return !!recipient && recipient === playerSlug(name);
}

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
    opts: { isTraveling: boolean; isCurrent: () => boolean; dismiss: (id: string) => void; setScreen: (screen: Screen) => void },
): boolean {
    if (!notice.sectorContest) return false;
    opts.dismiss(notice.id);
    if (!opts.isTraveling) void import("./sector-war-engagement").then((m) => {
        if (opts.isCurrent()) m.openNoticedSectorBattle(notice, opts.setScreen);
    }, () => {
        if (opts.isCurrent()) alert("The war battle could not load. Reload to reconnect.");
    });
    return true;
}
