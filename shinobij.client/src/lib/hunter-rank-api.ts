import type { Character } from '../types/character';
import { postUpgrade } from './progression-requests';

export type HunterRankMutation = { character: Character; _saveVersion: number };

export async function rankUpHunterServer(playerName: string): Promise<HunterRankMutation> {
    const data = await postUpgrade('/api/hunter/rank-up', playerName, 'Hunter Rank advancement');
    return { character: data.character, _saveVersion: data._saveVersion };
}
