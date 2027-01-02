/*
 * Balance sim for the seven Hollow Rift bosses.
 *
 *   node --import tsx scripts/rift-boss-balance-sim.ts [rift filter] [levels, e.g. 12,19,29] [kit|rill] [seeds]
 *
 * Every fight is built by the live factory (api/hollow-gate/_encounter.ts) and
 * played on the live engine. Two prepared players take each boss on:
 *
 *   kit    what a level can really field: its earned stats focused on one
 *          school, its best legal armor and weapon, a Bloodline Maker
 *          kit (B rank, or A rank from level 30), catalog jutsu of its school
 *          and elements at the level's mastery cap, and the pouch slots its
 *          level has opened;
 *   rill   the owner's own character scaled to the level
 *          (scripts/maxed-fighter-fixture.ts): her 15 jutsu and her own forged
 *          bloodline (counted as B rank below level 30) over the same stats,
 *          gear and pouch slots.
 *
 * Both are piloted by the game's own planner at its master tier through a
 * mirrored copy of the session, and use the pouch as a prepared player does:
 * pills early, a potion or Basic Heal when hurt. The engine is deterministic,
 * so the variation comes from the school, the augment and the run seed, which
 * draws the spawn tiles. A person who plays better or worse than the planner
 * will win more or less often than this.
 */
import { pathToFileURL } from 'node:url';
import { buildHollowGateSoloPveEncounter } from '../api/hollow-gate/_encounter.js';
import { loadAiFightProfile } from '../api/missions/_ai-fight-encounter.js';
import { RIFT_QUESTS } from '../api/sector/_rift-quest.js';
import { CATALOG_CHALLENGE_WEAPON_POLICY, enemyTurnPolicy } from '../api/solo-pve/_ai-turn-policy.js';
import { applySoloPveAction, chooseStandardPveEnemyAction } from '../api/solo-pve/_engine.js';
import type { SoloPveAction, SoloPveSession } from '../api/solo-pve/_session.js';
import { ITEM_CATALOG } from '../api/pvp/_item-catalog.js';
import { npcCatalogFill, npcElementsForBody } from '../api/_npc-player-body.js';
import { gateNpcBloodlineRank, npcBloodlineKitFor } from '../api/_npc-bloodlines.js';
import { NPC_KIT_LEVELS } from '../api/_npc-kit.js';
import { LOADOUT_CAP_BASE } from '../api/_entitlements.js';
import { jutsuLevelCapForLevel } from '../api/combat-core/formulas.js';
import { maxedSaveAtLevel } from './maxed-fighter-fixture.js';

export type RiftPlayer = 'kit' | 'rill';
export type RiftFight = { won: boolean; left: number; foeLeft: number; rounds: number; items: number };

export const RIFT_SIM_SCHOOLS = ['Bukijutsu', 'Taijutsu', 'Ninjutsu', 'Genjutsu'] as const;
/** The augments that help a player in a fight. The other three trade safety for loot. */
export const RIFT_SIM_AUGMENTS = ['warded-step', 'keen-edge'] as const;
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

/** A prepared player's save at this level. */
export function riftPlayerSave(player: RiftPlayer, level: number, school: string): Record<string, unknown> {
    const save = maxedSaveAtLevel(level, true, school) as Record<string, unknown> & { character: Record<string, any> };
    const c = save.character;
    c.name = 'Rill';
    delete c.pets;
    if (player === 'kit') {
        const elements = npcElementsForBody([], level, school);
        // A forged kit like any player's: B rank, the rank every player starts with, and A rank from level 30.
        const rank = gateNpcBloodlineRank('A Rank', level) ?? 'B Rank';
        const line = npcBloodlineKitFor(school, rank), bloodlineId = `sim-bloodline-${line.key}`;
        const own: Array<Record<string, unknown>> = line.jutsu.map((entry) => ({ ...structuredClone(entry), type: entry.ap === 40 ? 'Any' : school, bloodlineRank: rank }));
        save.savedBloodlines = [{ id: bloodlineId, name: line.name, rank, jutsus: own }];
        c.equippedBloodlineId = bloodlineId;
        const jutsu = [...own.map((entry) => String(entry.id)), ...npcCatalogFill(school, elements, new Set(), LOADOUT_CAP_BASE - own.length, own)];
        const cap = jutsuLevelCapForLevel(level);
        c.specialty = school; c.elements = elements;
        c.equippedJutsuIds = jutsu;
        c.jutsuMastery = jutsu.map((jutsuId) => ({ jutsuId, level: cap, xp: 0 }));
    } else if (gateNpcBloodlineRank('A Rank', level) === 'B Rank') {
        for (const line of save.savedBloodlines as Array<Record<string, any>>) {
            line.rank = 'B Rank';
            for (const entry of line.jutsus ?? []) if (entry.bloodlineRank) entry.bloodlineRank = 'B Rank';
        }
    }
    for (const [slot, from] of Object.entries(NPC_KIT_LEVELS)) {
        const id = c.equipment[slot];
        if (level >= from || !id) continue;
        delete c.equipment[slot];
        c.itemStacks = c.itemStacks.filter((stack: { itemId: string }) => stack.itemId !== id);
    }
    return save;
}

