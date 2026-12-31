/*
 * Balance sim for the world event and mission fights: the bandit holdout's
 * assault, the wandering master, the weekly captain and the single-fight modes.
 *
 *   node --import tsx scripts/world-event-fight-sim.ts [levels, e.g. 20,50,100] [name filter]
 *
 * The player is Rill (scripts/maxed-fighter-fixture.ts), scaled to each level,
 * and is piloted by the game's own planner at its master tier through a mirrored
 * copy of the session, never by a hand-written bot. The engine is deterministic,
 * so the variation comes from the session id, which draws the spawn tiles.
 */
import { buildSoloPveAiEncounter } from '../api/solo-pve/_ai-encounter.js';
import { STANDARD_PVE_AI_POLICY, enemyTurnPolicy, CATALOG_CHALLENGE_WEAPON_POLICY } from '../api/solo-pve/_ai-turn-policy.js';
import { applySoloPveAction, chooseStandardPveEnemyAction } from '../api/solo-pve/_engine.js';
import type { SoloPveAction, SoloPveSession } from '../api/solo-pve/_session.js';
import { worldRuntimeAiProfile } from '../api/missions/_world-ai-fight.js';
import { ITEM_CATALOG } from '../api/pvp/_item-catalog.js';
import { HOLDOUT_GUARD_HP_SHARE, HOLDOUT_HUNGRY_HP_CUT, holdoutBossPlan, HOLDOUT_BOSS_LEVEL_OFFSET, HOLDOUT_BOSS_STAT_BONUS, HOLDOUT_GUARD_STAT_BONUS, HOLDOUT_LOOKOUT_LEVEL_OFFSET, HOLDOUT_LOOKOUT_STAT_BONUS } from '../shared/bandit-holdout.js';
import { MASTERS, MASTER_IDS, MASTER_LAST_STAT_BONUS, MASTER_LEVEL_OFFSET, MASTER_ROAD_STAT_BONUS, masterPlan, masterStrongAt } from '../shared/wandering-master.js';
import { WKOP_CAPTAIN, WKOP_GUARD, wkopCaptainForms } from '../shared/weekly-operation.js';
import type { BossTransformationPlan } from '../shared/boss-transformations.js';
import { maxedSaveAtLevel } from './maxed-fighter-fixture.js';

type Foe = { name: string; loadout: Parameters<typeof worldRuntimeAiProfile>[4]; offset: number; bonus: number; challenge: boolean; hpShare?: number; forms?: BossTransformationPlan };
type Run = { won: boolean; left: number; foeLeft: number; rounds: number };

const policy = enemyTurnPolicy(100, true);

/** The planner's view with the player as its "enemy". Only this copy is changed. */
function mirrored(session: SoloPveSession, avoid: SoloPveAction[]): SoloPveSession {
    const view = structuredClone(session) as SoloPveSession & Record<string, any>;
    const swap = <T,>(pair: { player: T; enemy: T }) => ({ player: pair.enemy, enemy: pair.player });
    [view.player, view.enemy] = [view.enemy, view.player];
    view.ap = swap(view.ap); view.cooldowns = swap(view.cooldowns);
    view.activeSide = 'enemy';
    delete view.difficultyGuard; delete view.companion; delete view.enemyCompanion;
    view.encounter = { kind: 'npc-duel', id: 'mirror' } as never;
    const character = view.enemy.character as Record<string, any>;
    character.pvpPeerAi = true; character.pveWeaponPolicy = CATALOG_CHALLENGE_WEAPON_POLICY;
    const charges = session.itemCharges as Record<string, number>;
    character.inventory = Object.entries(charges).flatMap(([id, count]) => Array.from({ length: Math.max(0, Math.floor(Number(count) || 0)) }, () => id));
    const items = Array.isArray(character.pvpItems) ? [...character.pvpItems] : [];
    for (const id of new Set([...Object.values(character.equipment ?? {}) as string[], ...Object.keys(charges)])) {
        if (id && !items.some((item) => item?.id === id) && ITEM_CATALOG[id]) items.push(structuredClone(ITEM_CATALOG[id]!));
    }
    character.pvpItems = items;
    for (const move of avoid as Array<Record<string, any>>) {
        if (move.type === 'jutsu') view.cooldowns.enemy[move.jutsuId] = 99;
        else if (move.type === 'item' || move.type === 'weapon') {
            view.itemCharges[move.itemId] = 0;
            character.inventory = character.inventory.filter((id: string) => id !== move.itemId);
            view.cooldowns.enemy[`${move.type}:${move.itemId}`] = 99;
        } else if (move.type === 'move') view.environment.blockedTiles = [...(view.environment.blockedTiles ?? []), move.tile];
        else view.cooldowns.enemy[move.type] = 99;
    }
    return view;
}

function fight(level: number, foe: Foe, seed: number, hpShare: number): Run {
    const save = maxedSaveAtLevel(level, true, 'Taijutsu');
    const character = save.character as Record<string, any>;
    character.name = 'Rill';
    character.hp = Math.max(1, Math.round(character.maxHp * hpShare));
    delete character.pets;
    const base = worldRuntimeAiProfile(`sim-${foe.loadout}`, foe.name, level + foe.offset, foe.bonus, foe.loadout, foe.challenge);
    const profile = { ...base, ...(foe.hpShare !== undefined ? { openingHpShare: foe.hpShare } : {}), ...(foe.forms ? { bossTransformation: foe.forms } : {}) };
    let session = buildSoloPveAiEncounter({
        sessionId: `sim-${level}-${seed}`, playerName: 'rill', save, profile, now: 1, admin: null, continuousVitals: true,
        encounter: { kind: 'world-ai', id: 'holdout', sourceId: 'sim' } as never, environment: { biome: 'forest' as never }, aiTurnPolicy: STANDARD_PVE_AI_POLICY,
    });
    for (let guard = 0; session.status === 'active' && guard < 600; guard += 1) {
        const avoid: SoloPveAction[] = [];
        for (;;) {
            const action = avoid.length > 5 ? { type: 'wait' } as SoloPveAction : chooseStandardPveEnemyAction(mirrored(session, avoid), policy) ?? { type: 'wait' } as SoloPveAction;
            const result = applySoloPveAction(session, action);
            if (result.applied) { session = result.session; break; }
            if (action.type === 'wait') throw new Error(`stuck: ${result.reason}`);
            avoid.push(action);
        }
    }
    return { won: session.winner === 'player', left: Math.max(0, session.player.hp) / session.player.maxHp, foeLeft: Math.max(0, session.enemy.hp) / session.enemy.maxHp, rounds: session.round };
}

