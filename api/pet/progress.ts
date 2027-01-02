import { safeLogValue } from '../_safe-log.js';
import { recordFirstContractActivity } from '../../shared/first-contract.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { hasStaffImpersonationName, isCleanPlayerName, isCleanText } from '../_text-moderation.js';
import { getActiveSilence, silenceRefusal } from '../admin/moderation.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { masteryBonus, masteryHasCapstone } from '../_profession-mastery.js';
import { applyPetSummonCost, gainServerPetXp, PET_FEED_XP, PET_TRAINING_DURATIONS, PET_TRAINING_FOCI, petTrainingUpgradeBonusPct, removePetItem, settleFinishedTraining } from './_progress.js';
import { PET_DUST_BOOST_PCT, petTrainingDustBoost } from './_dust-boost.js';
import { grantPetHappiness, petFreeInteraction, settlePetHappiness } from './_happiness.js';
import {
    PET_HAPPINESS_DAILY_PET_BUDGET,
    clampHappiness,
    petHappinessTrainingMult,
} from '../../shared/pet-happiness.js';
import { recordPetBreedingProgress, type PetBreedingProgressEvent } from './_breeding-requirements.js';
import { flushPendingTrainingMissions, petTrainingMissionReceipt, recordPendingTrainingMission } from './_training-mission.js';
import { activeBreedingParentIds, petBusyMessage, petBusyReason } from './_pet-busy.js';
import { kv } from '../_storage.js';
import { recordEconomyTxn } from '../_economy.js';
import { moraleForCharacter, applyMoraleToGain } from '../_war-morale.js';
import { activeCarriedPetIds, activeTrainingPetIds, PET_TRAINING_CAP } from '../_entitlements.js';
import { homeTrainingBusy } from '../../shared/residence.js';
import { liveHomeCharacter } from '../village/_home-visit.js';
import { applyGrowthAllocation, resetGrowthAllocation } from './_growth.js';
import { PET_PVE_DURABILITY, petSlotAcceptsItem } from '../_pet-sim/pet-config.js';
import { prepareSanctuaryWithdrawal } from './_sanctuary.js';
import { companionReserved, petSlotChanged, returnPetConsumable, sealedFightOwesConsumable } from './_pet-equipment.js';
import { createHash } from 'node:crypto';
import { claimTimedBenefit } from '../save/_timed-claim.js';
import { isPlayerSaveVersionConflict, SAVE_VERSION_CONFLICT_REPLY } from '../save/_projected-write.js';
import { sameTacticsBuild, validateTacticsBuild } from '../../shared/pet-tactics-build.js';
import { ownedTacticsSpeciesId } from '../../shared/pet-tactics-roster.js';
import { isPetFood, petFoodAllowance } from '../../shared/pet-food.js';
import { normalizePetGrowth } from './_growth.js';
import { appendSettlementReceipt, inspectSettlementReceipt, parseSettlementRequestId } from '../_settlement-receipts.js';

function defensePetIds(defense: unknown): string[] {
    if (!defense || typeof defense !== 'object') return [];
    const pets = (defense as { pets?: unknown }).pets;
    return Array.isArray(pets)
        ? pets.map((entry) => String((entry as Record<string, unknown>)?.id ?? '')).filter(Boolean)
        : [];
}

/*
 * Pet Tamer capstone "Prodigy": once per day, a pet training session finishes
 * instantly with doubled XP. Opt-in per session (start-training with
 * `prodigy: true`) so the player picks which session gets it. The day is UTC.
 * Usage is a dated key outside the save — the same shape as the other
 * per-period counters — so no client autosave can reset it. The key is
 * spent with the session under the save lock.
 */
