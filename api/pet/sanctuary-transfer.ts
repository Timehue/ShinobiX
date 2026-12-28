import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { maxPets } from '../_entitlements.js';
import { settleJourneyTraining } from '../first-pact/_journey-training.js';
import { withKvLock } from '../_lock.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { safeLogValue } from '../_safe-log.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { carriedRegenCursor, settleIdleRecovery, writeVersionedPlayerSave } from '../save/_mutate-player-save.js';
import { settlePetBreedingSession } from './_breeding-requirements.js';
import { migrateCharacterOwnedPets, migrateOwnedPet } from './_owned-pet.js';
import { petBusyReason, petBusyMessage } from './_pet-busy.js';
import { liveHomeCharacter } from '../village/_home-visit.js';
import { getPetFromSanctuary, removePetFromSanctuary, removePetFromSanctuaryGuarded, storePetInSanctuary, type PetSanctuaryItem } from './_sanctuary.js';
import { withoutUnbackedPetUnlocks } from './_pet-unlocks.js';
import { normalizeFirstPactProgress } from '../../shared/first-pact-contract.js';
import { battleStateKey, isBattleStateProjection } from '../_realtime/battle-projection.js';

type SanctuaryAction = 'to-sanctuary' | 'to-roster' | 'release';
type TransferResult =
    | { ok: true; character: Record<string, unknown>; pet: Record<string, unknown>; version: number; action: SanctuaryAction; replayed: boolean }
    | { ok: false; status: number; error: string; message?: string };

/**
 * True while this player's open pet battle sealed a consumable on this pet.
 * battle-result spends that item from the carried roster when the fight
 * settles, so a companion stored mid-fight would keep an item it already used.
 * Only that one pet waits; every other companion moves freely.
 */
async function sealedFightOwesConsumable(playerName: string, petId: string): Promise<boolean> {
    const activeToken = await kv.get<string>(`pet:battle-active:${playerName}`);
    if (!activeToken) return false;
    const battle = await kv.get<{ playerName?: string; casualPveSeal?: { playerPets?: unknown } }>(
        `pet:battle-token:${playerName}:${activeToken}`,
    );
    if (!battle || String(battle.playerName ?? '').toLowerCase() !== playerName.toLowerCase()) return false;
    const sealedPets = battle.casualPveSeal?.playerPets;
    const sealed = Array.isArray(sealedPets) ? sealedPets as Array<Record<string, any>> : [];
    return sealed.some((pet) => String(pet?.id ?? '') === petId
        && typeof pet?.loadout?.consumable === 'string'
        && pet.loadout.consumable.length > 0);
}

/** True while an open First Pact battle was sealed with this companion. A road
 *  battle holds the party still, but a Court sitting lets the player walk off
 *  and change it. Only journey teams use the `owned:` key. */
async function inOpenPactBattle(playerName: string, partyKey: string): Promise<boolean> {
    const presence = await kv.get(battleStateKey(playerName));
    if (!isBattleStateProjection(presence) || presence.kind !== 'pet-showdown') return false;
    const session = await kv.get<{ finished?: boolean; player?: { id?: unknown }[] }>(`pet:showdown:${playerName}:${presence.sessionId}`);
    return !!session && !session.finished && !!session.player?.some((pet) => pet?.id === partyKey);
}

/**
 * Release a stored companion, unless it is traveling in the First Pact.
 *
 * The party check and the removal commit together. The release also touches the
 * journey row (its visit time only), so a party save or battle admission racing
 * it fails its own compare-and-set, reads again and finds the companion gone.
 * The journey's lock is never taken here, so the two cannot deadlock.
 */
