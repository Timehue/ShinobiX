import test from 'node:test';
import assert from 'node:assert/strict';
import type { TowerActor, TowerSession } from './towers-api';
import { buildTowerPhaseBanner } from './tower-phase-banner';

function bannerBattle(mechanic: string) {
    const boss = { id: 'boss', side: 'enemy', name: 'Watcher', hp: 300, shield: 0, character: { mechanic } } as TowerActor;
    const guard = { ...boss, id: 'guard', name: 'Guard', character: {} };
    const session = {
        runId: 'spire-floor-4', actors: [boss, guard], status: 'active',
        phaseState: { bossId: boss.id, pendingPhases: [15], triggeredPhases: [70, 40] },
        objectiveState: { kind: 'boss', completed: false, failed: false },
    } as TowerSession;
    return { session, boss, guard, banner: () => buildTowerPhaseBanner(session, boss, mechanic) };
}

test('Bulwark follows living guards, including a guard defeated during the announcement', () => {
    const { guard, banner } = bannerBattle('bulwark');
    const guarded = banner()!;
    assert.match(guarded.instruction, /40%/);
    assert.match(guarded.instruction, /Defeat 1 guard to remove Bulwark's damage reduction/);
    guard.hp = 0;
    const exposed = banner()!;
    assert.equal(exposed.key, guarded.key);
    assert.doesNotMatch(exposed.title, /hardens/);
    assert.doesNotMatch(exposed.instruction, /Bulwark is active/i);
    assert.match(exposed.instruction, /Bulwark is down/i);
});

test('the Story banner combines the remaining barrier count and shield advice for a live boss', () => {
    const { session, boss } = bannerBattle('summon');
    session.objectiveState = { ...session.objectiveState, bossUnlocked: false, addsRemaining: 1 };
    boss.character.aegis = true;
    const first = buildTowerPhaseBanner(session, boss)!;
    assert.match(first.instruction, /Defeat 1 reinforcement to break the boss barrier/);
    assert.match(first.instruction, /Aegis.*Break each shield before committing burst damage/);
    boss.shield = 75;
    const raised = buildTowerPhaseBanner(session, boss)!;
    assert.equal(raised.key, first.key);
    assert.match(raised.instruction, /Break the shield \(75 shield points\) before a heavy attack/);
    assert.doesNotMatch(raised.instruction, /Aegis forms/);
});

test('a delayed wave keeps the boss barrier up without pretending the arena already has targets', () => {
    const { session, boss, guard, banner } = bannerBattle('summon');
    session.actors = [boss];
    session.pendingEnemyWaves = [{ round: 6, actors: [guard] }];
    session.objectiveState = { ...session.objectiveState, bossUnlocked: false, addsRemaining: 1 };
    assert.match(banner()!.instruction, /1 reinforcement.*(?:incoming|arriv)/i);
    guard.hp = 0;
    session.objectiveState = { ...session.objectiveState, bossUnlocked: true, addsRemaining: 0 };
    assert.doesNotMatch(banner()!.instruction, /entered|eliminate/i);
});

test('only a live phase change gives instructions and the current boss takes priority over the floor preview', () => {
    const { session, boss, banner } = bannerBattle('regen');
    const actual = buildTowerPhaseBanner(session, boss, 'enrage', 'Outdated')!;
    assert.match(actual.title, /Watcher/);
    assert.doesNotMatch(actual.title, /fury/);
    assert.match(actual.instruction, /regenerat.*outpace its end-of-round healing/);
    boss.hp = 0;
    assert.equal(banner(), null);
    boss.hp = 10;
    session.status = 'done';
    assert.equal(banner(), null);
    assert.equal(buildTowerPhaseBanner(session, undefined), null);
});

test('shield, enrage and changed terrain can all be explained in one phase', () => {
    const { boss, banner } = bannerBattle('enrage');
    boss.character.phasePillars = 2;
    boss.shield = 75;
    assert.match(banner()!.instruction, /75 shield.*damage is up.*new pillars/);
});

test('enrage only asks the player to defend an ally while another squad member is alive', () => {
    const { session, guard, banner } = bannerBattle('enrage');
    const player = { ...guard, id: 'player', side: 'squad' as const };
    const ally = { ...player, id: 'ally' };
    session.actors.push(player, ally);
    assert.match(banner()!.instruction, /protect the weakest ally/i);
    ally.hp = 0;
    assert.doesNotMatch(banner()!.instruction, /ally/);
    assert.match(banner()!.instruction, /damage is up/);
});
