/**
 * Aura Dust sink (owner ruling 2026-11-29, full-game audit E4).
 *
 * Aura Dust's only other use, the Aura Sphere, is finished in about 70 days at
 * level 70, after which the dust (up to ~1,700 a day) piled up with nothing to
 * buy. Spending PET_DUST_BOOST_COST makes one pet training run
 * PET_DUST_BOOST_PCT shorter, at most PET_DUST_BOOSTS_PER_DAY runs per UTC day.
 * It buys time only: the sealed XP and every stat are unchanged.
 */
export const PET_DUST_BOOST_COST = 200;
export const PET_DUST_BOOST_PCT = 25;
export const PET_DUST_BOOSTS_PER_DAY = 3;

export function petTrainingDustBoost(character: Record<string, unknown>, now: number):
    | { ok: true; fields: { auraDust: number; petTrainingDustBoosts: { day: string; count: number } } }
    | { ok: false; error: string } {
    const day = new Date(now).toISOString().slice(0, 10);
    const raw = character.petTrainingDustBoosts as { day?: unknown; count?: unknown } | undefined;
    const used = raw && raw.day === day ? Math.max(0, Math.floor(Number(raw.count) || 0)) : 0;
    if (used >= PET_DUST_BOOSTS_PER_DAY) return { ok: false, error: `You have hastened ${PET_DUST_BOOSTS_PER_DAY} training runs today. It resets at midnight UTC.` };
    const dust = Math.max(0, Math.floor(Number(character.auraDust) || 0));
    if (dust < PET_DUST_BOOST_COST) return { ok: false, error: `Hastening a run costs ${PET_DUST_BOOST_COST} Aura Dust.` };
    return { ok: true, fields: { auraDust: dust - PET_DUST_BOOST_COST, petTrainingDustBoosts: { day, count: used + 1 } } };
}
