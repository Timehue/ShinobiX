import test from 'node:test';
import assert from 'node:assert/strict';
import { pickAiAction } from './_engine.js';
import { getFloor } from './_floor-catalog.js';
import { buildTowerEncounter, sealSquadBossArea } from './_encounter.js';
import { hexDistance } from '../combat-core/grid.js';
import type { TowerActor } from './_tower-session.js';

// Owner 2026-12-10: a boss that fights more than one player uses area moves.

const member = (id: string) => ({ id, name: id, ownerSlug: id, ai: false, character: { maxHp: 1000 } });

const SINGLE = { id: 'test-big-hit', name: 'Big Hit', type: 'Ninjutsu', element: 'Fire', ap: 60, range: 4, effectPower: 60, method: 'SINGLE', target: 'OPPONENT', cooldown: 3, aiPriority: 99 };
const AREA = { id: 'test-quake', name: 'Quake', type: 'Ninjutsu', element: 'Earth', ap: 60, range: 4, effectPower: 40, method: 'AOE_BURST', target: 'OPPONENT', cooldown: 3, aiPriority: 10 };

function bossFacingTwo(spread: boolean, packed: boolean) {
    const floor = getFloor(5)!;
    const session = buildTowerEncounter({ floor, runId: 'squad-area', seed: 7, partySize: 2, now: 1000, squad: [member('a'), member('b')] });
    const boss = session.actors.find(a => a.id === session.phaseState.bossId)!;
    // Only the boss and the two players remain, so nothing else steers the pick.
    session.actors = session.actors.filter(a => a === boss || a.side === 'squad');
    delete session.pendingEnemyWaves;
    boss.character = { ...boss.character, jutsu: [structuredClone(SINGLE), structuredClone(AREA)], aiAoeSpread: spread, aiTargetMode: undefined, mechanic: undefined };
    boss.cooldowns = {}; boss.chakra = boss.maxChakra; boss.stamina = boss.maxStamina; boss.statuses = [];
    const [a, b] = session.actors.filter(x => x.side === 'squad') as [TowerActor, TowerActor];
    const w = session.map.width;
    const free = Array.from({ length: w * session.map.height }, (_, t) => t)
        .filter(t => !session.map.blockedTiles.includes(t) && t !== boss.pos);
    const first = free.find(t => hexDistance(boss.pos, t, w) === 3)!;
    const second = free.find(t => t !== first && hexDistance(boss.pos, t, w) <= 4
        && (packed ? hexDistance(first, t, w) === 1 : hexDistance(first, t, w) >= 4))!;
    assert.ok(first !== undefined && second !== undefined, 'test layout found');
    a.pos = first; b.pos = second;
    session.turnQueue = [boss.id]; session.activeIndex = 0; session.activeAp = 100; session.actionsThisTurn = 0; session.round = 4;
    return { session, boss };
}

test('a squad boss casts its area move when it catches two players', () => {
    const { session, boss } = bossFacingTwo(true, true);
    const action = pickAiAction(session, boss, () => .5) as { type: string; jutsuId?: string };
    assert.equal(action.type, 'jutsu');
    assert.equal(action.jutsuId, AREA.id);
});

test('a squad boss still takes its best single hit when the players are spread out', () => {
    const { session, boss } = bossFacingTwo(true, false);
    const action = pickAiAction(session, boss, () => .5) as { type: string; jutsuId?: string };
    assert.equal(action.jutsuId, SINGLE.id);
});

test('a boss sealed without the flag keeps the old pick, so runs in progress replay unchanged', () => {
    const { session, boss } = bossFacingTwo(false, true);
    const action = pickAiAction(session, boss, () => .5) as { type: string; jutsuId?: string };
    assert.equal(action.jutsuId, SINGLE.id);
});

