import { narrativeGroupFor } from '../../shared/narrative-groups.js';
import { resolveAiProfileJutsu, withPveGapClosingJutsu } from '../_ai-opponent-loadout.js';
import type { AiOpponentJutsu } from '../_ai-opponent-loadout.js';
import type { SoloPveSession } from './_session.js';
import { projectHuntCombat } from './_hunt-combat.js';
import { createTowerSession, type TowerActor } from '../towers/_tower-session.js';
import { runAiUntilHuman, startRound } from '../towers/_engine.js';
import { makeRng } from '../towers/_sim.js';
import type { TowerFloor } from '../towers/_floor-catalog.js';
import { narrativeEnemyIdentity } from '../../shared/narrative-enemy-identity.js';
import { combatFormationPositions } from '../combat-core/spawns.js';
import { pveAiItemCharges, distributePveAiItems } from '../combat-core/ai-items.js';
import { LOADOUT_CAP_BASE } from '../_entitlements.js';
import { COMBAT_RESOURCES_V2, v2JutsuCosts } from '../_combat-resources.js';
import { npcCatalogFill } from '../_npc-player-body.js';

/**
 * How a group shares one NPC's offense: each member gets
 * `offense × scale × share^exponent`, where `share` is its weight's part of
 * the group. HP is split exactly; offense is split more gently (exponent < 1),
 * because a hit's damage does not scale linearly with offense.
 */
export const GROUP_OFFENSE_SPLIT: { scale: number; exponent: number } = { scale: 1.3, exponent: 1 };

/**
 * A player-body group's total HP, as a multiple of one player's pool of its
 * level, shared by weight. Each member hits like a player, so the group
 * carries less HP than one player per member (tuned with level-matched Rill).
 * Road, quest, patrol and crisis groups carry 1.5 pools. Story chapter squads
 * (`story-ai-*`) are led by a chapter boss whose pool already carries the boss
 * multiplier (NPC_BOSS_HP_MULTIPLIER.boss 1.75), so 0.86 keeps them near 1.5.
 */
export const GROUP_PLAYER_BODY_HP_SCALE = { value: 1.5, story: 0.86 };

/**
 * A player-body group's combined damage, as a multiple of one player's. Each
 * member keeps a player's stats, kit and mastery; its outgoing damage factor is
 * this value times its weight's share of the group.
 */
export const GROUP_PLAYER_BODY_DAMAGE = { value: 1 };

/** An additive embedded battlefield: the original solo record still owns auth,
 * action receipts, expiry, inventory costs and its mode's existing reward. */
