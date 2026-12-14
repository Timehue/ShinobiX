import { coastStandingRank, coastStandingTotals, type CoastFaction } from '../../../../shared/coast-factions';
import type { Character } from '../../types/character';
import type { Post } from '../../lib/post-actions';
import type { QuestLine } from '../../lib/quest-lines-api';

export type CoastDuty = Pick<Post, 'leader' | 'reception' | 'group' | 'hostile'> & { job?: string };

// A field appointment can differ from the model's usual occupation.
// These are the single work crews on the open road between the hideouts.
const station: Record<number, string> = {
    102: 'salvage', 103: 'assayer', 106: 'medic', 108: 'surveyor', 110: 'tracker',
    111: 'salvage', 112: 'forager', 114: 'scout', 115: 'forager', 117: 'scout',
    118: 'scribe', 122: 'caretaker', 123: 'salvage', 124: 'scribe', 125: 'tracker',
    126: 'handler', 127: 'tracker', 128: 'handler', 129: 'courier', 130: 'tracker',
    131: 'scout', 132: 'courier', 133: 'assayer', 134: 'scribe', 135: 'scout',
    138: 'guard', 139: 'scout', 141: 'caretaker', 144: 'assayer',
};

export function coastRole(sector: number, model: string) {
    if (sector === 104 && model === 'merchant') return 'carrier';
    if (sector === 104 && model === 'angler') return 'shoreFisher';
    return station[sector] ?? model;
}

export function receptionFor(character: Pick<Character, 'coastStanding' | 'coastPledge' | 'questStandings'>,
    lines: readonly Pick<QuestLine, 'id' | 'state'>[], faction: CoastFaction | null): CoastDuty {
    if (!faction) return {};
    const totals = coastStandingTotals({ coastStanding: character.coastStanding, questStandings: character.questStandings,
        finishedQuests: lines.filter(line => line.state === 'done').map(line => line.id) });
    const pledged = character.coastPledge?.faction === faction;
    const known = coastStandingRank(totals[faction]).id !== 'known';
    return { group: faction, reception: pledged ? 'pledged' : known ? 'trusted' : undefined };
}
