/**
 * A Catacombs mob's combat fight (owner rulings of 2026-12-03).
 *
 * "Mob fight is like a normal combat fight up to 5 levels higher or lower then
 * player level random roll." The fighters against one to three of the mob on the Tower engine,
 * built the way the Sunscar ambush builds its raiders: an existing AI kit,
 * re-levelled by the game's own curves. Like a boss fight, it is seated at the
 * health the fighter carries in the run and it never writes to a save.
 */
import type { AdminCombatContent } from '../_admin-content.js';
import { relevelAiProfile, type RelevelableProfile } from '../_ai-level-curves.js';
import { resolveAiProfileJutsu, type AiOpponentJutsu } from '../_ai-opponent-loadout.js';
import { builtinAiProfile } from '../_ai-profile-catalog.js';
import { applyAiMasteryToActor } from '../_pve-ai-mastery.js';
import { sealPveDifficultyBand } from '../_pve-band-seal.js';
import { pveAiItemCharges } from '../combat-core/ai-items.js';
import { initializeTowerTactics } from '../towers/_combat-tactics.js';
import { buildTowerEncounter, type SquadMemberInput } from '../towers/_encounter.js';
import type { EnemyTemplate } from '../towers/_enemy-templates.js';
import { towerArenaMap, type TowerFloor } from '../towers/_floor-catalog.js';
import type { TowerSession } from '../towers/_tower-session.js';
import { CATACOMBS_MOB_LOOKS } from '../../shared/catacombs-mobs.js';
import { COMBAT_MAX_ROUNDS as MAX_ROUNDS } from '../../shared/combat-limits.js';
import { CATACOMBS_TOWER_ID } from './_bosses.js';

/** Reserved beside the Catacombs bosses (9600+). Never in the public catalog. */
export const CATACOMBS_MOB_FLOOR_ID = 9_650;
/** Owner ruling: the mob's level is the player's, give or take up to this many. */
export const CATACOMBS_MOB_LEVEL_SPREAD = 5;
/** DRAFT, not owner-approved: a mob's health and stats as shares of the level curve. */
export const CATACOMBS_MOB_HP_SHARE = 0.7;
export const CATACOMBS_MOB_STAT_SHARE = 0.8;
/**
 * Owner ruling 2026-12-06: a mob fight has no round limit of its own (it had 12). It runs to the
 * length every fight in the game is allowed, which the engine enforces.
 */
export const CATACOMBS_MOB_ROUND_CAP = MAX_ROUNDS;

/** The existing AI kit each combat look fights with. */
export const CATACOMBS_MOB_KITS: Record<string, { profile: string; role: string; targetMode: 'lowest-hp' | 'squishiest' | 'support' }> = {
    robber: { profile: 'builtin-ai-rogue-ninja', role: 'bruiser', targetMode: 'lowest-hp' },
    stalker: { profile: 'builtin-ai-shadow-weaver', role: 'skirmisher', targetMode: 'lowest-hp' },
    wraith: { profile: 'builtin-ai-mist-sentinel', role: 'controller', targetMode: 'lowest-hp' },
};
const FALLBACK_LOOK = 'robber';

/** The mob's level for this fighter: `roll` is a whole number from -spread to +spread. */
export function catacombsMobLevel(playerLevel: number, roll: number): number {
    const spread = Math.max(-CATACOMBS_MOB_LEVEL_SPREAD, Math.min(CATACOMBS_MOB_LEVEL_SPREAD, Math.trunc(roll)));
    return Math.max(1, Math.min(100, Math.floor(playerLevel || 1) + spread));
}

const SPECIALTIES = ['Taijutsu', 'Bukijutsu', 'Genjutsu', 'Ninjutsu'] as const;

/**
 * Build the sealed fight: the fighters against one to three of the mob. A look with no combat kit of its own (a
 * card or pet mob fought as combat) uses the grave robber's kit under its own name.
 * The caller starts the first round and writes the session.
 */
