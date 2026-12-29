/*
 * Rift breach conditions.
 *
 * A player going down into a rift may take one condition on. It is sealed in
 * the run when the run starts, judged by the server when the rift's boss
 * falls, from what the server itself recorded during the run, and paid on top
 * of the rift's report. Taking none changes nothing.
 *
 * This file is the catalog and the judging: pure, safe to import anywhere.
 */

// EVERY NUMBER BELOW IS A PLACEHOLDER that needs the owner's ruling.
/** Extra Ryō for a condition kept, as a share of the rift report's own Ryō. */
export const RIFT_CONDITION_BONUS = 0.3;
/**
 * Steps allowed for the swift condition: this many for the first floor, and
 * this many more for each floor below it. A floor's shortest walk to its boss
 * or stairs is 35 steps at the median and 58 at the ninetieth percentile, so
 * this leaves room to look for the way, but not to search every room.
 * shinobij.client/src/lib/rift-swift.test.ts holds it to real floors.
 */
export const RIFT_SWIFT_FIRST_FLOOR_STEPS = 70;
export const RIFT_SWIFT_FLOOR_STEPS = 50;

export type RiftConditionId = 'swift' | 'bare' | 'unbroken';
export const RIFT_CONDITIONS: ReadonlyArray<{ id: RiftConditionId; name: string; rule: string }> = [
    { id: 'swift', name: 'Swift', rule: 'Reach and beat the boss within a set number of steps.' },
    { id: 'bare', name: 'Bare-handed', rule: 'Use no shard relic during the run.' },
    { id: 'unbroken', name: 'Unbroken', rule: 'Never withdraw from a fight during the run.' },
];
export const isRiftConditionId = (value: unknown): value is RiftConditionId => RIFT_CONDITIONS.some((condition) => condition.id === value);

/** The one condition a rift offers on a given day (UTC). It changes each day, and differs from rift to rift. */
export function riftConditionOfDay(riftId: string, now: number): RiftConditionId {
    let sum = Math.floor(now / 86_400_000);
    for (let i = 0; i < riftId.length; i += 1) sum += riftId.charCodeAt(i);
    return RIFT_CONDITIONS[sum % RIFT_CONDITIONS.length]!.id;
}

/** Steps the swift condition allows for a rift this many floors deep. */
export const riftSwiftSteps = (floors: number): number => RIFT_SWIFT_FIRST_FLOOR_STEPS + RIFT_SWIFT_FLOOR_STEPS * Math.max(0, Math.floor(floors) - 1);

/** The condition's rule with its numbers filled in for this rift. */
export function riftConditionRule(id: RiftConditionId, floors: number): string {
    if (id === 'swift') return `Reach and beat the boss within ${riftSwiftSteps(floors)} steps.`;
    return RIFT_CONDITIONS.find((condition) => condition.id === id)!.rule;
}

/** What the server recorded during the run, read when the boss falls. */
export type RiftRunFacts = { steps: number; floors: number; relicsUsed: number; withdrawals: number };

export function riftConditionMet(id: RiftConditionId, facts: RiftRunFacts): boolean {
    if (id === 'swift') return facts.steps <= riftSwiftSteps(facts.floors);
    if (id === 'bare') return facts.relicsUsed === 0;
    return facts.withdrawals === 0;
}

/** Extra Ryō for a kept condition, from the rift report's own Ryō. */
export const riftConditionBonusRyo = (baseRyo: number): number => Math.max(0, Math.round(baseRyo * RIFT_CONDITION_BONUS));
