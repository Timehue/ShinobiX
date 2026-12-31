import type { AdminCombatContent } from '../_admin-content.js';
import { MAX_CHALLENGE_AI_LOADOUT_JUTSU, progressiveOrdinaryAiJutsuIds, resolveAiProfileJutsu, resolvePveGapClosingJutsu, withPveGapClosingJutsu, type AiOpponentJutsu } from '../_ai-opponent-loadout.js';
import { pveChallengeWeapon } from '../_pve-challenge-weapon.js';
import { relevelAiProfile, type RelevelableProfile } from '../_ai-level-curves.js';
import { COMBAT_RESOURCES_V2, v2JutsuCosts } from '../_combat-resources.js';
import {
    pveDifficultyBand,
    pveDifficultyHpMultiplier,
    pveDifficultyStatMultiplier,
    scaleStatsForPveDifficulty,
} from '../_pve-difficulty.js';
import { pveAiMasteryForEncounter } from '../_pve-ai-mastery.js';
import { pveDifficultyGuardEnabled, type PveBandMode } from '../_pve-band-seal.js';
import { perRankStatCap } from '../combat-core/formulas.js';
import { sealCompanionFromSave } from '../combat-core/companion.js';
import { validateServerAiRules } from '../combat-core/ai-authoring.js';
import type { PvpFighter } from '../pvp/session.js';
import { hydrateCharacterFromSave, sealItemCharges } from '../pvp/session.js';
import { createSoloPveSession, type SoloPveEncounter, type SoloPveEnvironment, type SoloPveJutsu, type SoloPveSession } from './_session.js';
import { assertSoloPveLoadoutCompatible } from './_compatibility.js';
import { isBossTransformationPlan, sealSoloPveBossForms } from './_boss-forms.js';
import { soloPveBossTransformationFor } from './_boss-transformation-registry.js';
import { CATALOG_CHALLENGE_WEAPON_POLICY, standardPveAiPlannerDisabled, type SoloPveAiPolicy } from './_ai-turn-policy.js';
import { narrativeEnemyIdentity, narrativeEnemyJutsuIds } from '../../shared/narrative-enemy-identity.js';
import { attachNarrativeGroupCombat } from './_group-combat.js';
import { combatSpawnPositions } from '../combat-core/spawns.js';
import { equipPveAiItems } from '../combat-core/ai-items.js';
import { LOADOUT_CAP_BASE } from '../_entitlements.js';
import { gateNpcBloodlineRank, npcBloodlineKitFor, npcBloodlineRankForProfile, sealNpcBloodline, type NpcBloodlineKit } from '../_npc-bloodlines.js';
import { equipNpcPlayerPouch, npcBodyLevel, npcBossHpMultiplier, npcJutsuMastery, npcPlayerBody } from '../_npc-player-body.js';

export type SoloPveAiProfile = Record<string, unknown> & { id: string };

export type SoloPveAiScaling = {
    level: number;
    statBonus?: number;
    hpFloor?: number;
};

const CANONICAL_COMBAT_STATS = [
    'strength', 'speed', 'intelligence', 'willpower',
    'taijutsuOffense', 'taijutsuDefense',
    'bukijutsuOffense', 'bukijutsuDefense',
    'ninjutsuOffense', 'ninjutsuDefense',
    'genjutsuOffense', 'genjutsuDefense',
] as const;

function finite(value: unknown, fallback: number): number {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}
function integer(value: unknown, min: number, max: number, fallback: number): number {
    return Math.max(min, Math.min(max, Math.floor(finite(value, fallback))));
}

function specialtyForStats(stats: Record<string, number>): string {
    const choices: Array<[string, string]> = [
        ['Taijutsu', 'taijutsuOffense'],
        ['Bukijutsu', 'bukijutsuOffense'],
        ['Ninjutsu', 'ninjutsuOffense'],
        ['Genjutsu', 'genjutsuOffense'],
    ];
    return choices.sort((a, b) => (stats[b[1]] ?? 0) - (stats[a[1]] ?? 0))[0]?.[0] ?? 'Ninjutsu';
}

