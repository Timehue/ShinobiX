import type { Character } from '../types/character';
import { postUpgrade } from './progression-requests';

export function feedAuraSphereWithReceipt(playerName: string) {
    return postUpgrade('/api/aura/feed', playerName, 'Aura Sphere feed');
}

export async function feedAuraSphereServer(playerName: string): Promise<Character> {
    return (await feedAuraSphereWithReceipt(playerName)).character;
}
