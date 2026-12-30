import { aiHpForLevel, aiRawDamageReductionForLevel, aiStatsForLevel } from '../_ai-level-curves.js';
import { maxChakraForLevel, maxStaminaForLevel } from '../_xp-engine.js';
import type { AdminCombatContent } from '../_admin-content.js';
import { buildSoloPveAiEncounter, type SoloPveAiProfile } from '../solo-pve/_ai-encounter.js';
import type { SoloPveSession } from '../solo-pve/_session.js';
import { questRift, riftCast, riftFoe, type RiftId } from '../../shared/rift-guardians.js';
import { deepFoe } from '../../shared/deep-shrine.js';
import { prisonName, prisonArt } from '../../shared/drowned-prison.js';
import { HOLLOW_GATE_DEPTH, hollowGateHoundName } from '../../shared/hollow-gate-contract.js';
import { hollowGateAffixById, hollowGateDeepBossBonus } from '../../shared/hollow-gate-depth.js';
import { AUGMENT_CATALOG, type HollowGateRunToken } from './_run-token.js';
import type { HollowGateCombatBinding, HollowGateCombatKind } from './_combat-session.js';
import { hollowGateWandererForNode } from './_wanderers.js';
import { hollowGateWandererName, hollowGateWandererArt } from '../../shared/hollow-gate-wanderers.js';
import { resolveAiProfileJutsu } from '../_ai-opponent-loadout.js';
import { soloPveJutsuCompatibility } from '../solo-pve/_compatibility.js';
import { validateServerAiRules } from '../combat-core/ai-authoring.js';
import { SHRINE_AI_POLICY } from '../solo-pve/_ai-turn-policy.js';
import { narrativeEnemyIdentity } from '../../shared/narrative-enemy-identity.js';

const LOADOUTS: Record<'burst' | 'bruiser' | 'hunter' | 'boss', string[]> = {
    burst: ['starter-tai-water-2', 'starter-nin-lightning-2', 'starter-buki-fire-2', 'starter-tai-fire-2', 'starter-tai-earth-1', 'starter-universal-flicker'],
    bruiser: ['starter-tai-earth-2', 'starter-tai-fire-2', 'starter-tai-wind-2', 'starter-tai-lightning-2', 'starter-tai-earth-1', 'starter-tai-water-3', 'starter-universal-flicker'],
    hunter: ['starter-buki-wind-2', 'starter-nin-lightning-2', 'starter-tai-fire-2', 'starter-nin-earth-2', 'starter-buki-water-1', 'starter-universal-flicker'],
    boss: ['starter-gen-lightning-2', 'starter-nin-fire-2', 'starter-buki-water-2', 'starter-tai-lightning-2', 'starter-nin-earth-1', 'starter-gen-fire-1', 'starter-universal-flicker'],
};

/** Stable per sealed node: no reroll on resume, and no saved run/map migration. */
function corridorLoadout(run: HollowGateRunToken, binding: HollowGateCombatBinding): 'burst' | 'bruiser' | 'hunter' {
    let hash = 2166136261;
    for (const char of `${run.seed}:${binding.floor}:${binding.nodeId}:${binding.kind}`)
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    return (['hunter', 'burst', 'bruiser'] as const)[(hash >>> 0) % 3]!;
}

function augmentEffects(run: HollowGateRunToken) {
    const augment = run.chosenAugmentId ? AUGMENT_CATALOG[run.chosenAugmentId] : undefined;
    const value = Math.max(0, Number(augment?.combat?.value ?? 0));
    switch (augment?.id) {
        case 'greedy-pact': return { enemyHpMult: 1 + value, enemyStatMult: 1 + value, enemyHpShavePct: 0, noRetreat: false };
        case 'keen-edge': return { enemyHpMult: 1, enemyStatMult: 1, enemyHpShavePct: Math.min(0.9, value / (1 + value)), noRetreat: false };
        case 'warded-step': return { enemyHpMult: 1, enemyStatMult: Math.max(0.5, 1 - value), enemyHpShavePct: 0, noRetreat: false };
        case 'chain-reaction': return { enemyHpMult: 1, enemyStatMult: 1, enemyHpShavePct: value > 0 ? 0.15 : 0, noRetreat: false };
        case 'berserkers-gamble': return { enemyHpMult: 1, enemyStatMult: 1, enemyHpShavePct: Math.min(0.9, value), noRetreat: true };
        default: return { enemyHpMult: 1, enemyStatMult: 1, enemyHpShavePct: 0, noRetreat: false };
    }
}

