import { weeklyStyle } from '../shared/weekly-boss-styles.js';
import { builtinAiProfile } from './_ai-profile-catalog.js';
import { resolveAiProfileJutsu, MAX_CHALLENGE_AI_LOADOUT_JUTSU } from './_ai-opponent-loadout.js';
import { weeklyBossEnemyTemplate } from './_authoritative-pve.js';
import { bossChallengeCatalogKit } from './_boss-challenge-kit.js';
import { maxChakraForLevel, maxStaminaForLevel } from './_xp-engine.js';

/** New weekly score attacks get a complete fixed legal rotation. This does not
 * change unlimited health, guard cycle, hit ceilings, attempts or scoring. */
export function weeklyBossChallengeProfile(profile: Record<string, unknown> | null | undefined, fallback: { id: string; name?: string }) {
    const style = weeklyStyle(fallback.id);
    const base = weeklyBossEnemyTemplate(style ? builtinAiProfile(fallback.id) : profile, fallback, style?.school);
    if (base.level < 61) return { id: fallback.id, ...base };
    let kit = bossChallengeCatalogKit(base.specialty);
    if (style && base.jutsu?.length) {
        const school = { Ninjutsu: 'nin', Taijutsu: 'tai', Genjutsu: 'gen', Bukijutsu: 'buki' }[style.school];
        const prefix = `starter-${school}-${style.element.toLowerCase()}`;
        kit = resolveAiProfileJutsu([
            ...[2, 5, 6, 'aoe', 3, 4].map(key => `${prefix}-${key}`),
            'starter-universal-flicker', 'starter-buki-earth-3', 'starter-gen-earth-4',
        ], null, MAX_CHALLENGE_AI_LOADOUT_JUTSU);
        base.jutsu[0] = { ...base.jutsu[0], name: style.signature, element: style.element,
            range: style.range, target: 'OPPONENT', aiPriority: 60 };
    }
    return { id: fallback.id, ...base,
        // The solo planner reads authored rules, while team combat reads
        // aiPriority. Both fall back to the rest of the kit during recovery.
        ...(style && base.jutsu?.length ? { rules: [
            { condition: 'always', value: 0, action: 'use_specific_jutsu', jutsuId: base.jutsu[0].id },
            { condition: 'always', value: 0, action: 'use_highest_power_jutsu' },
            { condition: 'always', value: 0, action: 'use_basic_attack' },
        ] } : {}),
        pveNamedChallenge: true, pveDifficulty: 'elite',
        maxChakra: maxChakraForLevel(base.level), maxStamina: maxStaminaForLevel(base.level),
        jutsu: [...(base.jutsu ?? []), ...kit],
    };
}
