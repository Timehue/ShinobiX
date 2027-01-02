import type { Character } from "../types/character";
import type { Pet, PetExpedition, PetExpeditionReturnChoice } from "../types/pet";
import { confirmedEconomySave } from "./economy-request-intent";
import { PET_EXPEDITION_ROUTES, PET_EXPEDITION_RISKS, PET_EXPEDITION_PROVISIONS } from "../../../shared/pet-expedition-contract";
import type { PetExpeditionMaterialReward } from "../../../shared/pet-expedition-materials";
import { petXpNeeded } from "./pet-balance";

type ExpeditionReply = {
  ok?: boolean;
  reason?: string;
  error?: string;
  character?: Character;
  _saveVersion?: number;
  dailyCap?: number;
  resetAt?: number;
  replayed?: boolean;
};

export type DepartureReply = ExpeditionReply & {
  dailyStarts?: number;
  token?: string | null;
  endsAt?: number;
  durationMinutes?: number;
};

export type HaulReply = ExpeditionReply & {
  dailyClaims?: number;
  petId?: string;
  expeditionToken?: string;
  returnChoice?: PetExpeditionReturnChoice;
  returnOutcome?: string;
  expeditionXp?: number;
  escortXp?: number;
  ryoEarned?: number;
  foundBone?: number;
  foundAura?: number;
  foundFate?: number;
  materialRewards?: PetExpeditionMaterialReward[];
  petXpEarned?: number;
  story?: string;
  outcomeLabel?: string;
  happinessCost?: number;
  missionsCompleted?: Array<{ id: string; name: string; xpReward: number }>;
};

export function savedDeparture(
  data: DepartureReply | null, player: string, petId: string, launchId: string,
  requested: Pick<PetExpedition, "type" | "risk" | "provision">,
): PetExpedition | undefined {
  if (data?.ok !== true || data.reason !== undefined || !confirmedEconomySave(data, player)
    || typeof data.replayed !== "boolean" || !Array.isArray(data.character?.pets)
    || data.token !== launchId.toLowerCase().replaceAll("-", "")) return;

  const trip = data.character.pets.find(pet => pet?.id === petId)?.expedition;
  if (!trip || trip.token !== data.token || data.endsAt !== trip.endsAt || !Number.isSafeInteger(trip.startedAt)
    || trip.startedAt <= 0 || !Number.isSafeInteger(trip.endsAt) || trip.durationMs !== trip.endsAt - trip.startedAt
    || !data.durationMinutes || data.durationMinutes !== PET_EXPEDITION_ROUTES[trip.type]?.durationMinutes
    || trip.durationMs !== data.durationMinutes * 60_000
    || !trip.risk || !PET_EXPEDITION_RISKS.includes(trip.risk)
    || !trip.provision || !PET_EXPEDITION_PROVISIONS.includes(trip.provision)) return;

  // A recovered launch can predate the current route selection.
  if (!data.replayed && (trip.type !== requested.type || trip.risk !== requested.risk || trip.provision !== requested.provision)) return;
  return trip;
}

const amount = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

export function matchesPetHaul(data: HaulReply, petId: string, token: string | undefined, choice: PetExpeditionReturnChoice): boolean {
  return data.ok === true && data.reason === undefined && !!token && data.expeditionToken === token && data.petId === petId
    && (data.replayed === undefined || typeof data.replayed === "boolean")
    && (data.replayed === true || data.returnChoice === choice)
    && (data.returnChoice === "secure" ? data.returnOutcome === "secured"
      : data.returnChoice === "investigate" && (data.returnOutcome === "discovery" || data.returnOutcome === "setback"))
    && [data.expeditionXp, data.ryoEarned, data.foundBone, data.foundAura, data.foundFate, data.happinessCost].every(amount)
    && (data.escortXp === undefined || (amount(data.escortXp) && data.escortXp <= (data.expeditionXp ?? 0)))
    && (data.petXpEarned === undefined || amount(data.petXpEarned))
    && Array.isArray(data.materialRewards) && data.materialRewards.every(item =>
      typeof item?.itemId === "string" && item.itemId.trim() !== "" && amount(item.count) && item.count > 0)
    && Array.isArray(data.missionsCompleted) && data.missionsCompleted.every(mission =>
      typeof mission?.name === "string" && !!mission.name && amount(mission.xpReward));
}

export type AuthoritativePetExpeditionGains = {
  xp: number;
  leveledUp: boolean;
  statSummary: string;
};

function totalPetProgressXp(pet: Pet): number {
  let total = Number.isSafeInteger(pet.xp) ? Math.max(0, pet.xp) : 0;
  const current = Number.isSafeInteger(pet.level) ? Math.min(100, pet.level) : 1;
  for (let level = 1; level < current; level += 1) {
    total += petXpNeeded(level);
  }
  return total;
}

/** Derive the reward presentation from the server-returned pet, never from the
 * optimistic client preview. This also handles XP that crosses level boundaries. */
export function authoritativePetExpeditionGains(before: Pet, after: Pet): AuthoritativePetExpeditionGains {
  const gain = (field: "attack" | "defense" | "speed" | "hp") =>
    Math.max(0, Math.floor(Number(after[field]) || 0) - Math.floor(Number(before[field]) || 0));
  const statParts = [
    ["ATK", gain("attack")],
    ["DEF", gain("defense")],
    ["SPD", gain("speed")],
    ["HP", gain("hp")],
  ]
    .filter((entry) => Number(entry[1]) > 0)
    .map(([label, amount]) => `+${amount} ${label}`);

  return {
    xp: Math.max(0, totalPetProgressXp(after) - totalPetProgressXp(before)),
    leveledUp: after.level > before.level,
    statSummary: statParts.join(" · "),
  };
}