export function buildCatacombsMobEncounter(input: {
    look: string;
    mobId: string;
    level: number;
    floor: number;
    catacombsRunId: string;
    /** The member it caught, then any teammates who joined. */
    squad: SquadMemberInput[];
    /** Health each fighter carries in the run, by slug. */
    entryHp?: Record<string, number | undefined>;
    /** How many of the mob there are (owner ruling: 1 to 3). */
    count?: number;
    runId: string;
    seed: number;
    now: number;
    admin: AdminCombatContent | null;
    gapClosingJutsu?: readonly AiOpponentJutsu[];
}): TowerSession {
    const look = CATACOMBS_MOB_LOOKS[input.look] ?? CATACOMBS_MOB_LOOKS[FALLBACK_LOOK]!;
    const kit = CATACOMBS_MOB_KITS[input.look] ?? CATACOMBS_MOB_KITS[FALLBACK_LOOK]!;
    const base = builtinAiProfile(kit.profile);
    if (!base) throw new Error(`Catacombs mob kit is missing: ${kit.profile}`);
    const loadout = resolveAiProfileJutsu(base.jutsuIds, input.admin);
    const profile = relevelAiProfile(structuredClone(base) as unknown as RelevelableProfile, input.level, 0, 0, loadout);
    const specialty = SPECIALTIES.find((name) => name === String(profile.specialty)) ?? 'Ninjutsu';
    const template: EnemyTemplate = {
        name: look.name,
        specialty,
        level: profile.level,
        hp: Math.max(200, Math.floor(Number(profile.hp) * CATACOMBS_MOB_HP_SHARE)),
        maxChakra: Math.max(60, Math.floor(Number(profile.chakra) * 0.7)),
        maxStamina: Math.max(60, Math.floor(Number(profile.stamina) * 0.7)),
        stats: Object.fromEntries(Object.entries(profile.stats).map(([key, value]) => [key, Math.max(1, Math.floor(Number(value) * CATACOMBS_MOB_STAT_SHARE))])),
        visual: look.visual,
        role: kit.role,
        targetMode: kit.targetMode,
        jutsu: resolveAiProfileJutsu(profile.jutsuIds, input.admin),
    } as EnemyTemplate;
    const aiId = `catacombs-mob-${input.look}`;
    const floor: TowerFloor = {
        id: CATACOMBS_MOB_FLOOR_ID,
        name: look.name,
        // The lit stone crypt floor the upper bosses use; the dark one hid the fighters (owner, 2026-12-06).
        biome: 'central',
        objective: 'defeat-all',
        roundBudget: CATACOMBS_MOB_ROUND_CAP,
        // Owner ruling 2026-12-06: the fight should look like a Battle Tower fight. The early Tower floors
        // use this arena; the wider one drew the fighters small.
        map: towerArenaMap('compact'),
        fieldRule: { kind: 'none' },
        enemies: [{ aiId, count: Math.max(1, Math.min(3, Math.floor(input.count ?? 1))) }],
        terrainPillars: 4,
        balanceFor: input.squad.length,
        firstClearReward: {},
        chapter: 0,
        chapterTitle: 'The Catacombs',
        chapterSubtitle: `Floor ${input.floor}`,
        chapterSummary: `${look.name} has caught you between the galleries.`,
        briefing: {
            situation: `${look.name} (level ${profile.level}) has caught you.`,
            tactics: ['Health you lose here stays lost for the rest of the run.'],
            warnings: ['Lose, and you are knocked out to this floor\'s stairs for a minute.'],
        },
    } as TowerFloor;
    const session = buildTowerEncounter({
        floor, squad: input.squad, runId: input.runId, seed: input.seed, partySize: input.squad.length, now: input.now,
        towerId: CATACOMBS_TOWER_ID, embedFloor: true, enemyTemplates: { [aiId]: template },
        gapClosingJutsu: input.gapClosingJutsu ? [...input.gapClosingJutsu] : undefined,
    });
    // This entry point bypasses Tower start's seals, as the Catacombs bosses do.
    initializeTowerTactics(session);
    delete session.towerTactics!.signature;
    for (const actor of session.actors) {
        if (actor.side === 'enemy') {
            applyAiMasteryToActor(actor);
            actor.itemCharges = pveAiItemCharges(actor.character);
        } else {
            const hp = actor.ai || !actor.ownerSlug ? undefined : input.entryHp?.[actor.ownerSlug];
            if (hp !== undefined && Number.isFinite(hp)) actor.hp = Math.max(1, Math.min(actor.maxHp, Math.floor(hp)));
        }
    }
    sealPveDifficultyBand(session, { mode: 'TOWER', scaleHp: false, scaleStats: false });
    session.catacombs = { runId: input.catacombsRunId, floor: input.floor, mobId: input.mobId };
    return session;
}