function fallbackEnemyJutsu(profileId: unknown, level: number, specialty: string): AiOpponentJutsu {
    const cleanId = typeof profileId === 'string'
        ? profileId.replace(/[^A-Za-z0-9:_-]/g, '').slice(0, 64) || 'x'
        : 'x';
    return {
        id: `ai-${cleanId}-signature`,
        name: `${specialty} Signature`,
        type: specialty,
        element: 'None',
        target: 'OPPONENT',
        method: 'SINGLE',
        ap: 60,
        range: specialty === 'Taijutsu' ? 1 : 3,
        effectPower: integer(22 + level * 0.55, 24, 72, 35),
        chakraCost: specialty === 'Taijutsu' || specialty === 'Bukijutsu' ? 0 : 18,
        staminaCost: specialty === 'Taijutsu' || specialty === 'Bukijutsu' ? 18 : 0,
        cooldown: 2,
        tags: [],
    };
}

function fighterFromHydratedCharacter(character: Record<string, unknown>, pos: number, continuousVitals = false): PvpFighter {
    const maxHp = Math.max(1, finite(character.maxHp, 100));
    const maxChakra = Math.max(0, finite(character.maxChakra, 50));
    const maxStamina = Math.max(0, finite(character.maxStamina, 50));
    const currentHp = Math.max(0, Math.min(maxHp, finite(character.hp, maxHp)));
    const currentChakra = Math.max(0, Math.min(maxChakra, finite(character.chakra, maxChakra)));
    const currentStamina = Math.max(0, Math.min(maxStamina, finite(character.stamina, maxStamina)));
    return {
        name: typeof character.name === 'string' ? character.name : 'Shinobi',
        hp: currentHp,
        maxHp,
        // OPEN-WORLD encounters are CONTINUOUS: you bring the chakra and stamina
        // you actually have, and you leave with what is left (owner ruling,
        // 2026-09-08). Instanced and consensual content — a dive, a Spire wave, a
        // story boss, an Academy spar, the weekly boss — stays FRESH-START, which
        // is what `COMBAT_RESOURCES_V2` introduced and what ranked PvP does.
        //
        // ⚠ This seeding is HALF of a pair. `applyAiFightOutcomeToCharacter` only
        // carries chakra/stamina back for a continuous encounter, because carrying
        // them back out of a fresh-start pool is a FAUCET, not a cost: you would
        // enter at 10%, fight on a free full bar and bank the remainder.
        chakra: continuousVitals ? currentChakra : (COMBAT_RESOURCES_V2 ? maxChakra : currentChakra),
        maxChakra,
        stamina: continuousVitals ? currentStamina : (COMBAT_RESOURCES_V2 ? maxStamina : currentStamina),
        maxStamina,
        shield: Math.max(0, Math.min(5_000, finite(character.itemShield, 0))),
        statuses: [],
        character,
        pos,
    };
}