test('a squad boss with no damaging area move learns its school burst; a solo boss is left alone', () => {
    const actor = (jutsu: unknown[]) => ({ character: { specialty: 'Genjutsu', jutsu } }) as unknown as TowerActor;
    const groundOnly = [{ id: 'mire', method: 'AOE_SPIRAL', target: 'EMPTY_GROUND', effectPower: 0 }, { id: 'wail', method: 'SINGLE', effectPower: 50 }];

    const solo = actor(structuredClone(groundOnly));
    sealSquadBossArea(solo, 1);
    assert.equal(solo.character.aiAoeSpread, undefined);
    assert.deepEqual((solo.character.jutsu as Array<{ id: string }>).map(j => j.id), ['mire', 'wail']);

    const squad = actor(structuredClone(groundOnly));
    sealSquadBossArea(squad, 3);
    assert.equal(squad.character.aiAoeSpread, true);
    const added = (squad.character.jutsu as Array<Record<string, unknown>>).at(-1)!;
    assert.equal(added.id, 'starter-gen-earth-aoe');
    assert.equal(added.method, 'AOE_BURST');

    const armed = actor([{ id: 'quake', method: 'AOE_BURST', target: 'OPPONENT', effectPower: 40 }]);
    sealSquadBossArea(armed, 2);
    assert.deepEqual((armed.character.jutsu as Array<{ id: string }>).map(j => j.id), ['quake'], 'an authored area move is kept as the only one');
});

test('floors 7, 10 and 12 give their boss extra area moves against a squad only', () => {
    const expected: Record<number, string[]> = { 7: ['revenant-grave-tide'], 10: ['sovereign-ashfall-crown'], 12: ['archivist-thunder-codex'] };
    for (const [floorId, ids] of Object.entries(expected)) {
        const floor = getFloor(Number(floorId))!;
        const kitIds = (partySize: number) => {
            const squad = Array.from({ length: partySize }, (_, i) => member(`m${i}`));
            const session = buildTowerEncounter({ floor, runId: `extra-${floorId}`, seed: 3, partySize, now: 1000, squad });
            const boss = session.actors.find(a => a.id === session.phaseState.bossId)!;
            return { ids: (boss.character.jutsu as Array<{ id: string }>).map(j => j.id), areaFirst: boss.character.aiAreaFirst };
        };
        const solo = kitIds(1), squad = kitIds(3);
        for (const id of ids) {
            assert.ok(squad.ids.includes(id), `floor ${floorId} squad boss learns ${id}`);
            assert.ok(!solo.ids.includes(id), `floor ${floorId} solo boss does not`);
        }
        assert.equal(squad.areaFirst, floorId === '10' ? true : undefined, `floor ${floorId} area-first`);
        assert.equal(solo.areaFirst, undefined);
    }
});

test('an area-first boss strikes a lone player with its area move ahead of a single hit', () => {
    const { session, boss } = bossFacingTwo(true, false);
    boss.character.aiAreaFirst = true;
    const action = pickAiAction(session, boss, () => .5) as { type: string; jutsuId?: string };
    assert.equal(action.jutsuId, AREA.id);
});

test('every multi-player Story and Spire boss carries a damaging area move', () => {
    for (const floorId of [1, 3, 5, 7, 8, 9, 10, 12, 15]) {
        const floor = getFloor(floorId);
        if (!floor?.boss) continue;
        const session = buildTowerEncounter({ floor, runId: `area-${floorId}`, seed: 3, partySize: 3, now: 1000, squad: [member('a'), member('b'), member('c')] });
        const boss = session.actors.find(a => a.id === session.phaseState.bossId)!;
        assert.equal(boss.character.aiAoeSpread, true, `floor ${floorId}`);
        const area = (boss.character.jutsu as Array<Record<string, unknown>>).filter(j =>
            ['AOE_BURST', 'AOE_SPIRAL', 'AOE_CIRCLE', 'AOE_LINE'].includes(String(j.method)) && Number(j.effectPower) > 0 && j.target !== 'EMPTY_GROUND');
        assert.ok(area.length > 0, `floor ${floorId} boss has an area move`);
    }
});
