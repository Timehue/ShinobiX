import assert from 'node:assert/strict';
import { test } from 'node:test';
import { towerExitProgress, towerRoundPresentation, towerSquadReport } from './tower-round-presentation';
import type { TowerSession } from './towers-api';

const story = { towerId: 'celestial', floor: 7, round: 17, objectiveState: { kind: 'defeat-all' },
    sealedCatalogFloor: { roundBudget: 16 } } as TowerSession;

test('Story floor seven discloses its safety deadline after the score par', () => {
    const view = towerRoundPresentation(story);
    assert.equal(view.hardLimit, 25);
    assert.equal(view.hudLabel, 'Round 17/25 · Par 16');
    assert.match(view.hudTitle, /end of round 25 or the floor fails/);
});

test('sealed lower caps and timed hold objectives keep their own deadlines', () => {
    assert.equal(towerRoundPresentation({ ...story, roundCap: 20 }).hardLimit, 20);
    assert.equal(towerRoundPresentation({ ...story, roundCap: 50 }).hardLimit, 25);
    const hold = towerRoundPresentation({ ...story, objectiveState: { ...story.objectiveState, kind: 'survive', roundsSurvived: 5 } });
    assert.equal(hold.hudLabel, 'Hold 5/16');
});

test('shared round formatting preserves generic limits and the unbounded fallback', () => {
    const spire = { ...story, ascensionTier: 1 };
    assert.deepEqual(towerRoundPresentation(spire), {
        debriefLabel: 'Round limit', debriefValue: '17 / 25',
        hudLabel: 'Round 17/25 · limit', hudTitle: 'The encounter ends after round 25.', hardLimit: 25,
    });
    assert.deepEqual(towerRoundPresentation({ ...spire, roundCap: 0 }), {
        debriefLabel: 'Rounds', debriefValue: '17',
        hudLabel: 'Round 17', hudTitle: 'Current round 17.', hardLimit: null,
    });
    assert.equal(towerRoundPresentation({ ...story, roundCap: 0 }).hudLabel, 'Round 17/0 · Par 16');
});

test('a visit to the sealed exit is not a win once the squad steps away', () => {
    const exit = {
        status: 'active', round: 3, winner: null, map: { goalOpensRound: 4, objectiveTiles: [83] },
        actors: [{ side: 'squad', hp: 10, pos: 83 }], objectiveState: { kind: 'reach-tile', reachedGoal: true },
    } as TowerSession;
    assert.equal(towerExitProgress(exit), 'Hold the exit until round 4');
    exit.actors[0]!.pos = 82;
    assert.equal(towerExitProgress(exit), 'The exit opens on round 4');
    exit.round++;
    assert.equal(towerExitProgress(exit), 'Reach the goal tile');
    exit.actors[0]!.pos = 83;
    assert.equal(towerExitProgress(exit), 'Hold the exit');
    exit.actors[0]!.hp = 0;
    assert.equal(towerExitProgress(exit), 'Reach the goal tile');
    assert.equal(towerExitProgress({ ...exit, status: 'done', winner: 'enemy' }), 'Exit not reached');
    assert.equal(towerExitProgress({ ...exit, status: 'done', winner: 'squad' }), 'Goal reached');
});

test('a summon cannot keep the squad standing or turn a simultaneous knockout into a clear', () => {
    const fight = {
        ...story, towerId: 'endless-spire', status: 'done', winner: 'enemy', phaseState: { bossId: 'boss' },
        actors: [
            { id: 'fighter', side: 'squad', hp: 0, maxHp: 100, character: {} },
            { id: 'helper', side: 'squad', hp: 100, maxHp: 100, character: { companion: true } },
            { id: 'boss', side: 'enemy', hp: 0, maxHp: 100, character: {} },
        ],
    } as TowerSession;
    const report = towerSquadReport(fight);
    assert.equal(report.size, 1);
    assert.equal(report.standing, 0);
    assert.equal(report.healthPercent, 0);
    assert.match(report.explanation ?? '', /one fighter must survive/);
    assert.equal(towerSquadReport({ ...fight, towerId: 'clan-boss' }).explanation, null);
    fight.actors[2]!.hp = 1;
    assert.equal(towerSquadReport(fight).explanation, null);
    fight.actors[0]!.hp = 25;
    assert.deepEqual(towerSquadReport(fight), { size: 1, standing: 1, healthPercent: 25, explanation: null });
});
