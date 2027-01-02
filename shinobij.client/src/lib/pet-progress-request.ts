import { isPetFood } from '../../../shared/pet-food';
import { sameTacticsBuild } from '../../../shared/pet-tactics-build';
import type { Character } from '../types/character';
import { PET_PVE_DURABILITY } from '../data/pet-config';
import type { Pet } from '../types/pet';
import { currentStage, type EvolutionStageSpec } from '../data/pet-evolutions';
import { confirmedEconomySave, economyIntentSettled, pendingEconomyIntent, pendingEconomyOrders, readPendingEconomyIntent } from './economy-request-intent';

type CareAction = 'feed' | 'care-feed' | 'nickname';
type CareOrder = { action: CareAction; value: string; requestId: string };
type ProgressResult = {
    character: Character;
    pet?: Pet | null;
    _saveVersion: number;
    settledTraining?: string | null;
    missionsCompleted?: Array<{ id: string; name: string; xpReward: number }>;
    replayed?: boolean;
};

// The stage is the server's retry key. A recovered reply must restore the
// saved inventory, including stones bought since the original evolution.
export async function requestPetEvolution(playerName: string, petId: string, next: EvolutionStageSpec) {
    const response = await fetch('/api/pet/evolve', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({ playerName, petId, targetStage: next.stage }),
    }).catch(() => null);
    if (!response) throw new Error('Evolution unconfirmed. Refresh before retrying.');
    const data = await response.json().catch(() => null) as (ProgressResult & { ok?: boolean; stage?: number; error?: string }) | null;
    if (!response.ok && typeof data?.error === 'string' && data.error.trim()) throw new Error(data.error);
    const saved = Array.isArray(data?.character?.pets) ? data.character.pets.find(pet => pet?.id === petId) : undefined;
    if (!response.ok || data?.ok !== true || data.error || data.stage !== next.stage || !confirmedEconomySave(data, playerName)
        || !Array.isArray(data.character.inventory) || (data.replayed !== undefined && typeof data.replayed !== 'boolean')
        || !saved || data.pet?.id !== petId || data.pet.rarity !== next.rarity || currentStage(data.pet) !== next.stage
        || saved.rarity !== next.rarity || currentStage(saved) !== next.stage) {
        throw new Error('Evolution unconfirmed. Refresh before retrying.');
    }
    return { character: data.character, pet: saved, _saveVersion: data._saveVersion, replayed: data.replayed };
}

function validCare(action: unknown, value: unknown): action is CareAction {
    if (typeof value !== 'string' || !value) return false;
    if (action === 'nickname') return value.trim() === value && value.length <= 24;
    return action === 'care-feed' ? value === 'pet-treat' : action === 'feed' && isPetFood(value);
}

function owner(playerName: string, petId: string) {
    return [playerName.trim().toLowerCase(), petId];
}

export function pendingPetCare(playerName: string, petId: string): CareOrder[] {
    const orders: CareOrder[] = [];
    for (const { fields, requestId } of pendingEconomyOrders('pet-progress', owner(playerName, petId))) {
        const [action, value] = fields;
        if (fields.length === 2 && typeof value === 'string' && validCare(action, value)) {
            orders.push({ action, value, requestId });
        }
    }
    return orders;
}

