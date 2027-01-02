import type { DuelChallenge } from "../types/duel-challenge";
import { parseWarfrontChallengePlan, resolveChallengerTeam } from "./arena-challenge";
import { playerSlug } from "./utils";

export const STALE_PET_DUEL_MESSAGE =
    "This pet challenge has been retired. Open Live PvP in the Pet Arena, choose four companions and invite your opponent by name.";

type PetInvitation =
    | { action: "ignore" }
    | { action: "choose" }
    | { action: "dismiss" | "wait"; message: string };

/** Only an open Warfront invitation may launch the team picker.
 * Player-controlled duels are handled inside Live PvP. */
export function petInvitationEntry(challenge: DuelChallenge, player: string, available: number): PetInvitation {
    const recipient = playerSlug(player);
    if (!recipient || !challenge.id || challenge.accepted || challenge.declined
        || typeof challenge.toName !== "string" || playerSlug(challenge.toName) !== recipient
        || typeof challenge.fromName !== "string" || !playerSlug(challenge.fromName) || playerSlug(challenge.fromName) === recipient
        || (challenge.mode !== "clanWarPet" && challenge.mode !== "rankedPet")) return { action: "ignore" };
    if (challenge.arenaMatch !== true) return { action: "dismiss", message: STALE_PET_DUEL_MESSAGE };
    if (challenge.mode !== "clanWarPet" || challenge.arenaSize !== 4 || !parseWarfrontChallengePlan(challenge.challengerWarfrontPlan)
        || resolveChallengerTeam(challenge).length !== 4 || !Number.isSafeInteger(challenge.petBattleSeed)
        || Number(challenge.petBattleSeed) <= 0 || Number(challenge.petBattleSeed) >= 2 ** 31) {
        return { action: "dismiss", message: "This Warfront invitation is incomplete or out of date. Ask the challenger for a fresh 4v4 invitation." };
    }
    if (available < 4) return { action: "wait", message: `This 4v4 challenge needs 4 available pets. You currently have ${available}. Collect expedition results and wait for Hatchery parents to return.` };
    return { action: "choose" };
}
