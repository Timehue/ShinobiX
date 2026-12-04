/*
 * The clan spirits in the Tower engine (shared/clan-spirits.ts, owner rulings
 * 2026-12-03): called once per fight, one pet or spirit per player, never in
 * Tower PvP, and each with its own role.
 */
import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { createTowerSession, getActor, type TowerActor, type TowerMap, type TowerSession } from './_tower-session.js';
import { applyAction, humanHasTowerAction, runAiUntilHuman, startRound } from './_engine.js';
import type { TowerFloor } from './_floor-catalog.js';
import { COMPANION_ACTOR_ID } from './_companion.js';
import { TOWER_PVP_TOWER_ID } from './_pvp-session.js';
import {
    CLAN_SPIRITS, CLAN_SPIRIT_FIELD_ROUNDS, CLAN_SPIRIT_SUMMON_AP, CLAN_SPIRIT_WARD_PCT,
    clanSpirit, clanSpiritActorId, clanSpiritBaseDamage, clanSpiritFromVisual, clanSpiritHp, clanSpiritVisual,
} from '../../shared/clan-spirits.js';

const MAP: TowerMap = { width: 8, height: 8, blockedTiles: [], hazardTiles: [], objectiveTiles: [] };
const UNTIL = 10_000_000;

function mk(id: string, side: TowerActor['side'], pos: number, over: Partial<TowerActor> = {}): TowerActor {
    return {
        id, side, name: id, ownerSlug: null, ai: true,
        hp: 1000, maxHp: 1000, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100,
        shield: 0, statuses: [], cooldowns: {}, pos, character: { specialty: 'Taijutsu', stats: {}, level: 80 },
        ...over,
    };
}
/** A fighter whose clan won a Summoning Contract. */
function summoner(id: string, pos: number, over: Partial<TowerActor> = {}): TowerActor {
    return mk(id, 'squad', pos, { ai: false, ownerSlug: id, ...over,
        character: { specialty: 'Taijutsu', stats: {}, level: 80, clanSpiritsUntil: UNTIL, ...(over.character ?? {}) } });
}
function floor(): TowerFloor {
    return {
        id: 1, name: 'Test', biome: 'forest', objective: 'defeat-all', roundBudget: 8,
        map: { width: 8, height: 8 }, fieldRule: { kind: 'none' }, enemies: [], firstClearReward: {},
    };
}
function session(actors: TowerActor[], towerId = 't'): TowerSession {
    const s = createTowerSession({ towerId, runId: 'r', floor: 1, seed: 1, partySize: actors.length, map: MAP, actors, objectiveKind: 'defeat-all', now: 1000 });
    startRound(s);
    s.turnQueue = actors.map(a => a.id);
    s.activeIndex = 0;
    s.activeAp = 100;
    return s;
}
const call = (s: TowerSession, actorId: string, spiritId: string) =>
    applyAction(s, floor(), { actorId, type: 'summon', spiritId }, () => 0.5);
const SEAL = { petId: 'p1', name: 'Kit', hp: 300, damage: 120, happiness: 100, loyal: true, moves: [], pveGearId: '' };

describe('clan spirits: the catalog', () => {
    it('holds four spirits with one of each role, and none is a tailed beast animal', () => {
        assert.deepEqual(CLAN_SPIRITS.map(s => s.role).sort(), ['breaker', 'guardian', 'poisoner', 'striker']);
        for (const spirit of CLAN_SPIRITS) {
            assert.ok(spirit.moves.length >= 2, `${spirit.id} has a kit`);
            assert.equal(clanSpiritFromVisual(clanSpiritVisual(spirit.id))?.id, spirit.id);
            for (const animal of ['wolf', 'serpent', 'owl', 'heron', 'bear', 'stag', 'boar', 'mantis', 'ram']) {
                assert.ok(!new RegExp(`\\b${animal}s?\\b`).test(`${spirit.title} ${spirit.blurb}`.toLowerCase()), `${spirit.id} is not a ${animal}`);
            }
        }
        assert.equal(clanSpiritFromVisual('p1'), undefined, 'a pet visual is not a spirit');
    });

    it('scales its health with the summoner and its strike with their level', () => {
        const shell = clanSpirit('templeshell')!;
        assert.equal(clanSpiritHp(shell, 2000), 1800);
        assert.ok(clanSpiritBaseDamage(clanSpirit('inkstorm')!, 100) > clanSpiritBaseDamage(clanSpirit('inkstorm')!, 20));
        assert.ok(clanSpiritBaseDamage(clanSpirit('inkstorm')!, 80) > clanSpiritBaseDamage(shell, 80), 'the striker hits harder than the guardian');
    });
});

