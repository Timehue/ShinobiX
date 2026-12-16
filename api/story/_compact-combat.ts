import type { BossTransformationPlan } from '../../shared/boss-transformations.js';
import { COMPACT_RITSU, compactEncounterName, type CompactRun, type CompactBattleKind } from '../../shared/compact-case.js';
import type { CompactClan } from '../../shared/compact-hideouts.js';
import { NPC_VILLAGE_ROSTER } from '../../shared/npc-village-roster.js';
import type { NpcBloodlineKit } from '../_npc-bloodlines.js';
import { normalizePlayerBloodlineJutsus } from '../bloodlines/_jutsu-schema.js';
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

export const COMPACT_IRON_GUARD: BossTransformationPlan = {
    id: 'compact-renji-iron-guard', lethalGuard: false,
    phases: [{
        id: 'inner-plate', atHpPct: 72, formName: 'Inner Plate', aura: 'obsidian',
        cutscene: { speaker: 'Renji', lines: ['The outer plate was for arrows. Try the seam on this one.'] },
        summary: 'The inner plate reduces damage. Taijutsu and Bukijutsu catch the open seam.',
        damageTakenMult: .7,
        mechanic: { kind: 'guard-stance', name: 'Seam Guard', weakness: ['Taijutsu', 'Bukijutsu'],
            weaknessMult: 1.3, tell: 'The inner plates overlap on his chest. The seam is bare when he moves.' },
    }],
};

export const COMPACT_CENSUS_ECHO: BossTransformationPlan = {
    id: 'compact-virath-census-echo', lethalGuard: false,
    phases: [{
        id: 'decoy-lights', atHpPct: 80, formName: 'Decoy Lights', aura: 'moon',
        cutscene: { speaker: 'Virath', lines: ['You saw the light. Did you see its shadow?'] },
        summary: 'Swaying lantern, no shadow. This is a feint. Virath takes half damage and spends 4% of his health each turn.',
        damageTakenMult: .5,
        moveset: { add: ['starter-gen-fire-aoe'], favor: ['starter-gen-fire-aoe', 'starter-gen-lightning-5'] },
        mechanic: { kind: 'limit-burn', name: 'False Signal', burnPct: 4,
            tell: 'No shadow, no charged strike. Save a hard hit or a stun for the steady light.' },
    }, {
        id: 'steady-light', atHpPct: 45, formName: 'Steady Lantern', aura: 'moon',
        cutscene: { speaker: 'Virath', lines: ['Look down. That shadow is yours.'] },
        summary: 'The lantern holds still and casts a shadow. The decoy shield is gone. Interrupt the real charge with damage or a stun.',
        mechanic: { kind: 'charged-strike', name: 'The Shadowed Signal', damagePct: 14, breakPct: 8, everyRounds: 3,
            staggerDamageTakenMult: 1.35, tell: 'A steady light casts a shadow. Deal 8% of Virath’s maximum HP or stun him before his next turn.' },
    }],
};

export const COMPACT_BOSS_PLANS: Readonly<Record<CompactClan, BossTransformationPlan>> = {
    caldera: COMPACT_FURNACE, iron: COMPACT_IRON_GUARD, census: COMPACT_CENSUS_ECHO,
};

/** Story projections use the same identity and kit as the NPCs, not NPC account saves. */
export function compactRosterKit(id: string): NpcBloodlineKit | undefined {
    const line = NPC_VILLAGE_ROSTER.find(npc => npc.id === id)?.bloodline;
    if (!line) return;
    return { key: line.id, name: line.name, rank: line.rank, element: line.specialElement,
        jutsu: normalizePlayerBloodlineJutsus(line.jutsus, line.rank) };
}

export function compactFightProfile(kind: CompactBattleKind, playerLevel: number, clan: CompactClan = 'caldera', hard = false,
    run?: CompactRun, rematch = false): SoloPveAiProfile {
    const boss = kind === 'commander' && run?.purpose !== 'outpost';
    const name = compactEncounterName(kind, run, clan);
    const id = kind === 'rival' ? COMPACT_RITSU.id : name.toLowerCase();
    const level = Math.max(15, Math.min(hard ? 100 : 65, Math.floor(playerLevel) || 15));
    const strength = Math.round(level * (boss ? 5.5 : 4));
    const ally = kind === 'rival';
    const npc = NPC_VILLAGE_ROSTER.find(entry => entry.id === id);
    const specialty = npc?.specialty ?? 'Taijutsu';
    const kit = specialty === 'Taijutsu' ? ['starter-tai-earth-1', 'starter-universal-flicker']
        : specialty === 'Genjutsu' ? ['starter-gen-fire-2', 'starter-gen-lightning-5', 'starter-universal-flicker'] : ['starter-nin-fire-2', 'starter-nin-fire-5'];
    return {
        id, name,
        level, specialty,
        ...(ally ? { npcBloodline: 'none' } : npc ? { npcBloodline: npc.bloodline.rank } : {}),
        ...(boss ? { isBossAi: true } : {}),
        hp: Math.round((boss ? 760 : 540) + level * level * (boss ? 1.1 : .7)),
        maxChakra: 220 + level * 6, maxStamina: 220 + level * 6,
        stats: { strength, speed: strength, intelligence: strength, willpower: strength,
            ninjutsuOffense: strength, taijutsuOffense: strength, bukijutsuOffense: strength, genjutsuOffense: strength,
            ninjutsuDefense: strength, taijutsuDefense: strength, bukijutsuDefense: strength, genjutsuDefense: strength },
        // Granite Elbow marks but deals no direct damage. Give Ritsu an
        // actual follow-up in the first duel; the rematch adds a drain.
        jutsuIds: ally ? ['starter-universal-flicker', 'starter-tai-earth-1', 'starter-tai-earth-2',
            ...(rematch ? ['starter-tai-fire-2'] : [])]
            : kit,
        avatarImage: ally ? '/portraits/wanderer-courier.webp' : `/npc-portraits/${id}.avif`,
        ...(boss ? { bossTransformation: COMPACT_BOSS_PLANS[clan] } : {}),
    };
}
