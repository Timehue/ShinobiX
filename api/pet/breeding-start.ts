import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { safeLogValue } from '../_safe-log.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { withKvLock } from '../_lock.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { petBreedingStartsEnabled } from '../_release-flags.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { carriedRegenCursor, settleIdleRecovery, writeVersionedPlayerSave } from '../save/_mutate-player-save.js';
import { buildSealedBreedingResult, breedingResultKey, deterministicBreedingSessionId, publicPetBreedingSession, type SealedPetBreedingResult } from './_breeding.js';
import { PET_EGG_GAMEPLAY_MS } from '../../shared/pet-incubation.js';
import { settlePetBreedingSession, type PetBreedingSession } from './_breeding-requirements.js';
import { migrateCharacterOwnedPets, PET_BREEDING_RULES_VERSION, traitCordCarries } from './_owned-pet.js';
import { cleanCoastGoods } from '../../shared/coast-broker-catalog.js';
import { petBreedingEligibility } from './_pet-busy.js';
import { liveHomeCharacter } from '../village/_home-visit.js';
import { captureServerProductEvent } from '../_product-analytics.js';
import { activeCarriedPetIds } from '../_entitlements.js';

const REQUEST_ID_RE = /^[A-Za-z0-9_-]{16,96}$/;

type StartResult =
    | { ok: true; character: Record<string, unknown>; version: number; replayed: boolean; eggProduced: boolean }
    | { ok: false; status: number; error: string; message?: string };

