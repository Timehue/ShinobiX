/**
 * Wild-pet binding balance.
 *
 * chance = rarity base × how weakened × seal power + status + trust + persistence
 *
 * How weakened the pet is drives the odds: `1 - 0.7 × HP%`, so a pet at full
 * HP is at 30% of its odds and one near zero HP is at almost all of them. A
 * stronger seal multiplies the odds. Any seal can be thrown at any time; a
 * knocked-out pet cannot be bound, so the skill is weakening it without
 * finishing it.
 */
export const WILD_BINDING_SEALS = [
    { id: 'beast-seal-worn', name: 'Worn Beast Seal', power: 1 },
    { id: 'beast-seal-reinforced', name: 'Reinforced Beast Seal', power: 1.3 },
    { id: 'beast-seal-tempered', name: 'Tempered Beast Seal', power: 1.6 },
    { id: 'beast-seal-master', name: 'Master Beast Seal', power: 2 },
    { id: 'beast-seal-ancient', name: 'Ancient Beast Seal', power: 2.5 },
] as const;

/** Per seal type, across loose copies and every stack. */
export const WILD_BINDING_SEAL_HOLD_CAP = 99;

export type WildBindingSealId = typeof WILD_BINDING_SEALS[number]['id'];

export function wildBindingSeal(id: unknown) {
    return WILD_BINDING_SEALS.find((seal) => seal.id === id) ?? null;
}

/** A first release baseline. Keep the table centralized so live capture data can tune it. */
export const WILD_BINDING_BASE_CHANCE: Readonly<Record<string, number>> = {
    standard: 40,
    rare: 28,
    legendary: 18,
    mythic: 12,
};

/** A wild pet under any of these conditions is easier to bind. */
export const WILD_BINDING_STATUS_KINDS: ReadonlySet<string> = new Set([
    'stun', 'freeze', 'confuse', 'burn', 'dot', 'wound', 'slow', 'movelock', 'debuff', 'mark',
]);
export const WILD_BINDING_STATUS_BONUS = 10;
/** Calming the pet (Rest, Guard, landed hits) lowers Resolve; each 10 lost adds 1 point, up to 10. */
export const WILD_BINDING_TRUST_MAX = 10;
/** Each failed seal makes the next one a little likelier. */
export const WILD_BINDING_FAILED_ATTEMPT_BONUS = 5;
export const WILD_BINDING_FAILED_ATTEMPT_MAX = 25;

export function wildBindingHasStatus(statuses: unknown): boolean {
    return Array.isArray(statuses) && statuses.some((status) =>
        WILD_BINDING_STATUS_KINDS.has(String((status as { kind?: unknown } | null)?.kind ?? '')));
}

export const WILD_BINDING_CHEST_DROP_CHANCE = 0.04;

/** Wild traits decide which battle choices lower Resolve, which feeds the small trust bonus. */
export const WILD_TRAIT_BEHAVIOR = {
    Loyal: { rest: 30, guard: 22, hitBonus: 0, hint: 'Calms quickly when you Rest; Guard also earns its trust.' },
    Aggressive: { rest: 10, guard: 12, hitBonus: 9, hint: 'Resists quiet approaches. Landing attacks lowers its Resolve faster.' },
    Guardian: { rest: 22, guard: 30, hitBonus: -5, hint: 'Responds best when your companion Guards.' },
    Swift: { rest: 14, guard: 16, hitBonus: 6, hint: 'Hard to settle by resting. A landed attack can stop its momentum.' },
    Lucky: { rest: 22, guard: 16, hitBonus: 0, hint: 'On every third battle turn, a useful action gives an extra opening.' },
    Battleborn: { rest: 12, guard: 12, hitBonus: 10, hint: 'Respects a landed attack more than Rest or Guard.' },
} as const;

export function wildTraitHint(trait: unknown): string | null {
    return typeof trait === 'string' && trait in WILD_TRAIT_BEHAVIOR
        ? WILD_TRAIT_BEHAVIOR[trait as keyof typeof WILD_TRAIT_BEHAVIOR].hint : null;
}

export function wildResolveLoss(input: {
    trait: unknown;
    kind: 'rest' | 'guard' | 'move' | 'super' | 'switch' | undefined;
    damage: number;
    maxHp: number;
    round: number;
    acted: boolean;
}): number {
    if (!input.acted) return 0;
    const behavior = typeof input.trait === 'string' && input.trait in WILD_TRAIT_BEHAVIOR
        ? WILD_TRAIT_BEHAVIOR[input.trait as keyof typeof WILD_TRAIT_BEHAVIOR] : null;
    const base = input.kind === 'rest' ? behavior?.rest ?? 22
        : input.kind === 'guard' ? behavior?.guard ?? 16
            : input.damage > 0 ? Math.round(12 + 18 * input.damage / Math.max(1, input.maxHp))
                + (behavior?.hitBonus ?? 0) : 0;
    return Math.max(0, base + (input.trait === 'Lucky' && base > 0 && input.round > 0 && input.round % 3 === 0 ? 8 : 0));
}

export function wildBindingChance(input: {
    rarity: string;
    hpPercent: number;
    resolvePercent: number;
    sealId: WildBindingSealId;
    /** The wild pet is under a stun, burn, slow or similar condition. */
    hasStatus?: boolean;
    /** Seals already spent and failed in this fight. */
    failedAttempts?: number;
}): number {
    const seal = wildBindingSeal(input.sealId);
    if (!seal) return 0;
    const hp = Math.max(0, Math.min(100, Number(input.hpPercent) || 0));
    if (hp <= 0) return 0;
    const resolve = Math.max(0, Math.min(100, Number(input.resolvePercent) || 0));
    const base = WILD_BINDING_BASE_CHANCE[input.rarity] ?? WILD_BINDING_BASE_CHANCE.standard;
    const weakened = 1 - 0.7 * hp / 100;
    const status = input.hasStatus ? WILD_BINDING_STATUS_BONUS : 0;
    const trust = Math.min(WILD_BINDING_TRUST_MAX, Math.floor((100 - resolve) / 10));
    const failed = Math.max(0, Math.floor(Number(input.failedAttempts) || 0));
    const persistence = Math.min(WILD_BINDING_FAILED_ATTEMPT_MAX, failed * WILD_BINDING_FAILED_ATTEMPT_BONUS);
    return Math.max(5, Math.min(95, Math.round(base * weakened * seal.power + status + trust + persistence)));
}

export function wildBindingOpportunity(chance: number): 'Very difficult' | 'Difficult' | 'Favorable' | 'Strong opportunity' | 'Excellent opportunity' {
    if (chance < 25) return 'Very difficult';
    if (chance < 45) return 'Difficult';
    if (chance < 65) return 'Favorable';
    if (chance < 85) return 'Strong opportunity';
    return 'Excellent opportunity';
}

/** Roll only after the chosen seal has passed ownership and Resolve checks. */
export function wildBindingSuccess(chance: number, roll: number): boolean {
    if (chance >= 100) return true;
    if (chance <= 0 || !Number.isFinite(roll)) return false;
    return Math.max(0, Math.min(0.999999999, roll)) * 100 < chance;
}