const PRODIGY_ID = 'prodigy';
/** The Fate Shard fee for renaming a companion (unchanged by the 2026-10 rebalance). */
const PET_NICKNAME_FATE_SHARDS = 10;
const PRODIGY_KEY_TTL_SEC = 2 * 24 * 60 * 60;
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);
const nextUtcMidnight = (now: number) => Date.parse(`${utcDay(now)}T00:00:00.000Z`) + 24 * 60 * 60 * 1000;
export const prodigyKey = (playerName: string, now: number) => `prodigy-training:${playerName}:${utcDay(now)}`;

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req); if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method === 'GET') return prodigyStatus(req, res);
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const petId = String(body.petId ?? '').slice(0, 64);
        // A separate action also fails closed during a rolling deployment. An older
        // server rejects the unfamiliar action instead of treating a check as a sale.
        const checkingReceipt = body.action === 'check-receipt';
        const action = String((checkingReceipt ? body.forAction : body.action) ?? '');
        if (!playerName || !petId) return res.status(400).json({ error: 'Invalid player or pet.' });
        const identity = await authedPlayerOrAdmin(req, playerName); if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only update your own pet.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-progress', 30, 60_000, identity.name))) return;
        // A nickname is free text other players read (battle logs, showdowns,
        // Exchange listings), so a silenced player cannot author one, exactly
        // as with a custom title (player/profile-title.ts).
        if (!identity.admin && action === 'nickname') {
            const sil = await getActiveSilence(identity.name);
            if (sil) return res.status(403).json(silenceRefusal(sil));
        }
        const trainingAction = action === 'start-training' || action === 'complete-training';
        // Set by the settle's afterCommit: the session this call settled, and the
        // mission-event list it stored (null if listing it failed).
        let settledTrainingMission: Parameters<typeof recordPendingTrainingMission>[1] | null = null;
        let listedTrainingMissions: Awaited<ReturnType<typeof recordPendingTrainingMission>> = null;
        const result = await mutatePlayerSave<{ action: string; pet: Record<string, unknown> | null; settledTraining?: string | null; requestId?: string | null; replayed?: boolean; gearBroke?: boolean; consumableSpent?: string | null }>(playerName, async ({ character, saveKey, record }) => {
            // Date the food allowance after acquiring the lock: a request
            // queued across midnight must never write yesterday over today.
            const now = Date.now();
            const pets = Array.isArray(character.pets) ? character.pets as Array<Record<string, unknown>> : [];
            const index = pets.findIndex((pet) => String(pet?.id ?? '') === petId); if (index < 0) return { ok: false as const, status: 404, error: 'Pet not found.' };
            // Settle the pending bond decay BEFORE anything reads happiness. We
            // hold the save mutation lock here, so this is the authoritative
            // tick even if the owner has not re-read their save since the UTC
            // rollover — no pet action can bank a missed day.
            const pet = normalizePetGrowth(settlePetHappiness(pets[index], now).pet);
            const foodAction = action === 'feed' || action === 'care-feed';
            const charge = foodAction || action === 'nickname';
            const requestId = charge && body.requestId !== undefined ? parseSettlementRequestId(body.requestId) : null;
            if (checkingReceipt && !requestId) {
                return { ok: false as const, status: 400, error: 'Invalid companion receipt lookup.' };
            }
            if (charge && body.requestId !== undefined && !requestId) {
                return { ok: false as const, status: 400, error: 'Invalid companion request ID.' };
            }
            // Preserve earlier food receipts. Avoid keeping old nicknames in the receipt list.
            const nickname = action === 'nickname' ? String(body.nickname ?? '').trim().slice(0, 24) : '';
            const fingerprint = action === 'nickname'
                ? `pet-nickname:${petId}:${createHash('sha256').update(nickname).digest('hex')}`
                : `pet-${action}:${petId}:${String(body.itemId ?? '')}`;
            const receipt = requestId ? inspectSettlementReceipt(character, requestId, fingerprint) : null;
            if (receipt?.status === 'replay') {
                return { ok: true as const, character, value: { action, pet, requestId, replayed: true }, write: false as const };
            }
            if (receipt && receipt.status !== 'fresh') {
                return { ok: false as const, status: 409, error: 'Companion receipt conflict. Refresh your companion before trying again.' };
            }
            // A lookup may outlive the saved receipt. It must never become a new purchase.
            if (checkingReceipt) {
                return { ok: false as const, status: 409, error: 'No recent receipt found. Check your companion and balance before ordering again.' };
            }
            let nextCharacter = character; let nextPet = pet;
            if (activeBreedingParentIds(character, now).has(petId)) {
                return { ok: false as const, status: 409, error: 'This pet is in the Shinobi Hatchery until the timer completes.' };
            }
            // Set when this call paid out a finished training session (either the
            // explicit collect, or the start-training self-heal below). Drives the
            // Pet Tamer "trained a pet" mission credit + the client notice.
            let settledTraining: string | null = null;
            let useProdigy = false;
            if (action === 'start-training') {
                if (homeTrainingBusy(await liveHomeCharacter(playerName, character), 'pet', petId, now)) return { ok: false as const, status: 409, error: 'This companion is practicing at Home.' };
                if (!activeTrainingPetIds(character, pets).includes(petId)) {
                    return { ok: false as const, status: 409, error: 'Only companions in your active five-pet squad can train.' };
                }
                const durationMs = Math.floor(Number(body.durationMs)); const focus = String(body.focus ?? '');
                if (!PET_TRAINING_DURATIONS.has(durationMs) || !PET_TRAINING_FOCI.has(focus)) return { ok: false as const, status: 400, error: 'Invalid training plan.' };
                // An unclaimed expedition keeps its own collect flow (report-pet-event)
                // and a sealed reward token, so it still blocks a fresh training.
                if (pet.expedition) return { ok: false as const, status: 409, error: 'Pet is already busy.' };
                // Self-heal an ORPHANED finished training. The client only offers
                // "Collect" when ITS copy of pet.training is set; a dropped
                // start-training response, a concurrent local-state overwrite, or a
                // stale cached read can leave the client showing the idle "Start"
                // form while the server still holds a finished, unclaimed session —
                // which used to trap the pet forever (start was hard-blocked and no
                // Collect button was ever shown, and at max level the Start control
                // is disabled entirely). Settle it here instead, exactly as if the
                // player had clicked Collect first, then continue. A still-RUNNING
                // session is left untouched and still blocks — that's a valid lease.
                const settle = settleFinishedTraining(pet, now);
                if (pet.training && settle.settledFocus === null) return { ok: false as const, status: 409, error: 'Collect the previous training before starting another.' };
                settledTraining = settle.settledFocus;
                const workingPet = settle.pet;
                if (Number(workingPet.level) >= Number(workingPet.maxLevel)) {
                    // A genuinely maxed pet with nothing pending can't train. But if
                    // settling the finished session just carried it to max level,
                    // PERSIST that settle (which unsticks the pet) rather than
                    // erroring — an error would roll the settle back and re-trap it.
                    if (settle.settledFocus === null) return { ok: false as const, status: 409, error: 'Pet is fully trained.' };
                    nextPet = workingPet;
                } else {
                    const otherTraining = pets.filter((entry) => String(entry.id ?? '') !== petId && Boolean(entry.training)).length;
                    if (otherTraining >= PET_TRAINING_CAP) return { ok: false as const, status: 409, error: 'All five active training slots are occupied.' };
                    const rank = Math.max(0, Math.min(10, Number(character.professionRank) || 0));
                    const speedPct = character.profession === 'petTamer' ? Math.min(50, 10 + rank + masteryBonus(character.profession, character.masterySpec, 'petTrainTimePct')) : 0;
                    const effectiveMs = Math.max(60_000, Math.floor(durationMs * Math.max(0.5, 1 - speedPct / 100)));
                    const baseXp = PET_TRAINING_DURATIONS.get(durationMs)!;
                    // Happiness ladder: 1.15 content / 1.05 steady+restless / 1
                    // unhappy — unchanged from before — plus a 0.85 malus once a
                    // pet is neglected (shared/pet-happiness.ts).
                    const mult = (workingPet.trait === 'Loyal' ? 1.5 : 1) * petHappinessTrainingMult(clampHappiness(workingPet.happiness));
                    const masteryXp = character.profession === 'petTamer' ? masteryBonus(character.profession, character.masterySpec, 'petTrainXpPct') : 0;
                    const trainingXpBonus = masteryXp + petTrainingUpgradeBonusPct(character);
                    // Village war MORALE at the SEAL. Pet training is server-settled,
                    // so the client-side multiplier this used to rely on had no seam
                    // to act on and the whole XP half of both morale windows was inert.
                    const petMorale = await moraleForCharacter(character, now);
                    const sealedXp = applyMoraleToGain(
                        Math.max(15, Math.round(baseXp * mult * (1 + trainingXpBonus / 100))),
                        petMorale.xpMult,
                    );
                    if (body.prodigy === true) {
                        // Pet Tamer "Prodigy" capstone: once per UTC day, this session
                        // is sealed already finished with doubled XP.
                        if (character.profession !== 'petTamer' || !masteryHasCapstone(character.profession, character.masterySpec, PRODIGY_ID)) {
                            return { ok: false as const, status: 403, error: 'Instant training needs the Prodigy mastery capstone.' };
                        }
                        useProdigy = true;
                        nextPet = { ...workingPet, training: { type: focus, startedAt: now, endsAt: now, durationMs, sealedXp: sealedXp * 2, prodigy: true } };
                    } else {
                        let runMs = effectiveMs;
                        if (body.dustBoost === true) {
                            // Aura Dust sink (owner ruling 2026-11-29, audit E4): 200 dust
                            // makes this run 25% shorter, at most 3 runs a UTC day. Time,
                            // never XP or power; the dust and the day's count land in the
                            // same save write as the training.
                            const boost = petTrainingDustBoost(character, now);
                            if (!boost.ok) return { ok: false as const, status: 409, error: boost.error };
                            runMs = Math.max(60_000, Math.floor(effectiveMs * (1 - PET_DUST_BOOST_PCT / 100)));
                            nextCharacter = { ...nextCharacter, ...boost.fields };
                        }
                        nextPet = { ...workingPet, training: { type: focus, startedAt: now, endsAt: now + runMs, durationMs, sealedXp } };
                    }
                }
            } else if (action === 'complete-training') {
                // Same settle as the start-training self-heal — one implementation,
                // so the reward is identical whether the player clicks Collect or
                // the server heals an orphaned session.
                const settle = settleFinishedTraining(pet, now);
                if (settle.settledFocus === null) return { ok: false as const, status: 409, error: 'Training is not complete.' };
                settledTraining = settle.settledFocus;
                nextPet = settle.pet;
            } else if (action === 'allocate-growth') {
                const allocation = applyGrowthAllocation(pet, body.allocation);
                if (!allocation.ok) return { ok: false as const, status: 400, error: allocation.error };
                nextPet = allocation.pet;
            } else if (action === 'reset-growth') {
                if (pet.training || pet.expedition) return { ok: false as const, status: 409, error: 'Collect this companion before changing its build.' };
                if (await kv.get(`battle-lock:${playerName}`)) return { ok: false as const, status: 409, error: 'Finish or resume your active battle before changing this build.' };
                nextPet = resetGrowthAllocation(pet);
            } else if (action === 'feed') {
                const itemId = String(body.itemId ?? ''); const xp = PET_FEED_XP[itemId]; if (!isPetFood(itemId)) return { ok: false as const, status: 400, error: 'Invalid pet food.' };
                const allowance = petFoodAllowance(pet, now);
                if (Number(pet.level) >= Number(pet.maxLevel)) return { ok: false as const, status: 409, error: 'This companion is at max level. Food gives no XP; use happiness care instead.' };
                if (xp > allowance.remaining) return { ok: false as const, status: 409, error: `Only ${allowance.remaining} food XP remains for this pet today. The shared 2,000 XP allowance resets at midnight UTC. No food was consumed. Use happiness care for no XP.` };
                const afterItem = removePetItem(character, itemId); if (!afterItem) return { ok: false as const, status: 409, error: 'Pet food not owned.' };
                nextCharacter = afterItem;
                nextPet = gainServerPetXp({ ...pet, foodXpDay: allowance.day, foodXpUsed: allowance.used + xp }, xp);
                // Treats cost an item, so their +10 is NOT rationed by the daily
                // free-petting budget.
                nextPet = grantPetHappiness(nextPet, 10, now);
            } else if (action === 'care-feed') {
                if (body.itemId !== 'pet-treat') return { ok: false as const, status: 400, error: 'Happiness-only care uses ordinary Treats only. Premium food is reserved for XP feeding.' };
                if (clampHappiness(pet.happiness) >= 100) return { ok: false as const, status: 409, error: 'Happiness is already full. No Treat was consumed.' };
                const afterItem = removePetItem(character, 'pet-treat');
                if (!afterItem) return { ok: false as const, status: 409, error: 'An ordinary Treat is required for happiness care.' };
                nextCharacter = afterItem;
                nextPet = grantPetHappiness(pet, 10, now);
            } else if (action === 'pet') {
                // The free interaction IS rationed: without a cap, one click
                // would undo a decay tick that cost nothing to avoid, and the
                // whole upkeep loop would be decorative. See shared/pet-happiness.ts.
                const petted = petFreeInteraction(pet, now);
                if (!petted) {
                    return {
                        ok: false as const,
                        status: 409,
                        error: `${String(pet.nickname ?? '').trim() || String(pet.name ?? '').trim() || 'This companion'} has had all the attention it can take today. Free petting gives up to +${PET_HAPPINESS_DAILY_PET_BUDGET}% a day and refills at the daily reset. Treats and bond training still raise its happiness.`,
                    };
                }
                nextPet = petted;
            } else if (action === 'nickname') {
                if (!nickname) return { ok: false as const, status: 400, error: 'Nickname required.' };
                // The save sanitizer treats `nickname` as server-owned, so this is
                // the only gate: the same language filter and staff-name check as a
                // player name (a symbol-only nickname has nothing for the name scan).
                if (!isCleanText(nickname) || (/[a-z0-9]/i.test(nickname) && !isCleanPlayerName(nickname)) || hasStaffImpersonationName(nickname)) return { ok: false as const, status: 400, error: 'That nickname is not allowed.' };
                if (pet.nickname === nickname) return { ok: false as const, status: 409, error: 'This companion already has that nickname. No Fate Shards were spent.' };
                const shards = Math.max(0, Number(character.fateShards) || 0); if (shards < PET_NICKNAME_FATE_SHARDS) return { ok: false as const, status: 409, error: `Need ${PET_NICKNAME_FATE_SHARDS} Fate Shards.` };
                nextCharacter = { ...character, fateShards: shards - PET_NICKNAME_FATE_SHARDS }; nextPet = { ...pet, nickname };
            } else if (action === 'equip') {
                const slot = String(body.slot ?? '');
                if (!['collar', 'pvp', 'pve', 'consumable'].includes(slot)) return { ok: false as const, status: 400, error: 'Invalid pet equipment slot.' };
                if (body.itemId != null && (typeof body.itemId !== 'string' || body.itemId.length > 80)) {
                    return { ok: false as const, status: 400, error: 'Invalid pet equipment.' };
                }
                const itemId = typeof body.itemId === 'string' && body.itemId ? body.itemId : undefined;
                const loadout = { ...(pet.loadout && typeof pet.loadout === 'object' ? pet.loadout as Record<string, unknown> : {}) };
                const current = typeof loadout[slot] === 'string' ? String(loadout[slot]) : undefined;
                // A retry after success must not spend another copy, repair worn
                // gear or advance the save when the slot is already empty.
                if (itemId === current) {
                    return { ok: true as const, character, value: { action, pet, settledTraining: null }, write: false as const };
                }
                if (petSlotChanged(pet, slot, body)) {
                    return { ok: false as const, status: 409, error: 'Equipment changed. Refresh your companion before changing it again.' };
                }
                if (await companionReserved(playerName, petId, slot)
                    || (slot === 'consumable' && await sealedFightOwesConsumable(playerName, petId))) {
                    return { ok: false as const, status: 409, error: 'Finish the current battle before changing this companion’s equipment.' };
                }
                if (itemId) {
                    // Each slot takes only its own kind (shared pet-config table). Any
                    // owned item used to fit any slot, and the PvE summon healed 25%
                    // for whatever sat in the Consumable slot, a Treat included.
                    if (!petSlotAcceptsItem(slot, itemId)) return { ok: false as const, status: 400, error: 'That item does not fit this pet equipment slot.' };
                    const owned = removePetItem(character, itemId);
                    if (!owned) return { ok: false as const, status: 409, error: 'Pet equipment is not owned.' };
                    if (slot === 'pve' || slot === 'consumable') nextCharacter = owned;
                }
                if (slot === 'consumable') nextCharacter = returnPetConsumable(nextCharacter, pet);
                if (itemId) loadout[slot] = itemId; else delete loadout[slot];
                if (slot === 'pve') { if (itemId) loadout.pveDurability = PET_PVE_DURABILITY; else delete loadout.pveDurability; }
                nextPet = { ...pet, loadout };
            } else if (action === 'ranked-build') {
                let build;
                try { build = validateTacticsBuild(body.build); }
                catch (error) { return { ok: false as const, status: 400, error: error instanceof Error ? error.message : 'Invalid ranked loadout.' }; }
                if (build.speciesId !== ownedTacticsSpeciesId(pet) || (build.ownedPetId && build.ownedPetId !== petId)) {
                    return { ok: false as const, status: 400, error: 'Choose techniques for this pet’s current species.' };
                }
                // This is a preference for future matches. Queued and live teams
                // retain their sealed moves, even when the owner saves a new kit.
                const rankedBuild = { ...build, ownedPetId: petId };
                if (sameTacticsBuild(pet.rankedBuild, rankedBuild)) {
                    return { ok: true as const, character, value: { action, pet, settledTraining: null }, write: false as const };
                }
                nextPet = { ...pet, rankedBuild };
            } else if (action === 'summon-spend') {
                // Cost of summoning the pet into a CLIENT-RUN PvE fight (Arena /
                // story boss): one point of PVE-gear durability, the gear itself
                // once it is spent, and the battle consumable. The client used to
                // apply this to character.pets directly, but `loadout` is a
                // server-owned pet field (PET_IDENTITY_FIELDS in api/save/[name].ts),
                // so the save discarded it — PVE gear never actually wore out and
                // the consumable was never actually spent. The arithmetic lives
                // here so the ledger matches what the battle log claims.
                //
                // No sealed token: this only ever DESTROYS the caller's own
                // resources, so a replay costs the attacker, not the game. The
                // route's rate limit bounds it.
                const spend = applyPetSummonCost(pet);
                nextPet = spend.pet;
                const nextPetsSpend = pets.map((entry, i) => i === index ? nextPet : entry);
                return {
                    ok: true as const,
                    character: { ...nextCharacter, pets: nextPetsSpend },
                    value: { action, pet: nextPet, gearBroke: spend.gearBroke, consumableSpent: spend.consumableSpent },
                };
            } else if (action === 'release') {
                // Only the Warfront defense is a live assignment; the retired Colosseum
                // ladder's old defense docs can never be replaced (see sanctuary-transfer).
                const [activeBattle, tacticalDefense] = await Promise.all([
                    kv.get(`battle-lock:${playerName}`),
                    kv.get(`petladder:tactical:def:${playerName}`),
                ]);
                if (activeBattle) return { ok: false as const, status: 409, error: 'Finish or resume your active battle before releasing a companion.' };
                if (petSlotChanged(pet, 'pve', body)) {
                    return { ok: false as const, status: 409, error: 'Summon gear changed. Refresh your companion before releasing it.' };
                }
                if (await sealedFightOwesConsumable(playerName, petId) || await companionReserved(playerName, petId)) {
                    return { ok: false as const, status: 409, error: 'Finish the pet battle before releasing this companion.' };
                }
                const releaseBusy = petBusyReason(await liveHomeCharacter(playerName, character), pet, now, {
                    includeActive: false,
                    includeReserve: false,
                    assignmentIds: defensePetIds(tacticalDefense),
                });
                if (releaseBusy) return { ok: false as const, status: 409, error: petBusyMessage(releaseBusy).replace('before breeding', 'before releasing it') };
                const remaining = pets.filter((_, i) => i !== index);
                const activePetId = character.activePetId === petId ? remaining[0]?.id : character.activePetId;
                const activePetId2v2 = character.activePetId2v2 === petId ? undefined : character.activePetId2v2;
                // An interrupted older deposit may have left a second copy. Only
                // the carried pet owns the current item. Retire both together.
                const duplicate = await prepareSanctuaryWithdrawal(playerName, petId);
                const released = returnPetConsumable(character, pet);
                return { ok: true as const, character: { ...released, pets: remaining, activePetId, activePetId2v2 },
                    value: { action, pet: null }, atomicProof: duplicate?.atomicProof };
            } else if (action === 'set-active' || action === 'set-partner') {
                // The Active pick and the 2v2 Partner lead activeTrainingPetIds, so
                // they decide which five companions may train. They settle here,
                // under the same lock start-training reads, instead of riding the
                // debounced autosave: a Start Training pressed right after "Set as
                // Active" used to reach the server first and be refused, and any pet
                // reply that landed in that window carried the old role back to the
                // client, silently undoing the pick.
                if (!activeCarriedPetIds(character, pets).includes(petId)) {
                    return { ok: false as const, status: 409, error: 'Move this preserved companion into your carried roster through the Sanctuary before assigning it a role.' };
                }
                const field = action === 'set-active' ? 'activePetId' : 'activePetId2v2';
                // Partner is an explicit assign/clear, never a toggle, so a retried
                // request cannot flip the choice back.
                const assign = action === 'set-active' || body.assign !== false;
                const nextRole = assign ? petId : (character[field] === petId ? undefined : character[field]);
                if (character[field] === nextRole) return { ok: true as const, character, value: { action, pet: null }, write: false as const };
                return { ok: true as const, character: { ...character, [field]: nextRole }, value: { action, pet: null } };
            } else return { ok: false as const, status: 400, error: 'Invalid pet action.' };
            const nextPets = pets.map((entry, i) => i === index ? nextPet : entry);
            let finalizedCharacter: Record<string, unknown> = { ...nextCharacter, pets: nextPets };
            let breedingEvent: PetBreedingProgressEvent | null = null;
            if (settledTraining) {
                breedingEvent = { kind: 'training', receipt: `training:${petId}:${String((pet.training as Record<string, unknown> | undefined)?.endsAt ?? now)}` };
            } else if (action === 'feed' || action === 'care-feed') {
                breedingEvent = { kind: 'feed' };
            } else if (action === 'pet') {
                breedingEvent = { kind: 'pet-interaction', petElement: String(pet.element ?? '') };
            }
            if (breedingEvent) finalizedCharacter = recordPetBreedingProgress(finalizedCharacter, breedingEvent, now).character;
            if (action === 'pet' || action === 'feed' || action === 'care-feed') finalizedCharacter = recordFirstContractActivity(finalizedCharacter, 'companion', { kind: 'companion-care' }, now);
            if (requestId && receipt?.status === 'fresh') {
                finalizedCharacter = appendSettlementReceipt(finalizedCharacter, receipt.receipts, {
                    requestId, fingerprint, settledAt: now,
                    value: foodAction ? { kind: 'pet-feed', petId, itemId: String(body.itemId) } : { kind: 'pet-nickname', petId },
                });
            }
            // A settled training earns Pet Tamer "trained a pet" credit whether it
            // was collected explicitly OR healed during a start-training attempt.
            // The event is listed the moment the settle commits, before it is
            // reported, so a report that fails is made good by the next training
            // action (api/pet/_training-mission.ts).
            const trainingMission = settledTraining && character.profession === 'petTamer'
                ? { receiptId: petTrainingMissionReceipt(petId, pet.training as Record<string, unknown>), settledAt: now }
                : null;
            const claim = useProdigy
                ? await claimTimedBenefit({ saveKey, record }, prodigyKey(playerName, now), PRODIGY_KEY_TTL_SEC)
                : {};
            if (!claim) {
                // A lost reply can leave the original session ready to collect.
                const pending = (pet.training as Record<string, unknown> | undefined)?.prodigy === true;
                return { ok: false as const, status: 409, error: pending
                    ? 'Prodigy is already used today. This companion\'s instant session is ready to collect.'
                    : 'Prodigy is already used today. It returns at midnight UTC.' };
            }
            return {
                ok: true as const,
                ...claim,
                character: finalizedCharacter,
                value: { action, pet: nextPet, settledTraining, ...(requestId ? { requestId, replayed: false } : {}) },
                ...(trainingMission ? {
                    afterCommit: async () => {
                        settledTrainingMission = trainingMission;
                        listedTrainingMissions = await recordPendingTrainingMission(playerName, trainingMission);
                    },
                } : {}),
            };
        });
        if (!result.ok) {
            // A retried collect lands here once its first attempt settled the
            // session ("Training is not complete."); report what that left owed.
            if (trainingAction) await flushPendingTrainingMissions(playerName);
            return res.status(result.status).json({ error: result.error });
        }
        // Economy telemetry (I-19): the committed 10-Fate-Shard rename fee,
        // keyed on the save version that charged it.
        if (result.value.action === 'nickname' && !result.value.replayed) {
            void recordEconomyTxn({ txnId: `pet-nickname:${petId}:${result._saveVersion}`, player: playerName, currency: 'fateShards', delta: -PET_NICKNAME_FATE_SHARDS, source: 'pet.nickname.fee', balanceAfter: Number(result.character.fateShards ?? 0) });
        }
        // Report the session this call settled and any an earlier training
        // action left owed. A report that fails stays owed for the next one; it
        // no longer fails a collect whose session has already settled.
        const missions = trainingAction && result.character.profession === 'petTamer'
            ? await flushPendingTrainingMissions(playerName, {
                character: result.character,
                stored: listedTrainingMissions,
                settled: settledTrainingMission,
            })
            : { missionsCompleted: [], reported: false };
        // A report pays the profession XP its completions earned in a later save
        // write, so answer with that save. The version this call committed is
        // already stale, and a client that has seen the newer one refuses the
        // reply as an older update.
        const settledRecord = missions.reported ? await kv.get<Record<string, unknown>>(`save:${playerName}`).catch(() => null) : null;
        const settledCharacter = settledRecord?.character as Record<string, unknown> | undefined;
        return res.status(200).json({
            ok: true,
            ...result.value,
            character: settledCharacter ?? result.character,
            missionsCompleted: missions.missionsCompleted,
            _saveVersion: settledCharacter ? Number(settledRecord?._saveVersion ?? result._saveVersion) : result._saveVersion,
        });
    } catch (error) {
        if (isPlayerSaveVersionConflict(error)) return res.status(409).json(SAVE_VERSION_CONFLICT_REPLY);
        console.error('[pet/progress]', safeLogValue(error)); return res.status(500).json({ error: 'Internal server error.' });
    }
}

/** GET ?playerName= — is today's Prodigy instant training still available? */
async function prodigyStatus(req: VercelRequest, res: VercelResponse) {
    try {
        const playerName = safeName(String(req.query.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Invalid player name.' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your character.' });
        const record = await kv.get<Record<string, unknown>>(`save:${playerName}`);
        const character = (record?.character ?? {}) as Record<string, unknown>;
        const now = Date.now();
        const owned = character.profession === 'petTamer' && masteryHasCapstone(character.profession, character.masterySpec, PRODIGY_ID);
        const used = owned ? Boolean(await kv.get(prodigyKey(playerName, now))) : false;
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({ prodigy: { owned, available: owned && !used, resetsAt: nextUtcMidnight(now) } });
    } catch (error) {
        console.error('[pet/progress status]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