async function releaseStoredPet(playerName: string, petId: string): Promise<{ removed: PetSanctuaryItem | null } | Extract<TransferResult, { ok: false }>> {
    // Imported on use: the journey state module reaches back into the pet save code.
    const { FIRST_PACT_STATE_TTL_SECONDS, firstPactStateKey } = await import('../first-pact/_state.js');
    const key = firstPactStateKey(playerName);
    const partyKey = 'owned:' + petId;
    for (let attempt = 0; attempt < 5; attempt++) {
        const raw = await kv.get<Record<string, unknown>>(key);
        const journey = normalizeFirstPactProgress(raw).journey;
        if (!journey || !kv.compareSetMany) return { removed: await removePetFromSanctuary(playerName, petId) };
        const traveling = journey.party.includes(partyKey) || !!journey.fight?.party.includes(partyKey);
        if (traveling || await inOpenPactBattle(playerName, partyKey)) {
            const item = await getPetFromSanctuary(playerName, petId);
            if (!item?.pet) return { removed: null };
            const name = String(item.pet.nickname || item.pet.name || 'This companion');
            return { ok: false, status: 409, error: 'pet-is-traveling', message: traveling
                ? `${name} is traveling with you in the First Pact. Let them rest at the bowls before you release them.`
                : `${name} is still in a First Pact battle. Finish that battle before you release them.` };
        }
        const lastVisitedAt = Math.max(Date.now(), (Number(raw?.lastVisitedAt) || 0) + 1);
        const removed = await removePetFromSanctuaryGuarded(playerName, petId, [
            { op: 'cas', key, expected: raw, value: { ...raw, lastVisitedAt }, ex: FIRST_PACT_STATE_TTL_SECONDS }]);
        if (removed !== 'changed') return { removed };
    }
    return { ok: false, status: 409, error: 'journey-is-moving', message: 'Your First Pact journey was still moving. Try the release again.' };
}

