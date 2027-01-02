import type { CwWar } from "./clan-war-api";

/** Expired invitations and cancellations share the history with played matches. */
export function clanBattleCount(war: Pick<CwWar, "completedChallenges">): string {
    const count = war.completedChallenges.filter(challenge => challenge.status === "completed").length;
    return count === 1 ? "1 battle" : `${count} battles`;
}

export function clanWarResult(war: Pick<CwWar, "campaignView" | "winnerClan">, clan: string) {
    const view = war.campaignView;
    if (view?.closeReason === "withdrawal" || view?.closeReason === "service") return "No result";
    const winner = view ? view.winnerClan : war.winnerClan;
    return !winner ? "Draw" : winner === clan ? "Victory" : "Defeat";
}