type BossScaling = { levelOffset: number; hpMult: number; statMult: number };

function bossScaling(floor: number, maxFloor: number): BossScaling {
    const progress = maxFloor <= 1 ? 1 : Math.min(1, Math.max(0, (floor - 1) / (maxFloor - 1)));
    return { levelOffset: Math.round(-5 + 20 * progress), hpMult: 1 + 0.4 * progress, statMult: 1.18 };
}

/**
 * The boss of a wandering Rift, by the player's level. It used to take the
 * floor-5 Alpha's full strength whatever the rift's depth: 15 levels above the
 * player with 1.4 times the HP. That often put it past the next rank's stat and
 * jutsu caps, and prepared players won 4 of 1,120 simulated fights. The bosses
 * were authored to be one winnable fight (shinobij.client/src/lib/combat-ai.ts), so
 * this one leads by five levels at most and never reaches the caps that levels
 * 30, 50 and 80 raise before the player does.
 *
 * Tuned so a prepared player wins about half the time: run
 * scripts/rift-boss-balance-sim.ts after any change here. The Hollow Gate's own
 * bosses, the rest of a rift's foes and every combat formula are untouched.
 */
const RIFT_BOSS_BY_LEVEL: ReadonlyArray<BossScaling & { from: number }> = [
    { from: 100, levelOffset: 0, hpMult: 1, statMult: 0.9 },
    { from: 80, levelOffset: 0, hpMult: 1, statMult: 0.95 },
    { from: 60, levelOffset: 0, hpMult: 1, statMult: 0.9 },
    { from: 50, levelOffset: 0, hpMult: 1, statMult: 0.95 },
    { from: 40, levelOffset: 0, hpMult: 1.1, statMult: 1 },
    { from: 30, levelOffset: 5, hpMult: 1.15, statMult: 0.98 },
    { from: 20, levelOffset: 0, hpMult: 1.8, statMult: 1.18 },
    { from: 1, levelOffset: 5, hpMult: 2, statMult: 1.18 },
];

/** The kits are not equally strong. These bosses fight with weaker ones than the rest, so their stats make it up. */
const RIFT_BOSS_KIT: Partial<Record<RiftId, number>> = { 'rift-beast-warren': 1.06, 'rift-mirror-shard': 1.1, 'rift-gate-heir': 1.1 };

function riftBossScaling(rift: RiftId, playerLevel: number): BossScaling {
    const level = Math.max(1, Math.floor(Number(playerLevel) || 1));
    const scale = RIFT_BOSS_BY_LEVEL.find(({ from }) => level >= from)!;
    return { ...scale, statMult: scale.statMult * (RIFT_BOSS_KIT[rift] ?? 1) };
}