function buildEnemy(profile: SoloPveAiProfile, admin: AdminCombatContent | null, banded: boolean, aiTurnPolicy?: SoloPveAiPolicy, supplementTactics = true, playerBody = supplementTactics,
    story?: { rosterKit?: NpcBloodlineKit; signatureOnly: boolean }): PvpFighter {
    const level = integer(profile.level, 1, 100, 20);
    const rawStats = profile.stats && typeof profile.stats === 'object' ? profile.stats as Record<string, unknown> : {};
    const numericStats: Record<string, number> = {};
    for (const [key, value] of Object.entries(rawStats)) {
        const number = Number(value);
        if (Number.isFinite(number)) numericStats[key] = Math.max(0, Math.floor(number));
    }
    for (const key of CANONICAL_COMBAT_STATS) numericStats[key] = Math.max(0, numericStats[key] ?? 0);
    const scaledStats = banded
        ? scaleStatsForPveDifficulty(numericStats, pveDifficultyStatMultiplier(level))
        : numericStats;
    const stats = perRankStatCap(scaledStats, level);
    const maxHp = Math.max(50, Math.min(5_000_000, Math.floor(
        finite(profile.hp, 240 + level * level * 1.05) * (banded ? pveDifficultyHpMultiplier(level) : 1),
    )));
    const maxChakra = integer(profile.chakra ?? profile.maxChakra, 100, 20_000, 120 + level * 4);
    const maxStamina = integer(profile.stamina ?? profile.maxStamina, 100, 20_000, 120 + level * 4);
    const embeddedJutsu = Array.isArray(profile.jutsu)
        ? profile.jutsu.filter((entry): entry is Record<string, unknown> & { id: string } => !!entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>).id === 'string')
        : [];
    const progressiveIds = embeddedJutsu.length === 0 ? progressiveOrdinaryAiJutsuIds(String(profile.pveTemplateId ?? profile.id), level, profile.pveDifficulty) : null;
    const classifiedChallenge = !!progressiveIds || profile.pveNamedChallenge === true || profile.pveDifficulty === 'final-kage';
    const authoredJutsu = embeddedJutsu.length > 0 ? embeddedJutsu as AiOpponentJutsu[] : resolveAiProfileJutsu(progressiveIds ?? profile.jutsuIds, admin,
        classifiedChallenge ? MAX_CHALLENGE_AI_LOADOUT_JUTSU : undefined);
    const teachMobility = supplementTactics && !story?.signatureOnly;
    const mobility = teachMobility ? resolvePveGapClosingJutsu(admin) : [];
    const taughtKit = teachMobility ? withPveGapClosingJutsu(authoredJutsu, mobility) : authoredJutsu;
    // Progressive ordinary templates use the sealed legal-action planner; their
    // old template rule program referenced the replaced kit. Every other host
    // still validates authored references before adding a rule-free fallback.
    const aiProgram = validateServerAiRules(progressiveIds ? [] : profile.rules, taughtKit.map((entry) => String(entry.id ?? '')).filter(Boolean));
    if (!aiProgram.ok) {
        throw new Error(`AI profile ${profile.id} has an invalid server rule program: ${aiProgram.issues[0]?.message ?? 'invalid rules'}`);
    }
    const specialty = typeof profile.specialty === 'string' ? profile.specialty : specialtyForStats(stats);
    const originalKit = authoredJutsu.length > 0
        ? authoredJutsu
        : [fallbackEnemyJutsu(profile.id, level, specialty)];
    const jutsu = teachMobility ? withPveGapClosingJutsu(originalKit, mobility) : originalKit;
    // Newly taught skills keep their published costs. Skills already present
    // in the authored kit retain the host's pre-existing resource policy.
    const originalIds = new Set(originalKit.map(entry => entry.id));
    const learnedIds = new Set(jutsu.filter(entry => !originalIds.has(entry.id)).map(entry => entry.id));
    const progressiveMastery = ['weaker', 'standard', 'dangerous', 'elite', 'final-kage'].includes(String(profile.pveDifficulty));
    if (supplementTactics && playerBody) {
        return buildPlayerBodyEnemy(profile, admin, { level, specialty, numericStats, jutsu, learnedIds, progressiveMastery, aiProgram: aiProgram.rules, aiTurnPolicy, ...story });
    }
    const mastery = pveAiMasteryForEncounter(level, profile.pveDifficulty);
    const weapon =pveChallengeWeapon(level, profile.pveDifficulty, classifiedChallenge && !!aiTurnPolicy, profile.pveTemplateId ?? profile.id);
    const character: Record<string, unknown> = {
        name: typeof profile.name === 'string' ? profile.name.slice(0, 80) : 'Opponent',
        level,
        ...(typeof profile.pveDifficulty === 'string' ? { pveDifficulty: profile.pveDifficulty } : {}),
        specialty,
        stats,
        ...(weapon ? { equipment: { hand: weapon.id }, pvpItems: [weapon], pveWeaponPolicy: CATALOG_CHALLENGE_WEAPON_POLICY } : {}),
        armorRawDR: Math.max(0, Math.min(1.5, finite(profile.armorRawDR, 0))),
        jutsu: jutsu.map((entry) => {
            const description = profile.missionTactics === true && profile.missionJutsuDescriptions && typeof profile.missionJutsuDescriptions === 'object'
                ? (profile.missionJutsuDescriptions as Record<string, unknown>)[String(entry.id)] : undefined;
            return { ...entry,
                ...(progressiveMastery && COMBAT_RESOURCES_V2 && !learnedIds.has(entry.id) ? v2JutsuCosts(entry, level, specialty) : {}),
                ...(typeof description === 'string' ? { battleDescription: description.slice(0, 300) } : {}) };
        }),
        jutsuMastery: jutsu.map((entry) => ({ jutsuId: entry.id, level: mastery })),
        visual: typeof profile.visual === 'string' ? profile.visual : profile.id,
        ...(typeof profile.avatarImage === 'string' && /^\/(?!\/)[A-Za-z0-9_./-]+\.(?:png|webp|jpe?g)$/i.test(profile.avatarImage) ? { avatarImage: profile.avatarImage } : {}),
        ...(typeof profile.pveDifficultyLabel === 'string' ? { pveDifficultyLabel: profile.pveDifficultyLabel.slice(0, 100) } : {}),
        ...(typeof profile.tacticalTell === 'string' ? { tacticalTell: profile.tacticalTell.slice(0, 500) } : {}),
        ...(profile.isBossAi === true || profile.boss === true ? { boss: true } : {}),
        ...(profile.masterAi === true ? { masterAi: true } : {}),
        ...(aiProgram.rules.length > 0 ? { aiRules: aiProgram.rules } : {}),
        // Persist the policy choice; old sessions retain their original runner.
        ...(profile.missionTactics === true && aiProgram.rules.length > 0 ? { missionTactics: true } : {}),
        // Same rule for the standard-PvE turn planner (./_ai-turn-policy.ts):
        // sealed here, so a fight keeps the runner it started with.
        ...(aiTurnPolicy ? { aiTurnPolicy } : {}),
    };
    // Scripted lessons stay exactly as taught. Modes with their own difficulty
    // curve (OWN_DIFFICULTY_CURVE_KINDS) keep this authored body, with the NPC
    // Bloodline Maker kit (owner ruling 2026-12-10) and the standard NPC pouch.
    const bloodlineRank = supplementTactics ? gateNpcBloodlineRank(npcBloodlineRankForProfile(profile), level) : null;
    if (bloodlineRank) {
        const kit = npcBloodlineKitFor(String(profile.pveTemplateId ?? profile.id), bloodlineRank);
        // A player's loadout cap counts the bloodline inside it: only what fits.
        const room = Math.max(0, LOADOUT_CAP_BASE - (character.jutsu as unknown[]).length);
        const added = sealNpcBloodline(character, kit, { specialty, level }).slice(0, room);
        character.jutsu = [...(character.jutsu as unknown[]), ...added];
        character.jutsuMastery = [...(character.jutsuMastery as unknown[]), ...added.map((entry) => ({ jutsuId: entry.id, level: mastery }))];
    }
    if (supplementTactics) equipPveAiItems(character);
    return {
        name: character.name as string,
        hp: maxHp,
        maxHp,
        chakra: maxChakra,
        maxChakra,
        stamina: maxStamina,
        maxStamina,
        shield: 0,
        statuses: [],
        character,
        pos: 33,
    };
}

