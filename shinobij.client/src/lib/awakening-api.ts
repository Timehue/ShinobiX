import type { Character } from '../types/character';
import { postUpgrade } from './progression-requests';

export type AwakeningRollResult = {
    character: Character;
    _saveVersion?: number;
    alreadyApplied?: boolean;
};

/** `target` names the owned element a single reroll replaces; the server refuses one the player does not hold. */
export async function rollAwakeningServer(playerName: string, kind: string, target?: string): Promise<AwakeningRollResult> {
    return postUpgrade('/api/awakening/roll', playerName, 'Elemental awakening', { kind, ...(target ? { target } : {}) });
}
