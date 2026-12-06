import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTowerSession, type TowerActor, type TowerMap } from '../towers/_tower-session.js';
import { applyAction, catacombsCompanionActorId, HEAL_CD, humanHasTowerAction } from '../towers/_engine.js';
import type { TowerFloor } from '../towers/_floor-catalog.js';
import { CATACOMBS_HEAL_HP_PER_CHAKRA, CATACOMBS_VANGUARD_DAMAGE_PCT } from '../../shared/catacombs-professions.js';
import { sealCatacombsProfession } from './_professions.js';

const MAP: TowerMap = { width: 8, height: 8, blockedTiles: [], hazardTiles: [], objectiveTiles: [] };
const FLOOR: TowerFloor = {
    id: 1, name: 'Test', biome: 'forest', objective: 'defeat-all', roundBudget: 8,
    map: { width: 8, height: 8 }, fieldRule: { kind: 'none' }, enemies: [], firstClearReward: {},
};
function mk(id: string, side: TowerActor['side'], pos: number, over: Partial<TowerActor> = {}): TowerActor {
    return {
        id, side, name: id, ownerSlug: side === 'squad' ? id : null, ai: side !== 'squad',
        hp: 1000, maxHp: 1000, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100,
        shield: 0, statuses: [], cooldowns: {}, pos, character: { specialty: 'Taijutsu', stats: {} },
        ...over,
    };
}
/** A fight of `actors` with the first one on turn. `catacombs: false` is any other party fight. */
function fight(actors: TowerActor[], catacombs = true) {
    const session = createTowerSession({ towerId: 't', runId: 'r', floor: 1, seed: 1, partySize: 2, map: MAP, actors, objectiveKind: 'defeat-all', now: 1000 });
    if (catacombs) session.catacombs = { runId: 'run', floor: 1 };
    session.turnQueue = actors.map((actor) => actor.id);
    session.activeIndex = 0;
    session.activeAp = 100;
    return session;
}
const PET = { id: 'owned', templateId: 'starter-water', name: 'Ripple Seal', level: 75, hp: 778, attack: 93, defense: 78, speed: 40, happiness: 100,
    growthBaseStats: { hp: 500, attack: 60, defense: 50, speed: 40 }, growthAllocation: { vitality: 0, power: 0, guard: 0, agility: 0 } };
const SEAL = { petId: 'p1', name: 'Kit', hp: 300, damage: 120, happiness: 100, loyal: false, moves: [], pveGearId: '' };

test('each profession is sealed from the save, and nothing a save carries under these names gets through', () => {
    const forged = { catacombsHealer: true, catacombsCompanion: SEAL, pveDamagePct: 0 };
    const none = { ...forged };
    sealCatacombsProfession(none, {});
    assert.deepEqual(none, { pveDamagePct: 0 }, 'no profession: nothing');

    const vanguard: Record<string, unknown> = { ...forged, pveDamagePct: 5 };
    sealCatacombsProfession(vanguard, { profession: 'vanguard' });
    assert.deepEqual(vanguard, { pveDamagePct: 5 + CATACOMBS_VANGUARD_DAMAGE_PCT });
    assert.equal(CATACOMBS_VANGUARD_DAMAGE_PCT, 10);
    const capped: Record<string, unknown> = { pveDamagePct: 95 };
    sealCatacombsProfession(capped, { profession: 'vanguard' });
    assert.equal(capped.pveDamagePct, 100);

    const healer: Record<string, unknown> = { ...forged };
    sealCatacombsProfession(healer, { profession: 'healer' });
    assert.deepEqual(healer, { catacombsHealer: true, pveDamagePct: 0 });

    const tamer: Record<string, unknown> = { ...forged };
    sealCatacombsProfession(tamer, { profession: 'petTamer', pets: [PET], activePetId: PET.id });
    const pet = tamer.catacombsCompanion as Record<string, unknown>;
    assert.equal(pet.name, 'Ripple Seal');
    assert.equal('consumableId' in pet, false, 'a battle consumable is neither spent nor used here');
    assert.equal(tamer.catacombsHealer, undefined);
    // A Pet Tamer with no pet fit to fight brings none, and a Healer's or Vanguard's pet stays home.
    const petless: Record<string, unknown> = { ...forged };
    sealCatacombsProfession(petless, { profession: 'petTamer' });
    assert.equal(petless.catacombsCompanion, undefined);
    const healerWithPet: Record<string, unknown> = {};
    sealCatacombsProfession(healerWithPet, { profession: 'healer', pets: [PET], activePetId: PET.id });
    assert.equal(healerWithPet.catacombsCompanion, undefined);
});

