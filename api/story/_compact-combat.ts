import type { BossTransformationPlan } from '../../shared/boss-transformations.js';
import { COMPACT_KUROTO, COMPACT_RITSU, type CompactBattleKind } from '../../shared/compact-case.js';
import type { SoloPveAiProfile } from '../solo-pve/_ai-encounter.js';

export const COMPACT_FURNACE: BossTransformationPlan = {
    id: 'compact-kuroto-furnace', lethalGuard: false,
    phases: [{
        id: 'white-coal', atHpPct: 65, formName: 'White-Coal Guard', aura: 'flame',
        cutscene: { speaker: 'Kuroto', lines: ['You pushed too far. The furnace is mine.'] },
        summary: 'The furnace winds up a strike. Break the charge with damage or a stun.',
        mechanic: { kind: 'charged-strike', name: 'Furnace Break', damagePct: 17, breakPct: 12, everyRounds: 3,
            staggerDamageTakenMult: 1.25, tell: 'The coals turn white. Damage Kuroto or stun him before his next turn.' },
    }],
};

export function compactFightProfile(kind: CompactBattleKind, playerLevel: number): SoloPveAiProfile {
    const boss = kind === 'commander';
    const level = Math.max(15, Math.min(65, Math.floor(playerLevel) || 15));
    const strength = Math.round(level * (boss ? 5.5 : 4));
    const profile = boss ? COMPACT_KUROTO : COMPACT_RITSU;
    return {
        id: profile.id, name: profile.name, level, specialty: boss ? 'Ninjutsu' : 'Taijutsu',
        hp: Math.round((boss ? 760 : 540) + level * level * (boss ? 1.1 : 0.7)),
        maxChakra: 220 + level * 6, maxStamina: 220 + level * 6,
        stats: { strength, speed: strength, intelligence: strength, willpower: strength,
            ninjutsuOffense: strength, taijutsuOffense: strength, bukijutsuOffense: strength, genjutsuOffense: strength,
            ninjutsuDefense: strength, taijutsuDefense: strength, bukijutsuDefense: strength, genjutsuDefense: strength },
        jutsuIds: boss ? ['starter-nin-fire-2', 'starter-nin-fire-5'] : ['starter-universal-flicker'],
        ...(boss ? { avatarImage: COMPACT_KUROTO.portrait, bossTransformation: COMPACT_FURNACE } : {}),
    };
}