function defensePetIds(defense: unknown): string[] {
    if (!defense || typeof defense !== 'object') return [];
    const pets = (defense as { pets?: unknown }).pets;
    return Array.isArray(pets) ? pets.map((pet) => String((pet as Record<string, unknown>)?.id ?? '')).filter(Boolean) : [];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const parent1Id = String(body.parent1Id ?? '').slice(0, 96);
        const parent2Id = String(body.parent2Id ?? '').slice(0, 96);
        const requestId = String(body.requestId ?? '');
        if (!playerName || !parent1Id || !parent2Id || !REQUEST_ID_RE.test(requestId)) return res.status(400).json({ error: 'invalid-breeding-request' });
        const expectedUses: unknown = body.expectedUses;
        if (expectedUses !== undefined && (!Array.isArray(expectedUses) || expectedUses.length !== 2
            || !expectedUses.every(count => Number.isSafeInteger(count) && count > 0))) {
            return res.status(400).json({ error: 'invalid-breeding-request' });
        }
        // A coast Trait Cord (Wild Ascendants good): which parent's ordinary trait the egg takes.
        const traitCord = body.traitCord === 'parent1' || body.traitCord === 'parent2' ? body.traitCord as 'parent1' | 'parent2' : undefined;
        if (body.traitCord !== undefined && body.traitCord !== null && !traitCord) return res.status(400).json({ error: 'invalid-trait-cord' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only use your own Shinobi Hatchery.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-breeding-start', 8, 60_000, identity.name))) return;
        const now = Date.now();
        const result = await withKvLock<StartResult>(`save:${playerName}`, async () => {
            const record = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const stored = record?.character as Record<string, unknown> | undefined;
            if (!record || !stored) return { ok: false, status: 404, error: 'player-save-not-found' };
            // The idle recovery earned since the last save settles first, and the
            // start write carries the cursor, as mutatePlayerSave does.
            const recovery = await settleIdleRecovery(kv, playerName, record);
            const migrated = migrateCharacterOwnedPets(playerName, recovery.character);
            const settled = settlePetBreedingSession(migrated.character, now);
            const character = settled.character;
            const existing = character.petBreeding as PetBreedingSession | null | undefined;
            const sessionId = deterministicBreedingSessionId(playerName, requestId);
            const sealedKey = breedingResultKey(playerName, sessionId);
            const matches = (sealed: SealedPetBreedingResult) => sealed.requestId === requestId
                && sealed.playerName === playerName && sealed.sessionId === sessionId
                && sealed.parentIds?.[0] === parent1Id && sealed.parentIds[1] === parent2Id && sealed.traitCord === traitCord;
            const receipts = Array.isArray(character.petBreedingReceipts)
                ? (character.petBreedingReceipts as unknown[]).filter((entry): entry is string => typeof entry === 'string')
                : [];
            // A confirmed attempt can be retried even after its uses were deducted.
            if (existing?.startRequestId === requestId || receipts.includes(`start:${requestId}`)) {
                const prior = await kv.get<SealedPetBreedingResult>(sealedKey);
                if (prior && !matches(prior)) return { ok: false, status: 409, error: 'breeding-request-conflict' };
                if (prior && (prior.eggProduced === false || existing?.sessionId === sessionId)) {
                    return { ok: true, character, version: Number(record._saveVersion ?? 0), replayed: true, eggProduced: prior.eggProduced !== false };
                }
                return { ok: false, status: 409, error: 'breeding-request-already-completed' };
            }
            if (existing) return { ok: false, status: 409, error: 'breeding-barn-occupied', message: 'An egg is already incubating in Sanctuary.' };
            if (!petBreedingStartsEnabled()) return { ok: false, status: 503, error: 'breeding-starts-disabled' };
            if (parent1Id === parent2Id) return { ok: false, status: 400, error: 'parents-must-be-distinct' };
            const pets = Array.isArray(character.pets) ? character.pets as Array<Record<string, unknown>> : [];
            const parent1 = pets.find((pet) => String(pet.id ?? '') === parent1Id);
            const parent2 = pets.find((pet) => String(pet.id ?? '') === parent2Id);
            if (!parent1 || !parent2) return { ok: false, status: 404, error: 'parent-not-owned' };
            if (Array.isArray(expectedUses) && (expectedUses[0] !== Number(parent1.breedingUsesRemaining)
                || expectedUses[1] !== Number(parent2.breedingUsesRemaining))) {
                return { ok: false, status: 409, error: 'breeding-uses-changed' };
            }
            const carriedIds = new Set(activeCarriedPetIds(character, pets));
            if (!carriedIds.has(parent1Id) || !carriedIds.has(parent2Id)) {
                return { ok: false, status: 409, error: 'pet-preserved-overflow', message: 'Move both parents into your carried roster before breeding.' };
            }
            // Only the Warfront defense is a live assignment; the retired Colosseum
            // ladder's old defense docs can never be replaced (see sanctuary-transfer).
            const [activeBattle, tacticalDefense] = await Promise.all([
                kv.get(`battle-lock:${playerName}`),
                kv.get(`petladder:tactical:def:${playerName}`),
            ]);
            if (activeBattle) {
                return { ok: false, status: 409, error: 'pet-is-in-active-battle', message: 'Finish or resume your active battle before committing companions to breeding.' };
            }
            const assignmentIds = defensePetIds(tacticalDefense);
            // Home practice keeps its live visit outside the save (village/_home-visit.ts).
            const liveCharacter = await liveHomeCharacter(playerName, character);
            const eligible1 = petBreedingEligibility(liveCharacter, parent1, now, { assignmentIds });
            if (!eligible1.ok) return { ok: false, status: 409, error: eligible1.code, message: eligible1.message };
            const eligible2 = petBreedingEligibility(liveCharacter, parent2, now, { assignmentIds });
            if (!eligible2.ok) return { ok: false, status: 409, error: eligible2.code, message: eligible2.message };
            if (eligible1.element !== eligible2.element) return { ok: false, status: 409, error: 'element-mismatch' };
            // Every Trait Cord check happens before the roll, so no refusal can depend on the egg.
            const kept = cleanCoastGoods(character.coastGoods);
            if (traitCord && !kept['trait-cord']) return { ok: false, status: 409, error: 'trait-cord-missing', message: 'You do not have a Trait Cord.' };
            if (traitCord && !traitCordCarries(traitCord === 'parent1' ? parent1 : parent2)) {
                return { ok: false, status: 409, error: 'trait-cord-no-trait', message: 'That parent has no ordinary trait the cord can carry. Guardian passes only to a mythic egg.' };
            }

            const recovered = await kv.get<SealedPetBreedingResult>(sealedKey);
            if (recovered && !matches(recovered)) {
                return { ok: false, status: 409, error: 'breeding-request-conflict' };
            }
            const sealed = recovered ?? buildSealedBreedingResult({ playerName, requestId, parent1, parent2, now, traitCord });
            if (!recovered) await kv.set(sealedKey, sealed);
            const session: PetBreedingSession = {
                sessionId: sealed.sessionId,
                state: 'egg',
                parentIds: [parent1Id, parent2Id],
                parentNames: [String(parent1.nickname || parent1.name || 'Parent 1'), String(parent2.nickname || parent2.name || 'Parent 2')],
                parentElement: eligible1.element,
                startedAt: sealed.createdAt,
                readyAt: sealed.createdAt,
                eggCreatedAt: sealed.createdAt,
                location: 'sanctuary',
                incubationRemainingMs: PET_EGG_GAMEPLAY_MS,
                incubationUpdatedAt: now,
                rulesVersion: PET_BREEDING_RULES_VERSION,
                startRequestId: requestId,
            };
            const nextPets = pets.map((pet) => {
                if (pet !== parent1 && pet !== parent2) return pet;
                return { ...pet, breedingUsesRemaining: Number(pet.breedingUsesRemaining) - 1 };
            });
            const nextCharacter = {
                ...character,
                pets: nextPets,
                petBreeding: sealed.eggProduced === false ? null : session,
                petBreedingReceipts: [...receipts, `start:${requestId}`].slice(-64),
                // One cord, in this same write, only when it set the trait (not when the apex roll won or no egg came).
                // Written as a count, never deleted: the save writer merges object keys.
                ...(sealed.traitCordApplied ? { coastGoods: { ...kept, 'trait-cord': kept['trait-cord']! - 1 } } : {}),
            };
            const written = await writeVersionedPlayerSave(`save:${playerName}`, record, nextCharacter, {}, {
                regenAt: carriedRegenCursor(recovery.character, nextCharacter, recovery.regen),
            });
            return { ok: true, character: nextCharacter, version: written._saveVersion, replayed: Boolean(recovered), eggProduced: sealed.eggProduced !== false };
        }, { failClosed: true });
        if (!result.ok) return res.status(result.status).json({ error: result.error, ...(result.message ? { message: result.message } : {}) });
        if (!result.replayed) captureServerProductEvent('pet_breeding_started', { source: 'breeding_barn' });
        return res.status(200).json({
            ok: true,
            replayed: result.replayed,
            eggProduced: result.eggProduced,
            session: publicPetBreedingSession(result.character.petBreeding as PetBreedingSession),
            character: result.character,
            _saveVersion: result.version,
            serverTime: now,
        });
    } catch (error) {
        console.error('[pet/breeding/start]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
