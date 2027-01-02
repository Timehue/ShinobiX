/** Health carried from one First Pact fight to the next.
 *
 * It is kept per companion as whole thousandths of its maximum, so a level gained
 * neither heals nor hurts. A companion with no entry is at full health, and an
 * old save has no entries at all. The server is the only writer. */
import type { JourneyEncounter, JourneyFight, JourneyProgress } from './first-pact-journey.js';

export const JOURNEY_HEALTH_FULL = 1000;
/** What a fight knows about one companion. A `ShowdownPet` fits. */
export type JourneyVitals = { id: string; hp: number; maxHp: number };

function cleanShare(value: unknown) {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.max(1, Math.min(JOURNEY_HEALTH_FULL, Math.round(value))) : JOURNEY_HEALTH_FULL;
}
const shareIn = (health: Record<string, number> | undefined, key: string) =>
    cleanShare(health && Object.hasOwn(health, key) ? health[key] : undefined);

/** The thousandths of its health a companion has now, from 1 to 1000. */
export const journeyHealthShare = (j: Pick<JourneyProgress, 'health'>, key: string) => shareIn(j.health, key);

/** Replace the record. Full companions and companions who left the roster have no entry,
 * and an empty record has no field. */
export function withJourneyHealth(j: JourneyProgress, health: Record<string, number> | undefined): JourneyProgress {
    const { health: _old, ...rest } = j;
    const hurt = rest.members.flatMap(({ key }) => {
        const share = shareIn(health, key);
        return share < JOURNEY_HEALTH_FULL ? [[key, share] as const] : [];
    });
    return hurt.length ? { ...rest, health: Object.fromEntries(hurt) } : rest;
}
/** Restore every companion, traveling or resting. */
export const healJourney = (j: JourneyProgress): JourneyProgress => j.health ? withJourneyHealth(j, undefined) : j;
/** Restore one companion and leave the others as they are. */
export const healCompanion = (j: JourneyProgress, key: string): JourneyProgress =>
    withJourneyHealth(j, { ...j.health, [key]: JOURNEY_HEALTH_FULL });

/** Health is carried from the win over Tovin on. Everything before it starts at full health. */
export const journeyHealthBegun = (j: Pick<JourneyProgress, 'cleared'>) => j.cleared.includes('floodbell-handler');
/** Whether a trainer's fight starts from the stored health. The keepers and the tournament
 * restore the party first, friendly bouts leave health alone, and replays never read it. */
export function usesJourneyHealth(j: Pick<JourneyProgress, 'cleared'>, encounter: JourneyEncounter, replay?: JourneyFight['replay']) {
    return !replay && !restoresJourneyHealth(encounter) && !friendlyJourneyBout(encounter) && journeyHealthBegun(j);
}
export const restoresJourneyHealth = (encounter: JourneyEncounter) => encounter.kind === 'keeper' || encounter.kind === 'round';
export const friendlyJourneyBout = (encounter: JourneyEncounter) => !!encounter.habitat || encounter.id === 'fen-first';

/** The share each entrant starts with. A fight that carries this record settles health. */
export const sealJourneyHealth = (j: JourneyProgress, keys: readonly string[]): Record<string, number> =>
    Object.fromEntries(keys.map(key => [key, journeyHealthShare(j, key)]));

export const journeyStartingHp = (share: number, maxHp: number) =>
    Math.max(1, Math.min(maxHp, Math.round(maxHp * share / JOURNEY_HEALTH_FULL)));
/** Set a new battle's companions to the health they arrived with. */
export function startAtJourneyHealth(pets: JourneyVitals[], sealed: Record<string, number>, keyOf = (id: string) => id) {
    for (const pet of pets) pet.hp = journeyStartingHp(shareIn(sealed, keyOf(pet.id)), pet.maxHp);
}

/** Half of the missing health comes back after a fight, but never past the share the
 * companion walked in with. Only its own arts can leave it healthier than that. */
export function healthAfterFight(start: number, hp: number, maxHp: number) {
    // Untouched keeps the stored share exactly. Whole points of health would drift.
    if (hp === journeyStartingHp(start, maxHp)) return start;
    const left = Math.max(0, Math.min(JOURNEY_HEALTH_FULL, hp / maxHp * JOURNEY_HEALTH_FULL));
    return cleanShare(Math.max(left, Math.min(start, left + (JOURNEY_HEALTH_FULL - left) / 2)));
}
/** Record a finished fight. Without a sealed record it was opened under the old rules and changes nothing. */
export function settleJourneyHealth(j: JourneyProgress, sealed: Record<string, number> | undefined,
    vitals: readonly JourneyVitals[] = []): JourneyProgress {
    if (!sealed) return j;
    const after = vitals.flatMap(({ id, hp, maxHp }) =>
        Object.hasOwn(sealed, id) ? [[id, healthAfterFight(shareIn(sealed, id), hp, maxHp)] as const] : []);
    return withJourneyHealth(j, { ...j.health, ...Object.fromEntries(after) });
}
