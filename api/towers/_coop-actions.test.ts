import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { applyAction, endTurn, pickAiAction, startRound, towerNeighbors, GUARD_AP } from './_engine.js';
import { makeRng } from './_sim.js';
import { createTowerSession, type TowerActor, type TowerSession } from './_tower-session.js';
import type { TowerFloor } from './_floor-catalog.js';
import { TOWER_PVP_TOWER_ID } from './_pvp-session.js';
import { makePveEngineTestSession } from './_pve-engine-test-fixture.js';

/*
 * "Save your friend" (docs/clan-objectives-plan.md, Phase 3): in PvE party
 * fights a heal or shield jutsu can be cast on a teammate, and Guard takes the
 * next hit aimed at an adjacent teammate before the guard's next turn. Neither
 * exists between human teams (Tower PvP).
 */

const HEAL = { id: 'mend', name: 'Mending Palm', type: 'Ninjutsu', element: 'None', method: 'SINGLE', target: 'SELF', ap: 40, range: 0, effectPower: 0, isUtility: true, tags: [{ name: 'Heal', percent: 25 }] };
const SHIELD = { id: 'aegis', name: 'Aegis', type: 'Ninjutsu', element: 'None', method: 'SINGLE', target: 'SELF', ap: 40, range: 0, effectPower: 0, isUtility: true, tags: [{ name: 'Shield', percent: 20 }] };

function build(opts: { towerId?: string; matePos?: number; mateAi?: boolean } = {}): { session: TowerSession; floor: TowerFloor; player: TowerActor; mate: TowerActor; boss: TowerActor } {
    const base = makePveEngineTestSession({ enemyLevel: 60, playerMaxHp: 1000, runId: 'coop' });
    const [p, b] = base.actors as [TowerActor, TowerActor];
    const player: TowerActor = { ...p, pos: 9, character: { ...p.character, jutsu: [HEAL, SHIELD] } };
    const adjacent = towerNeighbors(9, 8, 8)[0]!;
    const mate: TowerActor = {
        ...p, id: 'mate', name: 'Rei', ownerSlug: opts.mateAi ? null : 'Rei', ai: !!opts.mateAi,
        pos: opts.matePos ?? adjacent, hp: 300, maxHp: 1000, shield: 0, statuses: [], cooldowns: {},
        character: { ...p.character, name: 'Rei', jutsu: [HEAL, SHIELD], stats: { ...(p.character.stats as object), speed: 1500 } },
    };
    const boss: TowerActor = { ...b, pos: towerNeighbors(adjacent, 8, 8).find(t => t !== 9 && t !== adjacent)! };
    const session = createTowerSession({
        towerId: opts.towerId ?? 'pve-engine-test', runId: 'coop', floor: 9300, seed: 7, partySize: 2,
        map: { ...base.map }, actors: [player, mate, boss], objectiveKind: 'defeat-boss', bossId: boss.id, now: 1_770_000_000_000,
    });
    session.encounterFloor = base.encounterFloor;
    startRound(session);
    const floor = base.encounterFloor as TowerFloor;
    const get = (id: string) => session.actors.find(a => a.id === id)!;
    return { session, floor, player: get('player'), mate: get('mate'), boss: get('boss') };
}
function activate(session: TowerSession, id: string): void {
    session.activeIndex = session.turnQueue.indexOf(id);
    session.activeAp = 100;
    session.actionsThisTurn = 0;
}

