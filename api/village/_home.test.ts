import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceHome, type HomeAction } from './_home.js';
import { snapshotCounters } from '../missions/_weekly-board.js';
import { homeTrainingBusy, latestHome, type HomeProgress, type HomeSkill } from '../../shared/residence.js';

const epoch = Date.parse('2026-12-14T01:00:00Z');
const jutsu = 'starter-nin-earth-1';
function player(fields: Record<string, unknown> = {}) {
    let char: Record<string, unknown> = { level: 30, element: 'Earth', ...fields };
    let now = epoch;
    function step(action: HomeAction, ms: number, hidden = false, skill: HomeSkill = 'fishing', id = '', owner = 'owner', record = {}) {
        now += ms;
        const result = advanceHome(char, record, { action, hidden, owner, target: { skill, id } }, now);
        if (result.ok) char = result.character;
        return result.ok;
    }
    const start = (skill: HomeSkill, id = '', hidden = false, record = {}) => step('start', 0, hidden, skill, id, 'owner', record);
    const pulse = (minutes: number, hidden = false) => {
        for (let i = 0; i < minutes; i++) assert.equal(step('pulse', 60_000, hidden), true);
    };
    return { start, step, pulse, home: () => char.residence as HomeProgress, data: () => char };
}

test('one shared five-hour budget, no idle credit for field missions, with no fractional loss at visibility transitions', () => {
    const p = player({ resourceGathering: { fishingXp: 7, attemptsToday: 2 } });
    assert.ok(p.start('fishing'));
    p.pulse(180);
    assert.ok(p.step('pulse', 0, true));
    assert.ok(p.start('mining', '', true));
    p.pulse(120, true);
    assert.equal(p.home().earned, 40);
    assert.equal(p.home().active, null);
    assert.equal(p.home().elapsed, 18_000_000);
    assert.equal(snapshotCounters(p.data()).fishingXp, 7);
    assert.equal(snapshotCounters(p.data()).miningXp, 0);
    assert.equal((p.data().resourceGathering as { attemptsToday: number }).attemptsToday, 2);
    p.start('hunter');
    assert.equal(p.home().active, null);
    assert.equal(p.home().guide, 0);
});
test('fixed hourly rates, profession choice and no Vanguard rank perk or mastery overflow', () => {
    for (const skill of ['vanguard','healer','petTamer'] as const) {
        const p = player({ profession: skill, professionRank: 2, professionXp: 200 });
        assert.ok(!p.start(skill === 'healer' ? 'petTamer' : 'healer'));
        assert.ok(p.start(skill));
        p.pulse(300);
        assert.equal(p.data().professionXp, 250);
        assert.equal(p.home().active, null);
    }
    const end = player({ profession: 'vanguard', professionXp: 32849 });
    end.start('vanguard');
    end.pulse(6);
    assert.equal(end.data().professionRank, 10);
    assert.equal(end.home().active, null);
    assert.ok(!end.start('vanguard'));
});
test('a save refresh from before the last check-in cannot replace the running practice', () => {
    const home = (patch: Partial<HomeProgress>): HomeProgress => ({ day: '2026-12-30', elapsed: 0, earned: 0, rows: [], active: null, guide: 0, gathered: {}, ...patch });
    const running = home({ elapsed: 60_000, active: { skill: 'fishing', id: '', owner: 'a', cursor: 1, hidden: false, paused: false } });
    assert.equal(latestHome(home({}), running), running);
    assert.equal(latestHome(undefined, running), running);
    const saved = home({ elapsed: 120_000 });
    assert.equal(latestHome(saved, undefined), saved);
    const stopped = home({ elapsed: 90_000 });
    assert.equal(latestHome(home({ elapsed: 60_000 }), stopped), stopped);
    // Practice on another device, or a new day, is newer than this tab's last reply.
    assert.equal(latestHome(saved, stopped), saved);
    const tomorrow = home({ day: '2026-12-31' });
    assert.equal(latestHome(tomorrow, stopped), tomorrow);
});

