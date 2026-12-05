import { creditClanObjective, type ClanObjectiveCredit } from '../clan/_objective-credit.js';
import type { ClanObjectiveActivity } from '../../shared/clan-objectives.js';

/*
 * Clan objective credit for a settled pet duel WIN (docs/clan-objectives-plan.md:
 * "Pet duel win", 3 points, 20 a day). Called next to the winner-only Legacy bump
 * (`petDuelWins`), after the win committed, with that bump's receipt id, so a
 * replayed settle credits once. Never throws.
 */
export const PET_DUEL_WIN_ACTIVITY: ClanObjectiveActivity = 'petDuelWin';

export function creditPetDuelWin(winner: string, receiptId: string): Promise<ClanObjectiveCredit | null> {
    return creditClanObjective({ player: winner, activity: PET_DUEL_WIN_ACTIVITY, eventId: receiptId });
}