describe('save your friend: ally heal and shield', () => {
    it('a heal jutsu cast on a teammate heals the teammate from the caster’s power', () => {
        const { session, floor, player, mate } = build();
        player.hp = 1000;
        activate(session, 'player');
        const res = applyAction(session, floor, { actorId: 'player', type: 'jutsu', jutsuId: 'mend', targetId: 'mate' }, makeRng(1));
        assert.equal(res.applied, true, String(res.reason ?? ''));
        assert.ok(mate.hp > 300, `teammate healed (hp ${mate.hp})`);
        assert.equal(player.hp, 1000, 'the caster keeps their own HP');
        assert.equal(session.activeAp, 60, 'the caster pays the jutsu’s AP');
        assert.ok(player.cooldowns.mend === undefined || player.cooldowns.mend >= 0);
        assert.match(session.log.at(-1)!, /casts it on Rei: \+\d+ HP/);
    });

    it('a shield jutsu cast on a teammate shields the teammate, not the caster', () => {
        const { session, floor, player, mate } = build();
        activate(session, 'player');
        assert.equal(applyAction(session, floor, { actorId: 'player', type: 'jutsu', jutsuId: 'aegis', targetId: 'mate' }, makeRng(1)).applied, true);
        assert.ok(mate.shield > 0);
        assert.equal(player.shield, 0);
    });

    it('only heal and shield jutsu go to a teammate, only within reach, and never in Tower PvP', () => {
        const { session, floor, boss } = build();
        activate(session, 'player');
        const burst = { ...(boss.character.jutsu as object[])[0] as object, id: 'burst' };
        session.actors[0]!.character.jutsu = [HEAL, SHIELD, burst];
        assert.equal(applyAction(session, floor, { actorId: 'player', type: 'jutsu', jutsuId: 'burst', targetId: 'mate' }, makeRng(1)).reason, 'friendly-fire');
        const far = build({ matePos: 63 });
        activate(far.session, 'player');
        assert.equal(applyAction(far.session, far.floor, { actorId: 'player', type: 'jutsu', jutsuId: 'mend', targetId: 'mate' }, makeRng(1)).reason, 'out-of-range');
        const pvp = build({ towerId: TOWER_PVP_TOWER_ID });
        activate(pvp.session, 'player');
        assert.equal(applyAction(pvp.session, pvp.floor, { actorId: 'player', type: 'jutsu', jutsuId: 'mend', targetId: 'mate' }, makeRng(1)).reason, 'friendly-fire');
    });
});

describe('save your friend: Guard', () => {
    it('the guard takes the next single-target hit aimed at the adjacent teammate, once', () => {
        const { session, floor, player, mate, boss } = build();
        activate(session, 'player');
        assert.equal(applyAction(session, floor, { actorId: 'player', type: 'guard', targetId: 'mate' }, makeRng(1)).applied, true);
        assert.equal(session.activeAp, 100 - GUARD_AP);
        assert.equal(player.guarding, 'mate');
        activate(session, 'boss');
        const mateBefore = mate.hp, playerBefore = player.hp;
        boss.pos = towerNeighbors(mate.pos, 8, 8).find(t => t !== player.pos)!;
        assert.equal(applyAction(session, floor, { actorId: 'boss', type: 'jutsu', jutsuId: 'pve-engine-test-burst', targetId: 'mate' }, makeRng(1)).applied, true);
        assert.equal(mate.hp, mateBefore, 'the teammate is untouched');
        assert.ok(player.hp < playerBefore, 'the guard took the hit');
        assert.equal(player.guarding, undefined, 'the guard is spent');
        assert.ok(session.log.some(line => line === 'Rill steps in front of Rei and takes the hit.'));
    });

    it('a Guard ends when the guard’s next turn starts, and needs an adjacent teammate', () => {
        const { session, floor, player } = build();
        activate(session, 'player');
        applyAction(session, floor, { actorId: 'player', type: 'guard', targetId: 'mate' }, makeRng(1));
        // Walk the queue round to the guard's next turn.
        for (let i = 0; i < 6 && !(session.turnQueue[session.activeIndex] === 'player' && session.round > 1); i++) endTurn(session, floor);
        assert.equal(player.guarding, undefined);
        const far = build({ matePos: 63 });
        activate(far.session, 'player');
        assert.equal(applyAction(far.session, far.floor, { actorId: 'player', type: 'guard', targetId: 'mate' }, makeRng(1)).reason, 'out-of-range');
        const pvp = build({ towerId: TOWER_PVP_TOWER_ID });
        activate(pvp.session, 'player');
        assert.equal(applyAction(pvp.session, pvp.floor, { actorId: 'player', type: 'guard', targetId: 'mate' }, makeRng(1)).reason, 'no-target');
    });

    it('an AI teammate heals a badly hurt friend and guards one who is about to fall', () => {
        const { session, mate, player } = build({ mateAi: true });
        player.hp = 400;
        activate(session, 'mate');
        mate.hp = 1000;
        assert.deepEqual(pickAiAction(session, mate, makeRng(1)), { actorId: 'mate', type: 'jutsu', jutsuId: 'mend', targetId: 'player' });
        mate.character.jutsu = [];
        player.hp = 200;
        assert.deepEqual(pickAiAction(session, mate, makeRng(1)), { actorId: 'mate', type: 'guard', targetId: 'player' });
    });
});
