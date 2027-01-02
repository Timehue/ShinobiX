import { petSlotAcceptsItem } from '../_pet-sim/pet-config.js';
import { battleLockKey, blocksSoloIdleRecovery, soloBattleStateKey } from '../_elapsed-state.js';
import { isMpvpLeaseMode, isTowerBattleLock } from '../_tower-battle-guard.js';
import { readSoloPveSession } from '../solo-pve/_store.js';
import type { TowerSession } from '../towers/_tower-session.js';
import { kv } from '../_storage.js';

type SummonCharge = { petId: string; pveGearId?: string; consumableId?: string };

/** The cost is collected from the companion's actual slots at settlement.
 * A spent turn can still owe the item after the last move, and the battle
 * lock used by Towers and the solo battle projection are independent. */
export async function companionReserved(playerName: string, petId: string, slot?: string): Promise<boolean> {
    if (slot && slot !== 'pve' && slot !== 'consumable') return false;
    const reserved = (charge?: SummonCharge) => {
        if (charge?.petId !== petId) return false;
        if (slot === 'pve') return !!charge.pveGearId;
        return !slot || !!charge.consumableId;
    };
    const [solo, lock] = await Promise.all([
        kv.get<{ sessionId: string }>(soloBattleStateKey(playerName)),
        slot ? kv.get(battleLockKey(playerName)) : null, // Storage and release already check this lock.
    ]);
    if (solo && blocksSoloIdleRecovery(solo)) {
        const session = await readSoloPveSession(solo.sessionId);
        if (session?.ownerSlug === playerName && session.sessionId === solo.sessionId && session.settlementState !== 'settled'
            && (reserved(session.companionUsage) || (session.status === 'active' && reserved(session.pendingCompanion)))) return true;
    }
    if (isTowerBattleLock(lock) && !isMpvpLeaseMode(lock.meta.mode)) {
        const session = await kv.get<TowerSession>(`tower:${lock.battleId}`);
        if (session?.runId === lock.battleId && session.rewardSettlementState !== 'settled'
            && (reserved(session.companionUsage) || (session.status === 'active' && reserved(session.pendingCompanion)))) return true;
    }
    return false;
}

/** A legacy battle can still owe its kickoff item at settlement. The fighter
 * must stay in the roster so settlement can see which slot was charged. */
export async function sealedFightOwesConsumable(playerName: string, petId: string): Promise<boolean> {
    const token = await kv.get<string>(`pet:battle-active:${playerName}`);
    if (!token) return false;
    const battle = await kv.get<{ playerName?: string; casualPveSeal?: { playerPets?: unknown } }>(
        `pet:battle-token:${playerName}:${token}`,
    );
    if (!battle || String(battle.playerName ?? '').toLowerCase() !== playerName.toLowerCase()) return false;
    const pets = battle.casualPveSeal?.playerPets;
    return Array.isArray(pets) && pets.some(pet => pet?.id === petId
        && typeof pet.loadout?.consumable === 'string' && pet.loadout.consumable.length > 0);
}

/** A battle item moves onto the pet on equip. Return only a recognized item
 * from that slot. Unlocks stay in the bag and summon gear is spent on install. */
export function returnPetConsumable(character: Record<string, unknown>, pet: Record<string, unknown>) {
    const item = (pet.loadout as { consumable?: unknown } | undefined)?.consumable;
    if (typeof item !== 'string' || !petSlotAcceptsItem('consumable', item)) return character;
    const inventory = Array.isArray(character.inventory) ? character.inventory : [];
    return { ...character, inventory: [...inventory, item] };
}

/** A delayed menu or discard confirmation must still describe the slot that
 * will be changed. Clients predating the slot check omit these fields. */
export function petSlotChanged(pet: Record<string, unknown>, slot: string, body: Record<string, unknown>) {
    const loadout = pet.loadout as Record<string, unknown> | undefined;
    const current = loadout?.[slot] || null;
    if (body.previous !== undefined && body.previous !== current) return true;
    return slot === 'pve' && body.remaining !== undefined && body.remaining !== (loadout?.pveDurability ?? 0);
}