function defensePetIds(defense: unknown): string[] {
    if (!defense || typeof defense !== 'object') return [];
    const pets = (defense as { pets?: unknown }).pets;
    return Array.isArray(pets)
        ? pets.map((pet) => String((pet as Record<string, unknown>)?.id ?? '')).filter(Boolean)
        : [];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const petId = String(body.petId ?? '').slice(0, 128);
        const action = String(body.action ?? '') as SanctuaryAction;
        if (!playerName || !petId || !['to-sanctuary', 'to-roster', 'release'].includes(action)) {
            return res.status(400).json({ error: 'invalid-sanctuary-transfer' });
        }
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only manage your own sanctuary.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-sanctuary-transfer', 30, 60_000, identity.name))) return;

        const result = await withKvLock<TransferResult>(`save:${playerName}`, async () => {
            const record = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const stored = record?.character as Record<string, unknown> | undefined;
            if (!record || !stored) return { ok: false, status: 404, error: 'player-save-not-found' };
            // The idle recovery earned since the last save settles first, and a
            // transfer write carries the cursor, as mutatePlayerSave does.
            const recovery = await settleIdleRecovery(kv, playerName, record);
            const migrated = migrateCharacterOwnedPets(playerName, recovery.character);
            const settled = settlePetBreedingSession(migrated.character);
            const character = settled.character;
            const pets = Array.isArray(character.pets) ? character.pets as Array<Record<string, unknown>> : [];
            const carriedPet = pets.find((pet) => String(pet.id ?? '') === petId);

            if (action === 'to-sanctuary') {
                if (!carriedPet) {
                    const existing = await getPetFromSanctuary(playerName, petId);
                    if (!existing) return { ok: false, status: 404, error: 'pet-not-carried' };
                    return { ok: true, character, pet: existing.pet, version: Number(record._saveVersion ?? 0), action, replayed: true };
                }
                // Only the Warfront defense is a live assignment. The retired Colosseum
                // ladder answers 410 to every POST, so an old `petladder:coliseum:def`
                // doc can never be replaced and must not lock its pets.
                const [activeBattle, tacticalDefense] = await Promise.all([
                    kv.get(`battle-lock:${playerName}`),
                    kv.get(`petladder:tactical:def:${playerName}`),
                ]);
                if (activeBattle) {
                    return { ok: false, status: 409, error: 'pet-is-in-active-battle', message: 'Finish or resume your active battle before moving a companion to the Sanctuary.' };
                }
                if (await sealedFightOwesConsumable(playerName, petId)) {
                    return { ok: false, status: 409, error: 'pet-is-in-active-battle', message: 'This companion is still in a pet battle. Finish that fight before moving it to the Sanctuary.' };
                }
                const assignmentIds = defensePetIds(tacticalDefense);
                const busy = petBusyReason(await liveHomeCharacter(playerName, character), carriedPet, Date.now(), {
                    includeActive: false,
                    includeReserve: false,
                    assignmentIds,
                });
                if (busy) return { ok: false, status: 409, error: busy, message: petBusyMessage(busy).replace('before breeding', 'before moving it to the Sanctuary') };
                await storePetInSanctuary(playerName, carriedPet, 'roster');
                const nextCharacter = {
                    ...character,
                    pets: pets.filter((pet) => String(pet.id ?? '') !== petId),
                    ...(String(character.activePetId ?? '') === petId ? { activePetId: undefined } : {}),
                    ...(String(character.activePetId2v2 ?? '') === petId ? { activePetId2v2: undefined } : {}),
                };
                const written = await writeVersionedPlayerSave(`save:${playerName}`, record, nextCharacter, {}, {
                    regenAt: carriedRegenCursor(recovery.character, nextCharacter, recovery.regen),
                });
                return { ok: true, character: nextCharacter, pet: carriedPet, version: written._saveVersion, action, replayed: false };
            }

            if (action === 'to-roster') {
                if (carriedPet) {
                    await removePetFromSanctuary(playerName, petId).catch((error) => console.error('[pet/sanctuary/transfer] replay cleanup', safeLogValue(error)));
                    return { ok: true, character, pet: carriedPet, version: Number(record._saveVersion ?? 0), action, replayed: true };
                }
                if (pets.length >= maxPets(character)) {
                    return { ok: false, status: 409, error: 'carried-roster-full', message: `Your carried roster is full (${pets.length}/${maxPets(character)}). Store another companion first.` };
                }
                const sanctuaryItem = await getPetFromSanctuary(playerName, petId);
                if (!sanctuaryItem) return { ok: false, status: 404, error: 'pet-not-in-sanctuary' };
                // A stored pet is outside the roster the sale, Exchange and donation
                // checks read, so its collar or PvP gear may have been sold meanwhile.
                // It comes back without the unlocks the backpack no longer holds.
                const returning = migrateOwnedPet(playerName,
                    withoutUnbackedPetUnlocks(sanctuaryItem.pet as Record<string, unknown>, character), pets.length).pet;
                const nextCharacter = settleJourneyTraining({ ...character, pets: [...pets, returning] });
                const written = await writeVersionedPlayerSave(`save:${playerName}`, record, nextCharacter, {}, {
                    regenAt: carriedRegenCursor(recovery.character, nextCharacter, recovery.regen),
                });
                await removePetFromSanctuary(playerName, petId).catch((error) => console.error('[pet/sanctuary/transfer] withdraw cleanup', safeLogValue(error)));
                return { ok: true, character: nextCharacter, pet: (nextCharacter.pets as Record<string,unknown>[])[pets.length], version: written._saveVersion, action, replayed: false };
            }

            if (carriedPet) return { ok: false, status: 409, error: 'pet-is-carried', message: 'Move this companion to the Sanctuary before releasing it.' };
            const release = await releaseStoredPet(playerName, petId);
            if ('ok' in release) return release;
            const { removed } = release;
            if (!removed) return { ok: false, status: 404, error: 'pet-not-in-sanctuary' };
            return { ok: true, character, pet: removed.pet, version: Number(record._saveVersion ?? 0), action, replayed: false };
        }, { failClosed: true });

        if (!result.ok) return res.status(result.status).json({ error: result.error, ...(result.message ? { message: result.message } : {}) });
        res.setHeader('Cache-Control', 'private, no-store');
        return res.status(200).json({
            ok: true,
            action: result.action,
            replayed: result.replayed,
            pet: result.pet,
            character: result.character,
            _saveVersion: result.version,
        });
    } catch (error) {
        console.error('[pet/sanctuary/transfer]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
