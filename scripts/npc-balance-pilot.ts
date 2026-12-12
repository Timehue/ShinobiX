/**
 * Balance-sim helper (owner ruling 2026-12-09: sims fight with Rill, piloted by
 * the game's own AI so a weak scripted pilot never reads as a hard NPC).
 *
 * Pilot the PLAYER with the game's own AI, so both sides of a sim think alike.
 *
 * Solo fights: the session is mirrored (Rill becomes the "enemy" side) and the
 * standard PvE planner picks her action at the requested tier; the action is
 * then applied to the real session as the player's. Group fights (tower grid):
 * Rill's actor is handed to the tower AI, the same brain allied mercenaries use.
 */
import { applySoloPveAction, chooseStandardPveEnemyAction } from '../api/solo-pve/_engine.js';
import { enemyTurnPolicy } from '../api/solo-pve/_ai-turn-policy.js';
import { runAiUntilHuman } from '../api/towers/_engine.js';
import { makeRng } from '../api/towers/_sim.js';

export type PilotResult = {
    outcome: string; rounds: number; hp: number; maxHp: number;
    enemyHp: number; enemyMaxHp: number; dealt: number; taken: number;
    log?: string[]; actions: Record<string, number>; fallbacks: number;
};

function mirror(s: any): any {
    const m: any = structuredClone({ ...s, events: [], log: [] });
    m.player = structuredClone(s.enemy);
    m.enemy = structuredClone(s.player);
    m.ap = { player: s.ap.enemy, enemy: s.ap.player };
    m.cooldowns = { player: { ...s.cooldowns.enemy }, enemy: { ...s.cooldowns.player } };
    m.activeSide = 'enemy';
    // Rill's pouch, in the form the enemy item code reads (one entry per charge).
    const inventory: string[] = [];
    for (const [id, n] of Object.entries(s.itemCharges ?? {})) {
        const left = Number(n) - Number(s.itemsUsed?.[id] ?? 0);
        for (let i = 0; i < left; i++) inventory.push(id);
    }
    m.enemy.character = { ...m.enemy.character, inventory, aiRules: [], missionTactics: false };
    delete m.difficultyGuard; delete m.weeklyBossGuard; delete m.bossForms; delete m.bossFormKit;
    delete m.companion; delete m.enemyCompanion; delete m.pendingCompanion; delete m.pendingEnemyCompanion;
    return m;
}

function pilotSolo(initial: any, tier: 'master' | 'standard', retainLog: boolean): PilotResult {
    let s = structuredClone(initial);
    const policy = enemyTurnPolicy(Number(s.player.character.level) || 1, tier === 'master');
    const actions: Record<string, number> = {};
    let fallbacks = 0, guard = 0;
    while (s.status === 'active' && guard++ < 1500) {
        if (s.activeSide !== 'player') throw new Error('enemy side left active after a player action');
        let action: any = null;
        try { action = chooseStandardPveEnemyAction(mirror(s), policy); } catch { action = null; }
        let result = action ? applySoloPveAction(s, action) : null;
        if (!result?.applied) {
            if (action) fallbacks++;
            action = { type: 'wait' };
            result = applySoloPveAction(s, action);
            if (!result.applied) throw new Error(`wait rejected: ${result.reason}`);
        }
        actions[action.type] = (actions[action.type] ?? 0) + 1;
        s = result.session;
    }
    const t = s.legacyTotals ?? {};
    const timedOut = s.status === 'done' && s.player.hp > 0 && s.enemy.hp > 0;
    return { outcome: timedOut ? 'time' : s.outcome ?? 'unfinished', rounds: s.round, hp: s.player.hp, maxHp: s.player.maxHp,
        enemyHp: s.enemy.hp, enemyMaxHp: s.enemy.maxHp, dealt: Number(t.damageDealt ?? 0), taken: Number(t.damageTaken ?? 0),
        actions, fallbacks, ...(retainLog ? { log: s.log } : {}) };
}

function pilotGroupAi(initial: any, retainLog: boolean): PilotResult {
    const s = structuredClone(initial);
    const battle = s.huntCombat.battle;
    const player = battle.actors.find((a: any) => a.id === 'player');
    player.ai = true;
    runAiUntilHuman(battle, battle.encounterFloor, makeRng(battle.seed));
    const enemies = battle.actors.filter((a: any) => a.side === 'enemy');
    const timedOut = battle.status === 'done' && battle.winner !== 'squad' && player.hp > 0;
    return { outcome: battle.status === 'done' ? (battle.winner === 'squad' ? 'win' : timedOut ? 'time' : 'loss') : 'unfinished', rounds: battle.round,
        hp: Math.max(0, player.hp), maxHp: player.maxHp,
        enemyHp: enemies.reduce((n: number, a: any) => n + Math.max(0, a.hp), 0), enemyMaxHp: enemies.reduce((n: number, a: any) => n + a.maxHp, 0),
        dealt: 0, taken: 0, actions: {}, fallbacks: 0, ...(retainLog ? { log: battle.log } : {}) };
}

export function aiPilot(session: any, tier: 'master' | 'standard' = 'master', retainLog = false): PilotResult {
    return session.huntCombat ? pilotGroupAi(session, retainLog) : pilotSolo(session, tier, retainLog);
}