export function attachNarrativeGroupCombat(session: SoloPveSession, profileId: string, variant?: unknown): void {
    const group = narrativeGroupFor(profileId, variant, session.enemy.name);
    if (!group || session.huntCombat) return;
    const spawns = combatFormationPositions(session.sessionId, { allies: [62],
        enemies: [44, 92, 20, 18, 42, 66, 90, 114, 22, 46, 70, 94, 118].slice(0, group.members.length),
        blockedTiles: session.environment.blockedTiles });
    const player: TowerActor = { ...structuredClone(session.player), id: 'player', side: 'squad', ownerSlug: session.ownerSlug,
        ai: false, pos: spawns.allies[0]!, cooldowns: {}, itemCharges: { ...session.itemCharges }, itemsUsed: {} };
    const base = session.enemy;
    const stats = base.character.stats as Record<string, number>;
    const specialty = String(base.character.specialty).toLowerCase();
    const offense = Number(stats[`${specialty}Offense`]) || 1000;
    const defense = Number(stats[`${specialty}Defense`]) || 800;
    const totalWeight = group.members.reduce((n, m) => n + m.weight, 0);
    // Owner ruling 2026-12-10: an NPC built as a real player of its level
    // (`npcBodyLevel`) fields members who are players of that level too: the
    // body's stats, mastery and catalog loadout around their own moves. Only
    // the HP is shared. Older bodies keep the original split.
    const playerBody = Number.isFinite(Number(base.character.npcBodyLevel));
    // Squad members carry the attack part of the body's catalog kit: each hits
    // for only its share, so a soldier spending turns on setups is a wasted seat.
    const fill = playerBody && Array.isArray(base.character.npcFillJutsuIds)
        ? ((base.character.jutsu ?? []) as AiOpponentJutsu[]).filter(j => (base.character.npcFillJutsuIds as string[]).includes(j.id)
            && Number(j.effectPower) > 0)
        : [];
    const bodyMastery = playerBody
        ? Math.max(0, ...((base.character.jutsuMastery ?? []) as Array<{ level?: number }>).map(m => Number(m.level) || 0))
        : 0;
    const groupHpScale = profileId.startsWith('story-ai-') ? GROUP_PLAYER_BODY_HP_SCALE.story : GROUP_PLAYER_BODY_HP_SCALE.value;
    const groupHp = playerBody ? Math.max(1, Math.floor(base.maxHp * groupHpScale)) : base.maxHp;
    let remainingHp = groupHp;
    const enemies = group.members.map((member, i): TowerActor => {
        const identity = narrativeEnemyIdentity(member.visual);
        const own = withPveGapClosingJutsu(resolveAiProfileJutsu(member.jutsuIds).map((j, index) => ({ ...j,
            ...(identity?.moveNames?.[index] ? { name: identity.moveNames[index] } : {}),
            ...(identity?.moveDescriptions?.[index] ? { battleDescription: identity.moveDescriptions[index] } : {}) })),
            (base.character.jutsu ?? []) as AiOpponentJutsu[]);
        // A soldier's own catalog attacks, the strongest of the body's school
        // and elements, at a player's costs, up to a full loadout.
        const soldierFill = playerBody
            ? resolveAiProfileJutsu(npcCatalogFill(String(base.character.specialty ?? 'Ninjutsu'),
                (base.character.elements ?? []) as string[], new Set([...own, ...fill].map(j => j.id)),
                LOADOUT_CAP_BASE - own.length - fill.length, own, { attacksOnly: true }))
                .map(j => COMBAT_RESOURCES_V2 ? { ...j, ...v2JutsuCosts(j, Number(base.character.npcBodyLevel), String(base.character.specialty ?? 'Ninjutsu')) } : j)
            : [];
        const jutsu = [...own, ...[...fill, ...soldierFill].filter(j => !own.some(o => o.id === j.id))].slice(0, Math.max(own.length, LOADOUT_CAP_BASE));
        const memberStats = { ...stats };
        if (!playerBody) {
            // Share the previous encounter's health and offensive pressure across
            // actual bodies. Never duplicate a full-strength boss for each guard.
            const share = member.weight / totalWeight;
            for (const school of ['ninjutsu', 'taijutsu', 'bukijutsu', 'genjutsu']) {
                memberStats[`${school}Offense`] = Math.max(1, Math.floor(offense * GROUP_OFFENSE_SPLIT.scale * share ** GROUP_OFFENSE_SPLIT.exponent));
                memberStats[`${school}Defense`] = Math.max(1, Math.floor(defense * .8));
            }
        }
        const hp = i === group.members.length - 1 ? remainingHp : Math.max(1, Math.floor(groupHp * member.weight / totalWeight));
        remainingHp -= hp;
        return { ...structuredClone(base), id: member.id, name: member.name, side: 'enemy', ownerSlug: null, ai: true,
            hp, maxHp: hp, pos: spawns.enemies[i]!, cooldowns: {}, itemCharges: pveAiItemCharges(base.character), itemsUsed: {},
            // One body's item shield, shared like its HP (never one per member).
            ...(playerBody ? { shield: Math.floor((Number(base.shield) || 0) * member.weight / totalWeight) } : {}),
            character: { ...structuredClone(base.character), name: member.name, visual: member.visual, avatarImage: member.portrait,
                specialty: member.specialty, stats: memberStats, jutsu, jutsuMastery: jutsu.map(j => ({ jutsuId: j.id, level: bodyMastery })),
                aiRules: [], missionTactics: false, boss: false,
                tacticalTell: 'Each opponent has separate health and takes their own turn. Defeat every member of this group to win.',
                // Existing resolver and damage previews both consume this sealed
                // outgoing factor. HP, turns and catalog effects stay independent.
                // A player-body group shares ONE player's damage output by weight
                // (times GROUP_PLAYER_BODY_DAMAGE), however many members act. The
                // group's authored damageScale compensated the old split and is
                // not stacked on top.
                towerDmgScale: playerBody ? GROUP_PLAYER_BODY_DAMAGE.value * member.weight / totalWeight : group.damageScale ?? 1,
                aiRole: member.specialty === 'Genjutsu' ? 'controller' : 'skirmisher' } };
    });
    distributePveAiItems(enemies, pveAiItemCharges(base.character));
    const floor: TowerFloor = { id: Number(base.character.level) || 1, name: group.name ?? base.name,
        biome: session.environment.biome as TowerFloor['biome'], objective: 'defeat-all', roundBudget: 30,
        map: { width: 12, height: 10 }, fieldRule: { kind: 'none' }, enemies: [], firstClearReward: {}, balanceFor: 1,
        briefing: { situation: `${enemies.length} opponents fight together, each with their own health and turn.`,
            tactics: ['Select any opponent to target them. Defeat every opponent to win.'], warnings: [] } };
    const battle = createTowerSession({ towerId: 'narrative-group', runId: session.sessionId, floor: floor.id, seed: floor.id,
        partySize: 1, now: session.createdAt, actors: [player, ...enemies], objectiveKind: 'defeat-all',
        map: { ...floor.map, biome: floor.biome, blockedTiles: [...session.environment.blockedTiles], hazardTiles: [], objectiveTiles: [] } });
    battle.encounterFloor = floor;
    battle.floorProvenance = { kind: 'embedded', mintedBy: 'authoritative-pve', contentVersion: 'narrative-groups.2', floorId: floor.id };
    if (session.pendingCompanion) battle.pendingCompanion = structuredClone(session.pendingCompanion);
    if (session.difficultyGuard) battle.pveGuard = { enemyLevel: session.difficultyGuard.enemyLevel, turnStartHp: {}, dealtThisTurn: {},
        ...(session.difficultyGuard.playerBody ? { playerBody: true } : {}) };
    battle.weather = { positiveElement: session.environment.weatherPositiveElement, negativeElement: session.environment.weatherNegativeElement };
    session.huntCombat = { purpose: 'narrative-group', groupId: group.id, requiredEnemyIds: enemies.map(a => a.id),
        formation: { version: 1, kind: 'pack', count: enemies.length }, battle };
    battle.log.push(`${floor.name}: ${enemies.map(a => a.name).join(', ')}. Defeat every opponent to win.`);
    startRound(battle);
    player.chakra = session.player.chakra; player.stamina = session.player.stamina;
    runAiUntilHuman(battle, floor, makeRng(battle.seed));
    projectHuntCombat(session);
}