export async function openRiftBoss(riftId: string, player: RiftPlayer, level: number, school: string, augment: string, seed: number): Promise<SoloPveSession> {
    const rift = RIFT_QUESTS[riftId]!;
    const run = { seed: `sim-${seed}`, variantId: riftId, floorDepth: rift.floors, bossProfileId: rift.bossAiId, bossName: rift.bossName, chosenAugmentId: augment } as never;
    const binding = { runId: `sim-${riftId}-${level}-${seed}`, playerName: 'rill', floor: rift.floors, kind: 'boss', nodeId: `floor:${rift.floors}:tile:9`, enemyProfileId: 'rift-boss' } as never;
    return buildHollowGateSoloPveEncounter({ binding, run, save: riftPlayerSave(player, level, school), now: 1, admin: null, namedBossProfile: await loadAiFightProfile(rift.bossAiId) as never });
}

export function playRiftBoss(start: SoloPveSession): RiftFight {
    let session = start, items = 0;
    const act = (action: SoloPveAction) => {
        const result = applySoloPveAction(session, action);
        if (result.applied) { session = result.session; if (action.type === 'item') items += 1; }
        return result;
    };
    const pouch = Object.keys(start.itemCharges as Record<string, number>);
    const has = (id: string) => pouch.includes(id) && Number((session.itemCharges as Record<string, number>)[id]) > 0;
    for (let guard = 0; session.status === 'active' && guard < 600; guard += 1) {
        const first: SoloPveAction[] = [];
        if (session.player.hp < 0.6 * session.player.maxHp) {
            if (has('potion-rejuvenation')) first.push({ type: 'item', itemId: 'potion-rejuvenation' });
            first.push({ type: 'basicHeal' });
        }
        for (const itemId of ['item-attack-pill', 'item-defense-pill']) if (has(itemId)) first.push({ type: 'item', itemId });
        if (first.some((action) => act(action).applied)) continue;
        const avoid: SoloPveAction[] = [];
        for (;;) {
            const action = avoid.length > 5 ? { type: 'wait' } as SoloPveAction : chooseStandardPveEnemyAction(mirrored(session, avoid), policy) ?? { type: 'wait' } as SoloPveAction;
            const result = act(action);
            if (result.applied) break;
            if (action.type === 'wait') throw new Error(`stuck: ${result.reason}`);
            avoid.push(action);
        }
    }
    return { won: session.winner === 'player', left: Math.max(0, session.player.hp) / session.player.maxHp, foeLeft: Math.max(0, session.enemy.hp) / session.enemy.maxHp, rounds: session.round, items };
}

/** Every school with both fighting augments, on `seeds` spawn draws each. */
export async function riftBossFights(riftId: string, player: RiftPlayer, level: number, seeds: number): Promise<Array<RiftFight & { school: string }>> {
    const fights: Array<RiftFight & { school: string }> = [];
    for (const school of RIFT_SIM_SCHOOLS) for (const augment of RIFT_SIM_AUGMENTS) for (let seed = 0; seed < seeds; seed += 1) {
        fights.push({ school, ...playRiftBoss(await openRiftBoss(riftId, player, level, school, augment, seed)) });
    }
    return fights;
}

async function main() {
    const [filter = '', levelList = '', who = 'kit,rill', seedCount = '3'] = process.argv.slice(2);
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
    const pct = (share: number) => `${Math.round(100 * share)}%`.padStart(4);
    for (const rift of Object.values(RIFT_QUESTS).filter((one) => one.id.includes(filter))) {
        const levels = (levelList ? levelList.split(',').map(Number) : [rift.levelReq, rift.levelReq + 8, 100]).filter((level) => level >= rift.levelReq);
        for (const level of levels) for (const player of who.split(',') as RiftPlayer[]) {
            const fights = await riftBossFights(rift.id, player, level, Number(seedCount));
            const { enemy } = await openRiftBoss(rift.id, player, level, 'Taijutsu', 'warded-step', 0);
            const schools = RIFT_SIM_SCHOOLS.map((school) => { const own = fights.filter((fight) => fight.school === school); return `${school.slice(0, 3)} ${own.filter((fight) => fight.won).length}/${own.length}`; }).join(' ');
            console.log(`${rift.id.padEnd(20)} L${String(level).padEnd(3)} ${player.padEnd(4)} ${String(fights.filter((fight) => fight.won).length).padStart(3)}/${fights.length} ${pct(mean(fights.map((fight) => Number(fight.won))))}  boss L${(enemy.character as { level?: number }).level} ${enemy.maxHp} HP, left ${pct(mean(fights.map((fight) => fight.foeLeft)))}  rounds ${mean(fights.map((fight) => fight.rounds)).toFixed(1)}  items ${mean(fights.map((fight) => fight.items)).toFixed(1)}  ${schools}`);
        }
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