export function buildHollowGateProfile(params: {
    binding: HollowGateCombatBinding;
    run: HollowGateRunToken;
    playerLevel: number;
}): SoloPveAiProfile {
    const { binding, run } = params;
    const kind: HollowGateCombatKind = binding.kind;
    const wanderer = kind === 'battle' ? hollowGateWandererForNode(run, binding.nodeId) : undefined;
    const boss = kind === 'boss', elite = kind === 'elite', ambush = kind === 'ambush', beast = kind === 'beast';
    // A boss below floor 5 (floors 10, 15, 20) starts at the floor-5 Alpha's
    // full strength and adds its block's bonus (shared/hollow-gate-depth.ts).
    const deep = boss && binding.floor > HOLLOW_GATE_DEPTH;
    // Within the first block a boss scales against its own depth (never a
    // deeper cap the run has since opened), so the floor-5 Alpha is unchanged.
    const bossRift = boss ? questRift(run.variantId) : undefined;
    const scale = bossRift ? riftBossScaling(bossRift, params.playerLevel) : deep ? bossScaling(1, 1) : bossScaling(binding.floor, Math.min(run.floorDepth, HOLLOW_GATE_DEPTH));
    const deepBoss = deep ? hollowGateDeepBossBonus(binding.floor) : { hpMult: 1, statMult: 1 };
    // Iron Hide, the weekly affix: every foe has more HP.
    const affixHpMult = 1 + Math.max(0, hollowGateAffixById(run.weeklyAffixId)?.enemyHpPct ?? 0) / 100;
    const level = Math.max(1, Math.min(100, Math.floor(params.playerLevel) + (boss ? scale.levelOffset : 0)));
    const depth = Math.max(0, binding.floor - 1);
    const augment = augmentEffects(run);
    const gentle = String(run.variantId ?? '').startsWith('rift-') && !boss ? 0.9 : 1;
    const kindHpMult = elite ? 1.3 : ambush ? 1.08 : beast ? 1.15 : 1;
    const kindStatMult = elite ? 1.1 : ambush ? 1.04 : beast ? 1.06 : 1;
    const statMult = (boss ? scale.statMult * deepBoss.statMult : 1 + depth * 0.035) * kindStatMult * augment.enemyStatMult * gentle;
    const stats = Object.fromEntries(Object.entries(aiStatsForLevel(level)).map(([key, value]) => [key, Math.max(1, Math.round(value * statMult))]));
    const baseHp = aiHpForLevel(level, boss ? 0.18 : elite ? 0.1 : 0.04);
    // New shrine mobs keep their attacks, defenses and depth/augment rules,
    // with less HP attrition. Stored sessions resume before this factory runs.
    // Bosses take none of this: their HP is set by their own scaling above.
    const mobHpMult = boss ? 1 : elite ? 0.60 : 0.65;
    const hp = Math.max(1, Math.floor(baseHp * (boss ? scale.hpMult * deepBoss.hpMult : 1 + depth * 0.06) * affixHpMult * kindHpMult * augment.enemyHpMult * gentle * (1 - augment.enemyHpShavePct) * mobHpMult));
    const loadoutId = boss ? 'boss' : elite || wanderer?.role === 'bandit' ? 'bruiser'
        : wanderer?.role === 'night-ninja' ? 'burst' : wanderer || beast ? 'hunter'
        : level > 30 && (kind === 'battle' || ambush) ? corridorLoadout(run, binding) : ambush ? 'burst' : 'hunter';
    const watch = run.wanderers?.[String(binding.floor)]?.[0];
    const prison = !wanderer && !run.variantId && watch?.pursuit === 'tide';
    const rift = !wanderer && !boss && questRift(run.variantId);
    const regional = !wanderer && !run.variantId && watch?.device ? deepFoe(watch.device.region, kind) : undefined;
    const authoredBoss = boss && narrativeEnemyIdentity(run.bossProfileId) ? run.bossProfileId : undefined;
    return {
        id: binding.enemyProfileId,
        name: wanderer ? hollowGateWandererName(wanderer) : prison ? prisonName(binding.floor, kind) : boss ? (run.bossName || hollowGateHoundName(binding.floor, kind)) : hollowGateHoundName(binding.floor, kind),
        visual: authoredBoss ?? (wanderer ? 'shinobi' : prison ? boss ? 'ferryman' : 'escaped-spirit' : 'hollow-hound'),
        ...(rift ? riftFoe(rift, kind) : prison ? { avatarImage: prisonArt(boss) } : regional),
        ...(authoredBoss ? { narrativeIdentityId: authoredBoss } : {}),
        ...(wanderer ? { avatarImage: hollowGateWandererArt(wanderer) } : {}),
        level,
        hp,
        chakra: maxChakraForLevel(level),
        stamina: maxStaminaForLevel(level),
        stats,
        armorRawDR: aiRawDamageReductionForLevel(level, boss ? 0.16 : elite ? 0.08 : 0.02),
        loadoutId,
        jutsuIds: LOADOUTS[loadoutId],
        isBossAi: boss,
        masterAi: boss || elite,
        hpFloorExempt: true,
    };
}