test('a Healer heals a teammate or themselves for 1 chakra per 5 HP; no one else can heal a teammate', () => {
    assert.equal(CATACOMBS_HEAL_HP_PER_CHAKRA, 5);
    const healer = mk('sq-0', 'squad', 0, { chakra: 500, maxChakra: 500, character: { specialty: 'Taijutsu', stats: {}, catacombsHealer: true } });
    const mate = mk('sq-1', 'squad', 40, { hp: 400 });
    const session = fight([healer, mate, mk('en-0', 'enemy', 63)]);
    // A tenth of the teammate's health, from anywhere on the board, paid for by what it restored.
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-0', type: 'heal', targetId: 'sq-1' }, () => 0.5).applied, true);
    assert.equal(mate.hp, 500);
    assert.equal(healer.chakra, 500 - 100 / 5);
    assert.equal(healer.cooldowns.basicHeal, HEAL_CD);
    assert.match(session.log.at(-1)!, /sq-0 heals sq-1, restoring 100 HP for 20 chakra/);
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-0', type: 'heal', targetId: 'sq-1' }, () => 0.5).reason, 'on-cooldown');

    // Themselves: only what is missing is restored, and only that is paid for.
    healer.cooldowns = {}; healer.hp = 993; session.activeAp = 100; session.actionsThisTurn = 0;
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-0', type: 'heal' }, () => 0.5).applied, true);
    assert.deepEqual([healer.hp, healer.chakra], [1000, 480 - 2]);
    // Nothing to heal: the action is refused and nothing is spent.
    healer.cooldowns = {}; session.activeAp = 100; session.actionsThisTurn = 0;
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-0', type: 'heal' }, () => 0.5).reason, 'full-health');
    assert.equal(healer.chakra, 478);
    // Short of chakra: it restores what the chakra pays for.
    healer.chakra = 3; mate.hp = 100;
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-0', type: 'heal', targetId: 'sq-1' }, () => 0.5).applied, true);
    assert.deepEqual([mate.hp, healer.chakra], [115, 0]);
    assert.equal(humanHasTowerAction({ ...session, actionsThisTurn: 0, activeAp: 100 }, { ...healer, cooldowns: {}, chakra: 0 }), true, 'they can still move');
    // An enemy, or a fallen teammate, is no target.
    healer.cooldowns = {}; healer.chakra = 100; session.activeAp = 100; session.actionsThisTurn = 0;
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-0', type: 'heal', targetId: 'en-0' }, () => 0.5).reason, 'no-target');
    mate.hp = 0;
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-0', type: 'heal', targetId: 'sq-1' }, () => 0.5).reason, 'no-target');

    // Not a Healer: a teammate cannot be healed, and their own heal is the usual flat 10 chakra.
    const plain = mk('sq-0', 'squad', 0, { hp: 500 });
    const other = fight([plain, mk('sq-1', 'squad', 1, { hp: 400 }), mk('en-0', 'enemy', 63)]);
    assert.equal(applyAction(other, FLOOR, { actorId: 'sq-0', type: 'heal', targetId: 'sq-1' }, () => 0.5).reason, 'no-target');
    assert.equal(applyAction(other, FLOOR, { actorId: 'sq-0', type: 'heal' }, () => 0.5).applied, true);
    assert.deepEqual([plain.hp, plain.chakra], [600, 90]);
    // Outside the Catacombs the Healer's mark does nothing.
    const outside = fight([mk('sq-0', 'squad', 0, { hp: 500, character: { specialty: 'Taijutsu', stats: {}, catacombsHealer: true } }), mk('sq-1', 'squad', 1, { hp: 400 }), mk('en-0', 'enemy', 63)], false);
    assert.equal(applyAction(outside, FLOOR, { actorId: 'sq-0', type: 'heal', targetId: 'sq-1' }, () => 0.5).reason, 'no-target');
    assert.equal(applyAction(outside, FLOOR, { actorId: 'sq-0', type: 'heal' }, () => 0.5).applied, true);
    assert.equal(outside.actors[0]!.chakra, 90);
});

test('only a Pet Tamer has a pet to summon in the Catacombs, and each tamer summons their own', () => {
    const tamer = (id: string, pos: number, name: string) => mk(id, 'squad', pos, { character: { specialty: 'Taijutsu', stats: {}, catacombsCompanion: { ...SEAL, name } } });
    const first = tamer('sq-0', 0, 'Kit');
    const second = tamer('sq-1', 20, 'Ash');
    const third = mk('sq-2', 'squad', 40);
    const session = fight([first, second, third, mk('en-0', 'enemy', 63)]);
    // A fight-wide pet (as other modes seal one) is not used here: the member with no pet of their own has none.
    session.pendingCompanion = { ...SEAL, name: 'Stray' };
    session.turnQueue = ['sq-2', 'sq-0', 'sq-1', 'en-0'];
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-2', type: 'summon' }, () => 0.5).reason, 'no-companion');

    session.turnQueue = ['sq-0', 'sq-1', 'sq-2', 'en-0'];
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-0', type: 'summon' }, () => 0.5).applied, true);
    const kit = session.actors.find((actor) => actor.id === catacombsCompanionActorId('sq-0'))!;
    assert.deepEqual([kit.name, kit.character.summonerId, kit.side], ['Kit', 'sq-0', 'squad']);
    assert.deepEqual(session.turnQueue.slice(0, 2), ['sq-0', kit.id], 'the pet acts right after its tamer');
    assert.equal(first.character.catacombsCompanion, undefined, 'called once');
    assert.equal(session.companionUsage, undefined, 'nothing is charged to a save');
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-0', type: 'summon' }, () => 0.5).reason, 'already-summoned');

    // The second tamer's pet is their own, on the board beside the first.
    session.turnQueue = ['sq-1', 'sq-0', kit.id, 'sq-2', 'en-0']; session.activeAp = 100;
    assert.equal(applyAction(session, FLOOR, { actorId: 'sq-1', type: 'summon' }, () => 0.5).applied, true);
    const ash = session.actors.find((actor) => actor.id === catacombsCompanionActorId('sq-1'))!;
    assert.deepEqual([ash.name, ash.character.summonerId], ['Ash', 'sq-1']);
    assert.equal(session.actors.filter((actor) => actor.character.companion === true).length, 2);

    // Outside the Catacombs a pet sealed on a fighter is ignored.
    const outside = fight([tamer('sq-0', 0, 'Kit'), mk('en-0', 'enemy', 63)], false);
    assert.equal(applyAction(outside, FLOOR, { actorId: 'sq-0', type: 'summon' }, () => 0.5).reason, 'no-companion');
});
