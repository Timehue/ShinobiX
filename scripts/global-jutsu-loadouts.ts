import { LOADOUT_CAP_BASE, LOADOUT_CAP_SUB } from '../api/_entitlements.js';
import { JUTSU_CATALOG } from '../api/pvp/_jutsu-catalog.js';

export const GLOBAL_JUTSU_VARIANTS = ['baseline', 'attack-5', 'attack-6', 'utility', 'expanded'] as const;
export type GlobalJutsuVariant = typeof GLOBAL_JUTSU_VARIANTS[number];

/** Short control kits still belong to a regular character. */
export function globalJutsuCapacity(slots: number): number {
    if (slots === LOADOUT_CAP_SUB) return LOADOUT_CAP_SUB;
    if ([6, 12, LOADOUT_CAP_BASE].includes(slots)) return LOADOUT_CAP_BASE;
    throw new Error(`--slots must be 6, 12, ${LOADOUT_CAP_BASE} or ${LOADOUT_CAP_SUB}`);
}

/** Explicit historical selections keep roster additions out of the baseline. */
export function globalJutsuLoadoutIds(
    discipline: string, element: string, slots: number, utilityRotation: number,
    variant: GlobalJutsuVariant = 'baseline',
): string[] {
    const styles = ['nin', 'gen', 'tai', 'buki'];
    const baseElement = element.toLowerCase();
    if (!styles.includes(discipline)) throw new Error(`Unknown discipline: ${discipline}`);
    if (!['earth', 'wind', 'lightning', 'fire', 'water'].includes(baseElement)) throw new Error(`Unknown element: ${element}`);
    globalJutsuCapacity(slots);
    const rotations = slots === LOADOUT_CAP_BASE ? 9 : 3;
    if (!Number.isInteger(utilityRotation) || utilityRotation < 0 || utilityRotation >= rotations) {
        throw new Error(`--utility-rotation must be an integer from 0 to ${rotations - 1}`);
    }
    if (!GLOBAL_JUTSU_VARIANTS.includes(variant)) throw new Error(`Unknown variant: ${variant}`);
    const prefix = `starter-${discipline}-${baseElement}-`;
    const ids = ['1', '2', '3', '4', 'aoe'].map(suffix => prefix + suffix);
    ids.push('starter-universal-flicker');
    const otherStyles = styles.filter(style => style !== discipline);
    if (slots > 6) {
        const utilities = otherStyles.flatMap(style =>
            ['1', '3', '4'].map(suffix => `starter-${style}-${baseElement}-${suffix}`));
        if (slots === 12) utilities.splice(utilityRotation * 3, 3);
        if (slots === LOADOUT_CAP_BASE) utilities.splice(utilityRotation, 1);
        ids.push(...utilities);
    }
    const replacements: Record<string, string> = {};
    if (variant === 'attack-5' || variant === 'attack-6') replacements[prefix + '2'] = prefix + variant.slice(-1);
    if (variant === 'utility') replacements[prefix + '1'] = `starter-any-${baseElement}-1`;
    // A legal attack-heavy alternative: all four attacks, the new utility, Flicker.
    if (variant === 'expanded') {
        replacements[prefix + '1'] = prefix + '5';
        replacements[prefix + '3'] = prefix + '6';
        replacements[prefix + '4'] = `starter-any-${baseElement}-1`;
    }
    const selected = ids.map(id => replacements[id] ?? id).sort();
    if (selected.length !== slots || new Set(selected).size !== slots || selected.some(id => !JUTSU_CATALOG[id])) {
        throw new Error(`Invalid ${slots}-slot ${discipline}/${element}/${variant} loadout`);
    }
    return selected;
}
