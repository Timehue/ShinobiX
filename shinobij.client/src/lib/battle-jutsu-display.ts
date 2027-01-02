import { JUTSU_MAX_LEVEL, jutsuLevelCapForLevel } from '../constants/game';
import type { Character } from '../types/character';
import { isZeroDamageFortyApJutsu } from './combat-math';
import { getJutsuMastery, scaledJutsuPower } from './jutsu-scaling';
import { tagMatchesName } from './tags';

type Technique = {
    id?: string; ap?: number; isUtility?: boolean; target?: string; effectPower?: number;
    tags?: ReadonlyArray<{ name?: string }>;
};
type Fighter = { level?: unknown; rankedFormatCombat?: unknown; jutsuMastery?: unknown };

/** The fight owns the loadout. An omitted list on older replies can use the
 * profile, but an explicitly empty list means no trained moves in this fight. */
export function battleMastery(profile: Character, fighter: Fighter | null | undefined, id: string, ranked = false) {
    if (ranked || fighter?.rankedFormatCombat === true) {
        return { level: JUTSU_MAX_LEVEL, stored: JUTSU_MAX_LEVEL };
    }
    const source = Array.isArray(fighter?.jutsuMastery)
        ? fighter.jutsuMastery.find(entry => entry?.jutsuId === id)?.level
        : getJutsuMastery(profile, id).level;
    const stored = Math.max(0, Math.min(JUTSU_MAX_LEVEL, Number(source) || 0));
    return { level: Math.min(stored, jutsuLevelCapForLevel(Number(fighter?.level ?? profile.level))), stored };
}

export function battlePowerKind(technique: Technique) {
    const tags = technique.tags ?? [];
    const has = (name: string) => tags.some(tag => tagMatchesName(tag.name ?? '', name));
    if (has('Pierce')) return 'pierce';
    if (technique.target === 'SELF' || has('Barrier')
        || (tags.length > 0 && tags.every(tag => tagMatchesName(tag.name ?? '', 'Move')))
        || !(Number(technique.effectPower) > 0)
        || isZeroDamageFortyApJutsu({ id: technique.id ?? '', ap: technique.ap ?? 40, isUtility: technique.isUtility })) {
        return 'utility';
    }
    return 'damage';
}

export function battlePower(technique: Technique, mastery: number) {
    const kind = battlePowerKind(technique);
    const power = kind === 'damage' ? scaledJutsuPower(Number(technique.effectPower), mastery) : 0;
    return { kind, power, label: kind === 'damage' ? `${power} EP` : kind === 'pierce' ? 'Pierce' : 'Utility' };
}