// Only an explicit receipt lookup may reuse an uncertain purchase. It never
// spends another item or fee, even after the server's receipt list rolls over.
export async function requestPetProgress(
    playerName: string, petId: string, action: string, extra: Record<string, unknown> = {}, checkId?: string,
): Promise<ProgressResult> {
    const paid = action === 'nickname' || action === 'feed' || action === 'care-feed';
    if (checkId !== undefined && (!checkId || !paid)) throw new Error('Invalid companion receipt.');
    const value = action === 'nickname' ? extra.nickname : extra.itemId;
    if (paid && !validCare(action, value)) throw new Error('Invalid companion care request.');
    if (!checkId && (paid || action === 'release') && pendingPetCare(playerName, petId).length) {
        throw new Error('Check the pending companion receipt first.');
    }
    const key = [...owner(playerName, petId), action, value];
    const intent = paid ? (checkId ? readPendingEconomyIntent('pet-progress', key) : pendingEconomyIntent('pet-progress', key)) : null;
    if (checkId && intent?.requestId !== checkId) throw new Error('This companion receipt is no longer pending.');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
        const response = await fetch('/api/pet/progress', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
            body: JSON.stringify({
                ...extra, playerName, petId, requestId: intent?.requestId,
                ...(checkId ? { action: 'check-receipt', forAction: action } : { action }),
            }),
        }).catch(() => null);
        const data = await response?.json().catch(() => null);
        if (response && !response.ok && typeof data?.error === 'string' && data.error.trim()) {
            if (economyIntentSettled(response.status, data)) intent?.complete();
            throw new Error(data.error);
        }
        const pets = data?.character?.pets;
        const saved = Array.isArray(pets) && pets.find((pet: Pet) => pet?.id === petId);
        let correctPet = data?.pet?.id === petId && saved;
        // Role assignments change the roster pointer and intentionally return a null pet.
        if (action === 'set-active' || action === 'set-partner') {
            const field = action === 'set-active' ? 'activePetId' : 'activePetId2v2';
            const assigned = action === 'set-active' || extra.assign !== false;
            correctPet = data?.pet === null && saved && (data.character[field] === petId) === assigned;
        } else if (action === 'release') {
            correctPet = data?.pet === null && Array.isArray(pets) && !saved
                && data.character.activePetId !== petId && data.character.activePetId2v2 !== petId;
        } else if (correctPet && action === 'equip') {
            const slot = extra.slot;
            const item = extra.itemId || undefined;
            const actual = data.pet.loadout;
            const committed = saved.loadout;
            correctPet = typeof slot === 'string' && ['collar', 'pvp', 'pve', 'consumable'].includes(slot)
                && actual?.[slot] === item && committed?.[slot] === item;
            if (correctPet && slot === 'pve') {
                const left = actual?.pveDurability;
                correctPet = committed?.pveDurability === left && (item
                    ? Number.isInteger(left) && left >= 0 && left <= PET_PVE_DURABILITY
                    : left == null);
            }
        } else if (correctPet && action === 'ranked-build') {
            // The server binds a species preset to the selected pet. Check this
            // action's copy even when another edit has since changed the roster.
            const requested = extra.build;
            correctPet = !!requested && typeof requested === 'object'
                && (!('ownedPetId' in requested) || requested.ownedPetId == null || requested.ownedPetId === petId)
                && sameTacticsBuild(data.pet.rankedBuild, { ...requested, ownedPetId: petId });
        } else if (correctPet && (action === 'start-training' || action === 'complete-training')) {
            const session = data.pet.training;
            const settled = typeof data.settledTraining === 'string' && data.settledTraining.trim() !== '';
            // A start can collect an earlier session and reach the level cap.
            // The separate character snapshot can already include a subsequent
            // mission write. Confirm this action from its own returned pet.
            if (action === 'complete-training') correctPet = settled && session == null;
            else if (session == null) correctPet = settled && Number.isInteger(data.pet.maxLevel)
                && data.pet.maxLevel > 0 && data.pet.level >= data.pet.maxLevel;
            else correctPet = session.type === extra.focus && session.durationMs === extra.durationMs
                && Number.isFinite(session.endsAt) && session.endsAt > 0
                && Number.isInteger(session.sealedXp) && session.sealedXp > 0
                && (session.prodigy === true) === (extra.prodigy === true);
        }
        if (!response?.ok || data?.ok !== true || data.error || data.action !== action || !correctPet
            || !confirmedEconomySave(data, playerName)
            || (data.missionsCompleted != null && (!Array.isArray(data.missionsCompleted)
                || !data.missionsCompleted.every((mission: { name?: string; xpReward?: number }) =>
                    typeof mission?.name === 'string' && mission.name.trim() && Number.isSafeInteger(mission.xpReward)
                    && (mission.xpReward ?? -1) >= 0)))
            || (intent && (data.requestId !== intent.requestId || typeof data.replayed !== 'boolean'
                || (checkId && !data.replayed)
                || (action === 'nickname' && !data.replayed && data.pet?.nickname !== value)))) {
            throw new Error(intent ? 'Companion update unconfirmed. Check the receipt in the yard.' : 'Pet update unconfirmed. Check your companion.');
        }
        intent?.complete();
        return data;
    } finally {
        clearTimeout(timeout);
    }
}