/**
 * Modes that seal their own difficulty curve keep their authored enemy: the
 * Endless score attack's waves, the weekly boss's round budget, Hollow Gate's
 * shrine curves, and the First Pact teaching drill.
 */
const OWN_DIFFICULTY_CURVE_KINDS: ReadonlySet<string> = new Set(['endless-wave', 'weekly-boss', 'hollow-gate', 'first-pact-drill']);

/** Hunt beasts and other creatures fight with no weapon item. */
function isBeastProfile(profile: SoloPveAiProfile): boolean {
    return profile.beast === true || String(profile.id).startsWith('hunt-ai-');
}

/**
 * Owner ruling 2026-12-10: an NPC is "an actual player of that level:
 * bloodline, armor, stats, weapon, everything" (../_npc-player-body.ts). Its
 * body is a player save of its tier's level, sealed by the same hydrator a
 * player's is. Its own signature moves lead its loadout, then its Bloodline
 * Maker kit, then catalog jutsu up to a player's loadout. The fight's level,
 * identity, rules, AI policy and boss forms are its own. Bosses and the Kage
 * carry extra HP on top of a player's pool.
 */
function buildPlayerBodyEnemy(profile: SoloPveAiProfile, admin: AdminCombatContent | null, input: {
    level: number;
    specialty: string;
    numericStats: Record<string, number>;
    jutsu: AiOpponentJutsu[];
    learnedIds: Set<string>;
    progressiveMastery: boolean;
    aiProgram: unknown[];
    rosterKit?: NpcBloodlineKit;
    signatureOnly?: boolean;
    aiTurnPolicy?: SoloPveAiPolicy;
}): PvpFighter {
    const { level, specialty } = input;
    const seed = String(profile.pveTemplateId ?? profile.id);
    const bodyLevel = npcBodyLevel(level, profile);
    const bloodlineRank = gateNpcBloodlineRank(npcBloodlineRankForProfile(profile), bodyLevel);
    // The sealed roster may supply an NPC's own moves, never above its level gate.
    const kit = !bloodlineRank ? null : input.rosterKit?.rank === bloodlineRank
        ? input.rosterKit : npcBloodlineKitFor(seed, bloodlineRank);
    const signature = input.jutsu.map((entry) => {
        const description = profile.missionTactics === true && profile.missionJutsuDescriptions && typeof profile.missionJutsuDescriptions === 'object'
            ? (profile.missionJutsuDescriptions as Record<string, unknown>)[String(entry.id)] : undefined;
        return { ...entry,
            ...(input.progressiveMastery && COMBAT_RESOURCES_V2 && !input.learnedIds.has(entry.id) ? v2JutsuCosts(entry, bodyLevel, specialty) : {}),
            ...(typeof description === 'string' ? { battleDescription: description.slice(0, 300) } : {}) };
    });
    const body = npcPlayerBody({
        seed, specialty, bodyLevel, authoredStats: input.numericStats,
        signature: signature as Array<Record<string, unknown> & { id: string }>, bloodline: kit, beast: isBeastProfile(profile), mastery: npcJutsuMastery(bodyLevel, profile), admin,
    });
    const character: Record<string, unknown> = { ...body.character };
    const bloodlineJutsu = kit ? sealNpcBloodline(character, kit, { specialty, level: bodyLevel }) : [];
    const fill = Array.isArray(body.character.jutsu) ? body.character.jutsu as Array<Record<string, unknown>> : [];
    // A player's 14-slot loadout counts the bloodline inside it: the signature
    // stays whole, the bloodline takes the room left, then the catalog fill.
    // A scripted mission kit (no planner sealed: the rollback runner) keeps its
    // authored moves only, so its scripted tells are never displaced.
    const scriptedMissionKit = profile.missionTactics === true && input.aiProgram.length > 0 && !input.aiTurnPolicy;
    // The courier is a peer with a known repertoire, not a rolled NPC.
    // Retain normal level, gear, planner and costs. Their rematch move
    // must not be available as random catalog fill in the first duel.
    const jutsu = scriptedMissionKit || input.signatureOnly ? signature
        : [...signature, ...bloodlineJutsu, ...fill].slice(0, Math.max(LOADOUT_CAP_BASE, signature.length));
    const mastery = npcJutsuMastery(bodyLevel, profile);
    const hasWeapon = (Array.isArray(character.pvpItems) ? character.pvpItems as Array<{ slot?: string }> : []).some((item) => item.slot === 'hand');
    const missionKit = profile.missionTactics === true && input.aiProgram.length > 0;
    const missionScripted = missionKit && !input.aiTurnPolicy;
    const bodyRules = missionKit && !missionScripted
        ? input.aiProgram.filter((rule) => (rule as { action?: unknown })?.action === 'use_specific_jutsu')
        : input.aiProgram;
    Object.assign(character, {
        name: typeof profile.name === 'string' ? profile.name.slice(0, 80) : 'Opponent',
        level,
        npcBodyLevel: bodyLevel,
        ...(typeof profile.pveDifficulty === 'string' ? { pveDifficulty: profile.pveDifficulty } : {}),
        specialty,
        ...(hasWeapon ? { pveWeaponPolicy: CATALOG_CHALLENGE_WEAPON_POLICY } : {}),
        jutsu,
        jutsuMastery: jutsu.map((entry) => ({ jutsuId: String(entry.id), level: mastery })),
        // The catalog part of the loadout, so a group can arm each member like a player.
        npcFillJutsuIds: input.signatureOnly ? [] : fill.map((entry) => String(entry.id)),
        visual: typeof profile.visual === 'string' ? profile.visual : profile.id,
        ...(typeof profile.avatarImage === 'string' && /^\/(?!\/)[A-Za-z0-9_./-]+\.(?:png|webp|jpe?g)$/i.test(profile.avatarImage) ? { avatarImage: profile.avatarImage } : {}),
        ...(typeof profile.pveDifficultyLabel === 'string' ? { pveDifficultyLabel: profile.pveDifficultyLabel.slice(0, 100) } : {}),
        ...(typeof profile.tacticalTell === 'string' ? { tacticalTell: profile.tacticalTell.slice(0, 500) } : {}),
        ...(profile.isBossAi === true || profile.boss === true ? { boss: true } : {}),
        ...(profile.masterAi === true ? { masterAi: true } : {}),
        ...(bodyRules.length > 0 ? { aiRules: bodyRules } : {}),
        // A mission kit's scripted runner only throws basics at a fighter who
        // stands next to it. With a planner sealed, the body fights like a player
        // and the kit keeps its signature jutsu tells (owner ruling 2026-12-10).
        ...(missionScripted ? { missionTactics: true } : {}),
        ...(input.aiTurnPolicy ? { aiTurnPolicy: input.aiTurnPolicy } : {}),
    });
    equipNpcPlayerPouch(character, bodyLevel);
    const maxHp = Math.max(50, Math.min(5_000_000, Math.floor(body.maxHp * npcBossHpMultiplier(profile))));
    return {
        name: character.name as string,
        hp: maxHp,
        maxHp,
        chakra: body.maxChakra,
        maxChakra: body.maxChakra,
        stamina: body.maxStamina,
        maxStamina: body.maxStamina,
        shield: body.itemShield,
        statuses: [],
        character,
        pos: 33,
    };
}