const SEEDS = 6;
const pct = (share: number) => `${Math.round(share * 100)}%`.padStart(4);
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
function report(label: string, runs: Run[]) {
    const wins = runs.filter((run) => run.won);
    console.log(`  ${label.padEnd(46)} ${wins.length}/${runs.length} won  health left ${pct(mean(wins.map((run) => run.left)))}  rounds ${mean(runs.map((run) => run.rounds)).toFixed(1).padStart(4)}${wins.length < runs.length ? `  foe left on a loss ${pct(mean(runs.filter((run) => !run.won).map((run) => run.foeLeft)))}` : ''}`);
}

const levels = (process.argv[2] ?? '12,30,50,75,100').split(',').map(Number);
const only = process.argv[3] ?? '';
const fed = (supply: boolean) => supply ? 1 : 1 - HOLDOUT_HUNGRY_HP_CUT;
const gate = (supply: boolean): Foe => ({ name: 'Gate', loadout: 'bruiser', offset: 0, bonus: HOLDOUT_GUARD_STAT_BONUS, hpShare: HOLDOUT_GUARD_HP_SHARE * fed(supply), challenge: false });
const lookout = (supply: boolean): Foe => ({ name: 'Lookout', loadout: 'burst', offset: HOLDOUT_LOOKOUT_LEVEL_OFFSET, bonus: HOLDOUT_LOOKOUT_STAT_BONUS, hpShare: HOLDOUT_GUARD_HP_SHARE * fed(supply), challenge: false });
const chief = (supply: boolean, powder: boolean): Foe => ({ name: 'Kurogane', loadout: 'boss', offset: HOLDOUT_BOSS_LEVEL_OFFSET, bonus: HOLDOUT_BOSS_STAT_BONUS, hpShare: fed(supply), challenge: true, forms: holdoutBossPlan(powder) });

for (const level of levels) {
    console.log(`level ${level}`);
    const one = (label: string, foe: Foe) => { if (label.includes(only)) report(label, Array.from({ length: SEEDS }, (_, seed) => fight(level, foe, seed, 1))); };
    one('holdout gate guard, stocked', gate(true));
    one('holdout lookout, stocked', lookout(true));
    one('holdout chief, nothing sabotaged', chief(true, true));
    one('holdout chief, all sabotaged', chief(false, false));
    // An assault with no healing between its fights: health carries from each to the next.
    for (const [label, stages] of [
        ['holdout assault in one go, untouched', [gate(true), gate(true), lookout(true), lookout(true), chief(true, true)]],
        ['holdout assault in one go, all sabotaged', [gate(false), gate(false), chief(false, false)]],
    ] as const) {
        if (!label.includes(only)) continue;
        const runs = Array.from({ length: SEEDS }, (_, seed) => {
            let share = 1, last: Run = { won: false, left: 0, foeLeft: 1, rounds: 0 }, cleared = 0;
            for (const stage of stages) { last = fight(level, stage, seed * 10 + cleared, share); if (!last.won) break; cleared += 1; share = last.left; }
            return { ...last, cleared };
        });
        console.log(`  ${label.padEnd(46)} ${runs.filter((run) => run.won).length}/${SEEDS} cleared  fights won ${mean(runs.map((run) => run.cleared)).toFixed(1)} of ${stages.length}`);
    }
    for (const who of MASTER_IDS) {
        const of = MASTERS[who], strong = masterStrongAt(who, 'cards') ? 'cards' as const : 'pets' as const, weak = strong === 'cards' ? 'pets' as const : 'cards' as const;
        one(`master ${of.short}, on the road`, { name: of.name, loadout: of.archetype, offset: MASTER_LEVEL_OFFSET, bonus: MASTER_ROAD_STAT_BONUS, challenge: true, hpShare: 0.5 });
        one(`master ${of.short}, last, strong table won`, { name: of.name, loadout: of.archetype, offset: MASTER_LEVEL_OFFSET, bonus: MASTER_LAST_STAT_BONUS, challenge: true, hpShare: 0.3, forms: masterPlan(who, strong) });
        one(`master ${of.short}, last, weak table won`, { name: of.name, loadout: of.archetype, offset: MASTER_LEVEL_OFFSET, bonus: MASTER_LAST_STAT_BONUS, challenge: true, hpShare: 0.45, forms: masterPlan(who, weak) });
    }
    one('weekly outer guard', { name: 'Guard', loadout: 'bruiser', offset: WKOP_GUARD.levelOffset, bonus: WKOP_GUARD.statBonus, challenge: true });
    // Without his Hold, which a writ breaks: the two-form captain is the harder one.
    one('weekly captain, two forms', { name: 'Captain', loadout: 'boss', offset: WKOP_CAPTAIN.levelOffset, bonus: WKOP_CAPTAIN.statBonus, challenge: true, forms: wkopCaptainForms('2026-W52', 2) });
}
