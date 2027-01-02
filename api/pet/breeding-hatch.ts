import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { recordBetaMetric, betaRareGrantTally } from '../_beta-metrics.js';
import { safeLogValue } from '../_safe-log.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { withKvLock } from '../_lock.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { carriedRegenCursor, settleIdleRecovery, writeVersionedPlayerSave } from '../save/_mutate-player-save.js';
import { breedingResultKey, type SealedPetBreedingResult } from './_breeding.js';
import { petBreedingRequirementsComplete, settlePetBreedingSession, type PetBreedingSession } from './_breeding-requirements.js';
import { canonicalPetTemplate, createOwnedPet, migrateCharacterOwnedPets, rollBredOwnedPetTrait } from './_owned-pet.js';
import { getPetFromSanctuary, prepareSanctuaryDeposit } from './_sanctuary.js';

type HatchDestination = 'roster' | 'sanctuary';
type HatchReceipt = { sessionId: string; petId: string; destination?: HatchDestination; revealPending?: boolean; revealedAt?: number };
type HatchResult =
    | { ok: true; character: Record<string, unknown>; pet: Record<string, unknown>; destination: HatchDestination; version: number; replayed: boolean; sealedKey?: string }
    | { ok: false; status: number; error: string };

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const sessionId = String(body.sessionId ?? '').slice(0, 80);
        if (!playerName || !/^breed-[a-f0-9]{32}$/.test(sessionId)) return res.status(400).json({ error: 'invalid-hatch-request' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only hatch your own egg.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-breeding-hatch', 12, 60_000, identity.name))) return;
        const now = Date.now();
        const result = await withKvLock<HatchResult>(`save:${playerName}`, async () => {
            const record = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const stored = record?.character as Record<string, unknown> | undefined;
            if (!record || !stored) return { ok: false, status: 404, error: 'player-save-not-found' };
            // The idle recovery earned since the last save settles first, and the
            // hatch write carries the cursor, as mutatePlayerSave does.
            const recovery = await settleIdleRecovery(kv, playerName, record);
            const migrated = migrateCharacterOwnedPets(playerName, recovery.character);
            const settled = settlePetBreedingSession(migrated.character, now);
            const character = settled.character;
            const hatchReceipts = Array.isArray(character.petBreedingHatchReceipts)
                ? (character.petBreedingHatchReceipts as unknown[]).filter((entry): entry is HatchReceipt => Boolean(entry && typeof entry === 'object' && typeof (entry as HatchReceipt).sessionId === 'string')).slice(-32)
                : [];
            const prior = hatchReceipts.find((receipt) => receipt.sessionId === sessionId);
            if (prior) {
                const pet = (Array.isArray(character.pets) ? character.pets as Array<Record<string, unknown>> : []).find((entry) => String(entry.id ?? '') === prior.petId);
                const sanctuaryPet = pet ? null : await getPetFromSanctuary(playerName, prior.petId);
                const child = pet ?? sanctuaryPet?.pet;
                if (child) {
                    if (body.acknowledgeReveal === true && prior.revealPending) {
                        const acknowledged = { ...character, petBreedingHatchReceipts: hatchReceipts.map(receipt => receipt === prior
                            ? { ...receipt, revealPending: false, revealedAt: now } : receipt) };
                        const written = await writeVersionedPlayerSave(`save:${playerName}`, record, acknowledged, {}, {
                            regenAt: carriedRegenCursor(recovery.character, acknowledged, recovery.regen),
                        });
                        return { ok: true, character: acknowledged, pet: child, destination: pet ? 'roster' : 'sanctuary', version: written._saveVersion, replayed: true };
                    }
                    return { ok: true, character, pet: child, destination: pet ? 'roster' : 'sanctuary', version: Number(record._saveVersion ?? 0), replayed: true };
                }
            }
            const session = character.petBreeding as PetBreedingSession | null | undefined;
            if (!session || session.sessionId !== sessionId) return { ok: false, status: 404, error: 'breeding-session-not-found' };
            if (session.state !== 'egg') return { ok: false, status: 409, error: 'egg-not-ready' };
            if (!petBreedingRequirementsComplete(session)) return { ok: false, status: 409, error: 'hatch-requirements-incomplete' };
            if (await kv.get(`battle-lock:${playerName}`)) return { ok: false, status: 409, error: 'hatch-deferred-active-battle' };
            const pets = Array.isArray(character.pets) ? character.pets as Array<Record<string, unknown>> : [];
            const sealedKey = breedingResultKey(playerName, sessionId);
            const sealed = await kv.get<SealedPetBreedingResult>(sealedKey);
            if (!sealed || sealed.sessionId !== sessionId || sealed.playerName !== playerName) return { ok: false, status: 409, error: 'sealed-breeding-result-missing' };
            if (sealed.eggProduced === false) return { ok: false, status: 409, error: 'pairing-produced-no-egg' };
            const generation = Math.max(sealed.parentGenerations[0], sealed.parentGenerations[1]) + 1;
            const childTemplate = canonicalPetTemplate(sealed.resultTemplateId);
            if (!childTemplate) return { ok: false, status: 409, error: 'sealed-breeding-template-missing' };
            // New eggs seal the trait at breeding start alongside species and
            // palette. The fallback keeps already-running pre-apex sessions valid.
            const trait = sealed.trait ?? rollBredOwnedPetTrait(childTemplate.rarity);
            const createdChild = createOwnedPet(sealed.resultTemplateId, {
                origin: 'bred',
                instanceId: `${sealed.resultTemplateId}:${sessionId}`,
                existingIds: pets.map((pet) => String(pet.id ?? '')),
                generation,
                parentInstanceIds: sealed.parentIds,
                parentTemplateIds: sealed.parentTemplateIds,
                hatchedAt: now,
                breedingSessionId: sessionId,
                trait,
                ...(sealed.chromatic ? { paletteVariantId: sealed.paletteVariantId } : {}),
            });
            const destination: HatchDestination = 'sanctuary';
            const deposit = await prepareSanctuaryDeposit(playerName, createdChild, 'bred', now);
            const child = deposit.item.pet;
            const receipts = Array.isArray(character.petBreedingReceipts)
                ? (character.petBreedingReceipts as unknown[]).filter((entry): entry is string => typeof entry === 'string').slice(-63)
                : [];
            const nextCharacter = {
                ...character,
                pets,
                petBreeding: null,
                petBreedingReceipts: [...receipts, `hatch:${sessionId}`],
                petBreedingHatchReceipts: [...hatchReceipts, { sessionId, petId: String(child.id), destination, revealPending: true }].slice(-32),
                petBreedingProgressReceipts: undefined,
            };
            const written = await writeVersionedPlayerSave(`save:${playerName}`, record, nextCharacter, {}, {
                atomicProof: deposit.atomicProof,
                regenAt: carriedRegenCursor(recovery.character, nextCharacter, recovery.regen),
            });
            return { ok: true, character: nextCharacter, pet: child, destination, version: written._saveVersion, replayed: false, sealedKey };
        }, { failClosed: true });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        if (result.sealedKey) await kv.del(result.sealedKey).catch((error) => console.error('[pet/breeding/hatch] sealed cleanup', safeLogValue(error)));
        // Bred pets are the other way a scarce companion enters the world, and
        // the one whose odds are tunable — so it matters that it is counted
        // separately from a wild befriend via the source. A replay is the same
        // child handed back and must not move the tally.
        if (!result.replayed) {
            void recordBetaMetric({
                event: 'pet.acquired',
                playerName,
                source: `breeding:${result.destination}`,
                rareGrants: betaRareGrantTally('pet', [(result.pet as { rarity?: unknown })?.rarity]),
            });
        }
        return res.status(200).json({ ok: true, replayed: result.replayed, destination: result.destination, pet: result.pet, character: result.character, _saveVersion: result.version });
    } catch (error) {
        console.error('[pet/breeding/hatch]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