/**
 * Build a generic catalog-AI encounter without a Tower floor/session/store.
 * The caller must resolve the profile and augment forged definitions before
 * invoking this function; all combat fields are then sealed from server data.
 */
export function buildSoloPveAiEncounter(params: {
    sessionId: string;
    playerName: string;
    save: Record<string, unknown>;
    profile: SoloPveAiProfile;
    now: number;
    admin: AdminCombatContent | null;
    /** @deprecated Accepted only for wire compatibility; never combat-authoritative. */
    hostLoadout?: Record<string, unknown>;
    /** Optional fixed kit supplied only by a trusted server-side roster, never a request profile. */
    rosterKit?: NpcBloodlineKit;
    scaling?: SoloPveAiScaling;
    difficultyMode?: PveBandMode | false;
    weeklyBossRoundBudget?: number;
    activeTtlSeconds?: number;
    /** Open-world encounter: seed from current vitals and settle them back. */
    continuousVitals?: boolean;
    /** Consensual spar: settlement writes no HP change and never hospitalizes. */
    spar?: boolean;
    /**
     * The vitals the save STORES, for a caller whose `save` carries idle
     * recovery it projected but did not write back. Settlement charges the
     * fight for anything the save holds below the sealed seed, so the seed must
     * be what the save itself holds: a recovery that was never written would
     * otherwise read as a loss wherever the settle cannot credit recovery
     * (under a battle lock). Each defaults to what the fighter is seeded with.
     */
    storedVitals?: { hp?: unknown; chakra?: unknown; stamina?: unknown };
    encounter?: SoloPveEncounter;
    /** Display-only place name for the battle header (a Coast sector), stamped on the encounter metadata. */
    locationLabel?: string;
    environment?: Partial<SoloPveEnvironment>;
    env?: NodeJS.ProcessEnv;
    /**
     * Opt this STANDARD-PvE encounter into the bracket-scaled turn planner.
     * Only missions, story bosses, the academy spar and generic / world AI
     * fights pass it; DISABLE_PVE_AI_PLANNER=1 seals nothing.
     */
    aiTurnPolicy?: SoloPveAiPolicy;
}): SoloPveSession {
    const saveCharacter = params.save.character && typeof params.save.character === 'object'
        ? params.save.character as Record<string, unknown>
        : null;
    if (!saveCharacter) throw new Error('Cannot build solo PvE without an authoritative player save.');

    const sourceProfile = params.scaling && Number.isFinite(params.scaling.level)
        ? relevelAiProfile(
            params.profile as unknown as RelevelableProfile,
            params.scaling.level,
            params.scaling.statBonus ?? 0,
            params.scaling.hpFloor ?? 0,
            resolveAiProfileJutsu(params.profile.jutsuIds, params.admin),
        ) as unknown as SoloPveAiProfile
        : params.profile;
    const ownIdentity = narrativeEnemyIdentity(sourceProfile.id);
    const identity = ownIdentity ?? narrativeEnemyIdentity(typeof sourceProfile.narrativeIdentityId === 'string' ? sourceProfile.narrativeIdentityId : undefined);
    const identityIds = identity ? narrativeEnemyJutsuIds(identity, sourceProfile.pveNamedChallenge === true && Array.isArray(sourceProfile.jutsuIds) ? sourceProfile.jutsuIds.length : 7) : [];
    const profile = identity ? { ...sourceProfile, avatarImage: identity.portrait,
        ...(ownIdentity ? { visual: sourceProfile.id } : {}),
        jutsuIds: identityIds, rules: sourceProfile.preserveNarrativeRules === true ? sourceProfile.rules : [],
        ...(sourceProfile.tacticalTell ? { tacticalTell: 'Watch this opponent’s active effects. Clear removes visible defenses; Cleanse removes afflictions. Track each technique’s cooldown before committing your next attack.' } : {}),
        jutsu: resolveAiProfileJutsu(identityIds, params.admin, sourceProfile.pveNamedChallenge === true ? MAX_CHALLENGE_AI_LOADOUT_JUTSU : undefined).map((jutsu, index) => ({ ...jutsu,
            ...(identity.moveNames?.[index] ? { name: identity.moveNames[index] } : {}),
            ...(identity.moveDescriptions?.[index] ? { battleDescription: identity.moveDescriptions[index] } : {}),
        })),
    } : sourceProfile;
    const banded = params.difficultyMode === false
        ? false
        : pveDifficultyGuardEnabled(params.difficultyMode ?? 'AI_FIGHT', params.env ?? process.env);
    const hydrated = hydrateCharacterFromSave(
        saveCharacter,
        {},
        params.save,
        params.admin,
    );
    const planner = params.aiTurnPolicy && !standardPveAiPlannerDisabled(params.env ?? process.env) ? params.aiTurnPolicy : undefined;
    // The dummy and authored beginner standoffs teach a fixed sequence: brace,
    // mark, then hold range. Extra attacks/items would bypass those lessons.
    const scriptedTeaching = params.encounter?.kind === 'academy-spar'
        || (profile.missionTactics !== true && pveDifficultyBand(Number(profile.level) || 1) === 'easy'
            && Array.isArray(profile.rules) && profile.rules.some(rule => rule && typeof rule === 'object'
                && rule.condition === 'always' && rule.action === 'end_turn'));
    const enemy = buildEnemy(profile, params.admin, banded, planner, !scriptedTeaching,
        !OWN_DIFFICULTY_CURVE_KINDS.has(String(params.encounter?.kind ?? '')),
        { rosterKit: params.rosterKit, signatureOnly: params.encounter?.kind === 'compact-rival' });
    // A foe who was hurt before this fight began (the Wandering Master, a cornered deserter, a hungry
    // holdout). A player-body NPC's health comes from its level, never from `profile.hp`, so the share
    // is taken here, off the finished body. Only the server-authored modes that name it are affected.
    const opening = Number(profile.openingHpShare);
    if (opening > 0 && opening < 1) enemy.hp = enemy.maxHp = Math.max(1, Math.floor(enemy.maxHp * opening));
    const continuous = params.continuousVitals === true;
    // The continuity and spar flags ride on the ENCOUNTER, so settlement can
    // read them back out of a stored session without a schema change or a
    // second source of truth. `kind` alone cannot carry them: ai-fight-start
    // stamps 'generic-ai' for an explore ambush, a hunt, a practice spar AND a
    // dungeon fight, which do not all share the rules.
    const flags: Record<string, boolean | string> = {
        ...(continuous ? { continuousVitals: true } : {}),
        ...(params.spar === true ? { spar: true } : {}),
        ...(params.locationLabel ? { locationLabel: params.locationLabel } : {}),
    };
    const encounter: SoloPveEncounter = params.encounter
        ? { ...params.encounter, level: Number(enemy.character.level) || params.encounter.level }
        : { kind: 'generic-ai', id: profile.id, sourceId: params.profile.id, level: Number(enemy.character.level) || 1 };
    const spawns = combatSpawnPositions(params.sessionId, { blockedTiles: params.environment?.blockedTiles });
    const player = fighterFromHydratedCharacter(hydrated, spawns.allies[0]!, continuous);
    enemy.pos = spawns.enemies[0]!;
    // Every encounter built here seeds HP from the save's current HP, and a
    // continuous one its chakra and stamina too, so those seeded values ARE
    // what the save held. Settlement charges what the save loses after this on
    // top of what the fight leaves. A fresh-start fight's full chakra and
    // stamina pools are not the save's and are never carried back, so they are
    // not sealed.
    const sealed = (field: 'hp' | 'chakra' | 'stamina'): number => {
        const stored = params.storedVitals?.[field];
        return typeof stored === 'number' && Number.isFinite(stored)
            ? Math.max(0, Math.min(player[field], Math.floor(stored)))
            : player[field];
    };
    const session = createSoloPveSession({
        sessionId: params.sessionId,
        ownerSlug: params.playerName,
        encounter: Object.keys(flags).length > 0
            ? { ...encounter, metadata: { ...(encounter.metadata ?? {}), ...flags } }
            : encounter,
        player,
        seededVitals: continuous
            ? { hp: sealed('hp'), chakra: sealed('chakra'), stamina: sealed('stamina') }
            : { hp: sealed('hp') },
        enemy,
        now: params.now,
        environment: params.environment ?? { biome: 'central' },
        itemCharges: sealItemCharges(hydrated, saveCharacter),
        companion: sealCompanionFromSave(saveCharacter, params.now),
        ...(banded ? { difficultyEnemyLevel: Number(enemy.character.level) || 1 } : {}),
        ...(Number(params.weeklyBossRoundBudget) > 0 ? { weeklyBossRoundBudget: params.weeklyBossRoundBudget } : {}),
        ...(Number(params.activeTtlSeconds) > 0 ? { activeTtlSeconds: params.activeTtlSeconds } : {}),
    });
    // A player-body NPC is capped only in the onboarding band (owner ruling
    // 2026-12-10). Sealed before a group battle copies the guard.
    if (session.difficultyGuard && Number.isFinite(Number(enemy.character.npcBodyLevel))) session.difficultyGuard.playerBody = true;
    attachNarrativeGroupCombat(session, params.profile.id, params.profile.narrativeGroupId);
    sealProfileBossForms(session, profile, params.admin);
    return session;
}

