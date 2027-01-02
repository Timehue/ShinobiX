import { hasPlayerSave } from './save-version';
import type { Character } from '../types/character';
import type { Pet } from '../types/pet';

export type HollowLockedDoorClientResult = {
    outcome: 'chest' | 'trap' | 'pet';
    rarity?: 'rare' | 'legendary' | 'mythic';
    pet?: Pet;
    petToken?: string;
    loot?: { xp: number; ryo?: number; fateShards?: number; boneCharms?: number; auraStones?: number; auraDust?: number; hollowShards: number };
    error?: string;
};

export async function befriendHollowGatePetServer(playerName: string, token: string): Promise<{ character?: Character; trait?: string | null; destination?: "roster" | "sanctuary" | null; saveVersion?: number; error?: string }> {
    try {
        const response = await fetch('/api/pet/befriend', {
            method: 'POST', signal: AbortSignal.timeout(20_000), headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, token }),
        });
        const data = await response.json().catch(() => null) as { ok?: boolean; replayed?: boolean; pet?: Pet;
            character?: Character; trait?: string | null; destination?: "roster" | "sanctuary" | null; _saveVersion?: number; error?: string } | null;
        // A replay can confirm the old grant after the pet has moved or been released.
        if (!response.ok && (data?.error === 'pet-discovery-not-settled' || data?.error === 'invalid-or-spent-encounter')) {
            return { error: 'This old encounter has no available companion. Choose Leave it to continue.' };
        }
        const placed = (data?.destination === 'roster' || data?.destination === 'sanctuary') && data.pet?.id;
        if (!response.ok || data?.ok !== true || !hasPlayerSave(data, playerName)
            || (!placed && !(data.replayed === true && data.destination === null && data.pet === null))) {
            return { error: data?.error || 'The pet recruitment could not be confirmed. Retry this offer to check it.' };
        }
        return { character: data.character, trait: data.trait, destination: data.destination, saveVersion: data._saveVersion };
    } catch {
        return { error: 'The pet server is unreachable.' };
    }
}