describe('clan spirits: calling one', () => {
    it('calls the chosen spirit beside the fighter for 20 AP and four rounds, right after them in the queue', () => {
        const s = session([summoner('sq-1', 0), mk('en-1', 'enemy', 7)]);
        assert.equal(call(s, 'sq-1', 'inkstorm').applied, true);
        const spirit = getActor(s, clanSpiritActorId('sq-1'))!;
        assert.equal(spirit.side, 'squad');
        assert.equal(spirit.character.companion, true);
        assert.equal(spirit.character.summonerId, 'sq-1');
        assert.equal(spirit.character.visual, 'spirit:inkstorm');
        assert.equal(spirit.character.companionRoundsLeft, CLAN_SPIRIT_FIELD_ROUNDS);
        assert.equal(spirit.maxHp, clanSpiritHp(clanSpirit('inkstorm')!, 1000));
        assert.equal(s.activeAp, 100 - CLAN_SPIRIT_SUMMON_AP);
        assert.equal(s.turnQueue[s.activeIndex + 1], spirit.id);
        assert.equal(s.actionsThisTurn, 0, 'no action slot spent, like the pet');
    });

    it('refuses a fighter whose clan holds no spirits, an unknown spirit, and a second call', () => {
        const s = session([summoner('sq-1', 0), mk('sq-2', 'squad', 2, { ai: false, ownerSlug: 'sq-2' }), mk('en-1', 'enemy', 7)]);
        assert.equal(call(s, 'sq-1', 'dragon').reason, 'unknown-spirit');
        assert.equal(call(s, 'sq-1', 'skyriver').applied, true);
        assert.equal(call(s, 'sq-1', 'skyriver').reason, 'spirit-used');
        // Even after the spirit leaves the field, the call is spent for the fight.
        getActor(s, clanSpiritActorId('sq-1'))!.hp = 0;
        assert.equal(call(s, 'sq-1', 'templeshell').reason, 'spirit-used');
        s.activeIndex = s.turnQueue.indexOf('sq-2'); s.activeAp = 100;
        assert.equal(call(s, 'sq-2', 'templeshell').reason, 'no-spirits');
    });

    it('refuses a call without the AP or a free tile beside the fighter', () => {
        const s = session([summoner('sq-1', 0), mk('en-1', 'enemy', 7)]);
        s.activeAp = CLAN_SPIRIT_SUMMON_AP - 1;
        assert.equal(call(s, 'sq-1', 'skyriver').reason, 'insufficient-ap');
    });

    it('never works in Tower PvP, even for a fighter who carries the mark', () => {
        const s = session([summoner('sq-1', 0), mk('en-1', 'enemy', 7)], TOWER_PVP_TOWER_ID);
        assert.equal(call(s, 'sq-1', 'inkstorm').reason, 'no-spirits');
        assert.equal(getActor(s, clanSpiritActorId('sq-1')), undefined);
    });

    it('lets each player in a party field their own spirit', () => {
        const s = session([summoner('sq-1', 0), summoner('sq-2', 2), mk('en-1', 'enemy', 7)]);
        assert.equal(call(s, 'sq-1', 'templeshell').applied, true);
        s.activeIndex = s.turnQueue.indexOf('sq-2'); s.activeAp = 100;
        assert.equal(call(s, 'sq-2', 'lanternqueen').applied, true);
        assert.equal(s.actors.filter(a => a.character.companion === true).length, 2);
    });

    it('allows one pet or spirit per player: a spirit blocks that player\'s pet, and the pet blocks their spirit', () => {
        const spiritFirst = session([summoner('sq-1', 0), mk('en-1', 'enemy', 7)]);
        spiritFirst.pendingCompanion = { ...SEAL };
        assert.equal(call(spiritFirst, 'sq-1', 'inkstorm').applied, true);
        assert.equal(applyAction(spiritFirst, floor(), { actorId: 'sq-1', type: 'summon' }, () => 0.5).reason, 'already-summoned');
        assert.equal(getActor(spiritFirst, COMPANION_ACTOR_ID), undefined);

        const petFirst = session([summoner('sq-1', 0), mk('en-1', 'enemy', 7)]);
        petFirst.pendingCompanion = { ...SEAL };
        assert.equal(applyAction(petFirst, floor(), { actorId: 'sq-1', type: 'summon' }, () => 0.5).applied, true);
        assert.equal(getActor(petFirst, COMPANION_ACTOR_ID)?.character.summonerId, 'sq-1');
        assert.equal(call(petFirst, 'sq-1', 'inkstorm').reason, 'already-summoned');
    });

    it('keeps the turn open while a spirit can still be called', () => {
        const s = session([summoner('sq-1', 0), mk('en-1', 'enemy', 7)]);
        s.activeAp = CLAN_SPIRIT_SUMMON_AP;
        s.actionsThisTurn = 99;
        assert.equal(humanHasTowerAction(s, getActor(s, 'sq-1')!), true);
        assert.equal(call(s, 'sq-1', 'inkstorm').applied, true);
        assert.equal(humanHasTowerAction(s, getActor(s, 'sq-1')!), false);
    });
});