export function buildHollowGateSoloPveEncounter(params: {
    binding: HollowGateCombatBinding;
    run: HollowGateRunToken;
    save: Record<string, unknown>;
    now: number;
    admin: AdminCombatContent | null;
    namedBossProfile?: SoloPveAiProfile | null;
}): SoloPveSession {
    const character = params.save.character as Record<string, unknown>;
    const augment = augmentEffects(params.run);
    const profile = buildHollowGateProfile({ binding: params.binding, run: params.run, playerLevel: Math.max(1, Math.floor(Number(character.level) || 1)) });
    const named = params.binding.kind === 'boss' && params.run.bossProfileId === params.namedBossProfile?.id ? params.namedBossProfile : null;
    const namedJutsu = named ? resolveAiProfileJutsu(named.jutsuIds, params.admin) : [];
    const program = named ? validateServerAiRules(named.rules, namedJutsu.map(jutsu => jutsu.id)) : null;
    const supported = !!named && namedJutsu.length > 0 && !!program?.ok && namedJutsu.every(jutsu => soloPveJutsuCompatibility(jutsu).length === 0);
    // The run already selected this authored opponent. Adopt its existing kit
    // and rules only; shrine curves, mastery, resources and support budget stay sealed here.
    if (supported) Object.assign(profile, {
        jutsuIds: namedJutsu.map(jutsu => jutsu.id), rules: program.rules,
        preserveNarrativeRules: true,
        loadoutId: named.loadoutId,
        ...(!params.run.bossName && typeof named.name === 'string' ? { name: named.name } : {}),
        ...(typeof named.avatarImage === 'string' ? { avatarImage: named.avatarImage } : {}),
    });
    const rift = params.binding.kind === 'boss' && questRift(params.run.variantId);
    const session = buildSoloPveAiEncounter({
        sessionId: params.binding.runId,
        playerName: params.binding.playerName,
        save: params.save,
        profile,
        now: params.now,
        admin: params.admin,
        difficultyMode: 'AI_FIGHT',
        aiTurnPolicy: SHRINE_AI_POLICY,
        encounter: {
            kind: 'hollow-gate',
            id: `${params.run.seed}:${params.binding.floor}:${params.binding.nodeId}:${params.binding.kind}`,
            sourceId: params.binding.enemyProfileId,
            bindingId: params.binding.runId,
            metadata: {
                floor: params.binding.floor,
                nodeId: params.binding.nodeId,
                combatKind: params.binding.kind,
                augmentId: params.run.chosenAugmentId ?? 'none',
                noRetreat: augment.noRetreat,
                ...(supported ? { namedBossProfileId: named.id } : {}),
                ...(rift && riftCast[rift][2] === params.run.bossProfileId ? { riftCourt: rift } : {}),
            },
        },
        environment: { biome: 'shadow' },
    });
    const wanderer = params.binding.kind === 'battle' ? hollowGateWandererForNode(params.run, params.binding.nodeId) : undefined;
    const corridor = !wanderer && (params.binding.kind === 'battle' || params.binding.kind === 'ambush');
    session.shrineAi = { version: 1, healsUsed: 0, healLimit: params.binding.kind === 'elite' || params.binding.kind === 'boss' ? 2
        : corridor && profile.loadoutId !== 'bruiser' ? 0 : 1,
        ...(corridor ? { supportLimit: 1, supportsUsed: 0 } : {}) };
    if (corridor) session.log.push(profile.loadoutId === 'bruiser'
        ? 'Bruiser stance: close-range pressure and a defensive ward. Clear its ward; keep distance to limit its attacks.'
        : profile.loadoutId === 'burst' ? 'Striker stance: gap-closing attacks and afflictions. Use defensive techniques during its approach; Cleanse active afflictions.'
        : 'Hunter stance: ranged pressure and afflictions. Close distance or move beyond technique range; Cleanse active afflictions.');
    const healText = session.shrineAi.healLimit === 0 ? 'cannot use Basic Heal' : `can use Basic Heal ${session.shrineAi.healLimit === 1 ? 'once' : 'twice'}`;
    session.log.push(`Shrine tactics: ${session.enemy.name} ${healText}. After a support technique it must return to offense for a round. Clear removes active defenses; Cleanse removes afflictions.`);
    // Basic Heal is only part of the shared allowance when the heal limit lets
    // this creature cast it at all (a Bruiser); otherwise the one shared use is
    // a purely defensive technique, and the Basic Heal line above already said so.
    if (corridor) session.log.push(`This creature has one shared use of ${session.shrineAi.healLimit === 0 ? 'a purely defensive technique' : 'Basic Heal or a purely defensive technique'} for the entire fight. Damaging techniques, movement, Clear and Cleanse remain available.`);
    if (wanderer) session.enemy.character.avatarImage = hollowGateWandererArt(wanderer);
    return session;
}