test('Hunter guide has a separate cosmetic track and survives the daily reset', () => {
    const p = player({ hunterRank: 2 });
    p.start('hunter', '', true);
    p.pulse(300, true);
    assert.equal(p.home().guide, 25);
    assert.equal(p.data().hunterRank, 2);
    assert.ok(p.step('start', 86400000));
    assert.equal(p.home().earned, 0);
    assert.equal(p.home().guide, 25);
});
test('per-target fractions survive switches and a stop, expired or duplicate pulses cannot pay', () => {
    const p = player();
    p.start('fishing');
    p.pulse(3);
    assert.ok(!p.step('pulse', 0, false, 'mining', '', 'second'));
    assert.ok(p.step('stop', 0));
    assert.ok(!p.step('pulse', 0));
    p.start('mining');
    p.pulse(3);
    p.start('fishing');
    p.pulse(3);
    assert.equal(p.home().earned, 1);
    p.step('pause', 0);
    p.step('resume', 85000);
    p.step('pulse', 0);
    assert.equal(p.home().elapsed, 540000);
    assert.ok(!p.step('pulse', 91000));
    assert.ok(p.start('hunter'));
    assert.equal(p.home().elapsed, 540000);
});
test('only a learned, available jutsu trains and respects active and queued lessons', () => {
    const p = player({ jutsuMastery: [{ jutsuId: jutsu, level: 1, xp: 49 }] });
    assert.ok(!p.start('jutsu', 'unknown'));
    for (const activeJutsuTraining of [{ jutsuId: jutsu }, { next: { jutsuId: jutsu } }]) {
        assert.ok(!p.start('jutsu', jutsu, false, { activeJutsuTraining }));
    }
    assert.ok(p.start('jutsu', jutsu));
    assert.ok(homeTrainingBusy(p.data(), 'jutsu', jutsu, epoch));
    p.pulse(6);
    assert.deepEqual(p.data().jutsuMastery, [{ jutsuId: jutsu, level: 2, xp: 0 }]);
    assert.ok(!player({ jutsuMastery: [{ jutsuId: jutsu, level: 30, xp: 0 }] }).start('jutsu', jutsu));
});
test('selecting an eligible pet levels only that pet', () => {
    const pet = { id: 'kit', level: 1, xp: 99, maxLevel: 10 };
    for (const busy of [{ expedition: {} }, { training: {} }]) assert.ok(!player({ pets: [{ ...pet, ...busy }] }).start('pet', 'kit'));
    const p = player({ pets: [pet, { ...pet, id: 'cub' }] });
    assert.ok(p.start('pet', 'cub'));
    assert.ok(homeTrainingBusy(p.data(), 'pet', 'cub', epoch));
    p.pulse(6);
    const pets = p.data().pets as typeof pet[];
    assert.deepEqual(pets[0], pet);
    assert.equal(pets[1].level, 2);
    assert.equal(pets[1].xp, 0);
});
test('a crossing pulse settles the old day and releases the session at UTC midnight', () => {
    const p = player();
    p.step('start', 23 * 3600000 - 360000, false, 'hunter');
    p.pulse(5);
    p.step('pulse', 75000);
    assert.equal(p.home().guide, 1);
    assert.equal(p.home().elapsed, 0);
    assert.equal(p.home().active, null);
});

test('a locked phone settles once at half rate, bounded by the entire remaining daily time', () => {
    const p = player();
    p.start('fishing');
    p.pulse(60);
    p.step('pulse', 0, true);
    assert.equal(p.step('wake', 2 * 3600000, false, 'mining', '', 'wrong-tab'), false);
    assert.ok(p.step('wake', 0));
    assert.equal(p.home().earned, 20);
    assert.equal(p.home().elapsed, 3 * 3600000);
    assert.equal(p.home().active?.skill, 'fishing');
    p.step('wake', 0);
    assert.equal(p.home().earned, 20);
    p.step('pulse', 0, true);
    assert.ok(p.step('wake', 7 * 3600000));
    assert.equal(p.home().earned, 30);
    assert.equal(p.home().elapsed, 5 * 3600000);
    assert.equal(p.home().active, null);
});

test('unacknowledged screen locks recover at half rate, ordinary departures and replaced visits cannot', () => {
    const p = player();
    p.start('hunter');
    assert.ok(p.step('wake', 3 * 3600000));
    assert.equal(p.home().guide, 15);
    p.step('stop', 0);
    assert.equal(p.step('wake', 3600000), false);
    p.start('hunter', '', true);
    assert.ok(p.step('start', 3600000, false, 'fishing', '', 'new-device'));
    assert.equal(p.step('wake', 1), false);
    assert.equal(p.home().guide, 15);
    assert.equal(p.home().active?.skill, 'fishing');
});

test('a delayed phone lock counts the entire gap once at the background rate for its owner', () => {
    const p = player();
    p.start('fishing');
    assert.ok(!p.step('pulse', 12 * 60_000, true, 'fishing', '', 'different-tab'));
    assert.ok(p.step('pulse', 0, true));
    assert.equal(p.home().earned, 1);
    assert.equal(p.home().elapsed, 720_000);
    assert.ok(p.step('wake', 0));
    assert.equal(p.home().earned, 1);
    p.pulse(6);
    assert.equal(p.home().earned, 2);
    assert.equal(p.home().elapsed, 1_080_000);
    p.step('stop', 0);
    assert.ok(!p.step('pulse', 720_000, true));
});

test('a sleeping practice preserves XP past a jutsu level and stops exactly at a max pet level', () => {
    const p = player({ jutsuMastery: [{ jutsuId: jutsu, level: 1, xp: 49 }] });
    p.start('jutsu', jutsu, true);
    p.step('wake', 3 * 3600000);
    assert.deepEqual(p.data().jutsuMastery, [{ jutsuId: jutsu, level: 2, xp: 14 }]);
    const q = player({ pets: [{ id: 'cub', level: 9, maxLevel: 10, xp: 898 }] });
    q.start('pet', 'cub', true);
    q.step('wake', 5 * 3600000);
    assert.equal(q.home().elapsed, 24 * 60000);
    assert.equal(q.home().earned, 2);
    assert.equal(q.home().active, null);
});