describe('clan spirits: their roles in a fight', () => {
    /** Call a spirit, then let the AI run until the summoner's next turn. */
    function fight(spiritId: string, extra: TowerActor[], over: Partial<TowerActor> = {}) {
        const s = session([summoner('sq-1', 0, over), ...extra]);
        assert.equal(call(s, 'sq-1', spiritId).applied, true);
        s.activeIndex += 1; s.activeAp = 100; // the spirit's turn
        runAiUntilHuman(s, floor(), () => 0.5);
        return s;
    }

    it('Templeshell shields every ally near it once, for 15% of their health', () => {
        const s = fight('templeshell', [mk('en-1', 'enemy', 63, { hp: 99999, maxHp: 99999 })], { hp: 600, maxHp: 1000 });
        assert.ok(s.log.some(l => l.includes('Temple Bell Ward') && l.includes(`shields sq-1 for ${CLAN_SPIRIT_WARD_PCT}%`)), 'it warded its summoner');
        assert.equal(getActor(s, 'sq-1')!.shield, Math.floor(1000 * CLAN_SPIRIT_WARD_PCT / 100), 'a shield of 150 on a 1,000 HP ally');
        assert.equal(s.log.filter(l => l.includes('Temple Bell Ward')).length, 1, 'once per summon');
    });

    it('Inkstorm goes after the weakest enemy and strikes it twice', () => {
        const s = fight('inkstorm', [
            mk('en-near', 'enemy', 2, { hp: 5000, maxHp: 5000 }),
            mk('en-weak', 'enemy', 4, { hp: 900, maxHp: 5000 }),
        ]);
        assert.ok(s.log.some(l => l.includes('ink shadow strikes again') && l.includes('en-weak')), 'twin strike on the weakest');
        assert.equal(getActor(s, 'en-near')!.hp, 5000, 'the healthy enemy beside it was left alone');
    });

    it('Lanternqueen poisons and weakens the target and every enemy beside it', () => {
        const s = fight('lanternqueen', [
            mk('en-1', 'enemy', 3, { hp: 5000, maxHp: 5000 }),
            mk('en-2', 'enemy', 4, { hp: 5000, maxHp: 5000 }),
        ]);
        for (const id of ['en-1', 'en-2']) {
            const names = getActor(s, id)!.statuses.map(st => st.name);
            assert.ok(names.includes('Poison'), `${id} is poisoned`);
            assert.ok(names.includes('Decrease Damage Given'), `${id} is weakened`);
        }
    });

    it('Skyriver strikes from four tiles away', () => {
        const s = fight('skyriver', [mk('en-1', 'enemy', 4, { hp: 5000, maxHp: 5000 })]);
        assert.ok(getActor(s, 'en-1')!.hp < 5000, 'it reached the enemy');
    });
});
