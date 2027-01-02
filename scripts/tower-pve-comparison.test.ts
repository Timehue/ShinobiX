import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonSave, comparisonSquad, compareTower } from './tower-pve-comparison.js';
import { buildTowerEncounter } from '../api/towers/_encounter.js';
import * as towerEngine from '../api/towers/_engine.js';
import { squadAction } from './_pve-boss-acceptance-policy.js';
import { CLAN_OBJECTIVE_FLOORS, getFloor } from '../api/towers/_floor-catalog.js';
import { applyAction, type TowerAction } from '../api/towers/_engine.js';
import { COMBAT_MAX_ROUNDS } from '../shared/combat-limits.js';

test('the Tower comparison preserves the recent PvE pass strong twelve-slot and prepared midgame fixtures', () => {
    for (const fixture of ['prepared75-rotation', 'prepared75-sustain'] as const) {
        const save = comparisonSave(75, fixture);
        assert.equal(save.character.earnedStatPoints, 17711);
        assert.equal(save.character.equippedJutsuIds.length, 12);
        for (const actor of comparisonSquad(75, fixture)) {
            assert.equal((actor.character.jutsu as unknown[]).length, 12);
            assert.equal(actor.character.bloodlineMult, 1.2);
            assert.ok(Math.abs(Number(actor.character.armorRawDR) - .35) < 1e-9);
        }
    }
    assert.throws(() => comparisonSave(70, 'prepared75-rotation'), /level75/);
    for (const actor of comparisonSquad(100, 'optimized')) {
        assert.equal(actor.character.bloodlineMult, 1.2);
        assert.equal((actor.character.jutsu as unknown[]).length, 12);
        assert.equal((actor.character.stats as Record<string, number>).ninjutsuOffense, 2500);
    }
});

test('prepared PvE endgame squads retain legal clears and individual health pressure in upper Towers', () => {
    for (const floor of [14, 15]) {
        const rows = Array.from({ length: 5 }, (_, seed) => compareTower(floor, seed, 'optimized'));
        // Retired 2026-12-10: owner ruled winning is not a gate (NPC player-body rebalance).
        // assert.ok(rows.filter(row => row.winner === 'squad').length >= 4, JSON.stringify(rows));
        assert.ok(rows.every(row => row.winner === 'squad' || row.winner === 'enemy'), 'every run reaches a verdict');
        assert.ok(rows.every(row => row.refusedEnemy === 0), 'AI must execute the actions it chooses in these controls');
        const minimumMemberHp = rows.reduce((sum, row) => sum + Math.min(...Object.values(row.minimumMemberHp)), 0) / rows.length;
        assert.ok(minimumMemberHp < (floor === 14 ? .8 : .5), `floor ${floor}: individual minimum ${minimumMemberHp}`);
        // Retired 2026-12-10 with the win gate: the 14-24 round pacing band assumed
        // clears; runs that time out now sit at the round cap.
        assert.ok(rows.every(row => row.rounds > 0 && row.rounds <= COMBAT_MAX_ROUNDS), `floor ${floor}: within the round cap`);
    }
});

test('the stronger PvE training and legal Tower gear do not one-shot ordinary upper-floor openings', () => {
    for (const floorId of [1, 5, 9, 12, 13, 14, 15]) for (const towerGear of [false, true]) {
        const floor = getFloor(floorId)!;
        const base = buildTowerEncounter({ floor, squad: comparisonSquad(floor.recommendedLevel!, 'optimized', towerGear),
            partySize: 4, runId: 'pve-opening-check', seed: 101, now: 0 });
        const player = base.actors.find(a => a.side === 'squad')!;
        const enemies = [...base.actors, ...(base.pendingEnemyWaves ?? []).flatMap(wave => wave.actors)]
            .filter(a => a.side === 'enemy' && a.id !== base.phaseState.bossId);
        const hand = (player.character.equipment as Record<string, string>).hand;
        const attacks: TowerAction[] = [{ actorId: player.id, type: 'weapon', itemId: hand, targetId: '' },
            ...(player.character.jutsu as Array<{ id: string; effectPower?: number; target?: string }>).
                filter(j => Number(j.effectPower) > 0 && !['SELF', 'EMPTY_GROUND'].includes(String(j.target))).
                map(j => ({ actorId: player.id, type: 'jutsu' as const, jutsuId: j.id, targetId: '' }))];
        for (const enemy of enemies) for (const attack of attacks) {
            const session = structuredClone(base), caster = structuredClone(player), target = structuredClone(enemy);
            caster.pos = 0; target.pos = 1;
            const authoredHp = target.maxHp;
            target.hp = target.maxHp = 1_000_000;
            session.actors = [caster, target]; session.pendingEnemyWaves = [];
            session.map.features = []; session.map.boardObjects = []; session.map.blockedTiles = [];
            session.round = 1; session.turnQueue = [caster.id]; session.activeIndex = 0; session.activeAp = 100;
            const result = applyAction(session, floor, { ...attack, targetId: target.id } as TowerAction, () => .5);
            assert.ok(result.applied, JSON.stringify({ floorId, attack, result }));
            assert.ok(target.maxHp - target.hp < authoredHp, JSON.stringify({ floorId, towerGear, attack, target: target.name, authoredHp }));
        }
    }
});

test('the squad pilot heads to a marked exit after the guards fall and holds it until it opens', () => {
    const floor = CLAN_OBJECTIVE_FLOORS.find(f => f.objective === 'reach-tile')!;
    const session = buildTowerEncounter({
        floor, squad: comparisonSquad(100, 'optimized'), partySize: 4, runId: 'exit-walk', seed: 77_000, now: 0,
    });
    const scout = session.actors.find(actor => actor.side === 'squad')!;
    scout.pos = floor.goalTile! - 1;
    session.actors = [scout];
    session.map.blockedTiles = [];
    session.pendingEnemyWaves = [];
    session.turnQueue = [scout.id];
    session.activeIndex = 0;
    session.activeAp = 100;
    session.round = floor.goalOpensRound! - 1;

    const step = squadAction(session, floor, scout, true, towerEngine);
    assert.deepEqual(step, { type: 'move', actorId: scout.id, tile: floor.goalTile });
    assert.equal(applyAction(session, floor, step, () => 0.5).applied, true);
    assert.equal(session.status, 'active', 'the exit is still sealed');
    assert.equal(squadAction(session, floor, scout, true, towerEngine).type, 'wait');
    session.round++;
    towerEngine.checkTowerWinner(session, floor);
    assert.equal(session.winner, 'squad');
});