/**
 * A profile that carries `bossTransformation` transforms mid-fight. The forms'
 * new techniques are resolved now, with the same cost policy as the boss's
 * opening kit, so the fight never reads the live catalog again.
 */
function sealProfileBossForms(session: SoloPveSession, profile: SoloPveAiProfile, admin: AdminCombatContent | null): void {
    const plan = profile.bossTransformation ?? soloPveBossTransformationFor(session.encounter.kind, profile.id);
    if (!isBossTransformationPlan(plan) || session.huntCombat) return;
    const enemy = session.enemy.character;
    const level = Number(enemy.level) || 1;
    const specialty = String(enemy.specialty ?? '');
    const progressiveMastery = ['weaker', 'standard', 'dangerous', 'elite', 'final-kage'].includes(String(profile.pveDifficulty));
    const ids = [...new Set(plan.phases.flatMap(phase => phase.moveset?.add ?? []))];
    const learned = resolveAiProfileJutsu(ids, admin).map(entry => ({
        ...entry,
        ...(progressiveMastery && COMBAT_RESOURCES_V2 ? v2JutsuCosts(entry, level, specialty) : {}),
    })) as SoloPveJutsu[];
    assertSoloPveLoadoutCompatible({ ...enemy, jutsu: learned });
    // A player-body boss's forms learn at the body's own jutsu level.
    const bodyLevel = Number(enemy.npcBodyLevel);
    const mastery = Number.isFinite(bodyLevel) ? npcJutsuMastery(bodyLevel, profile) : pveAiMasteryForEncounter(level, profile.pveDifficulty);
    sealSoloPveBossForms(session, plan, learned, mastery);
}
