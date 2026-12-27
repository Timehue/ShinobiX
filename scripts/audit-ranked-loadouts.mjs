// Run locally with node --import tsx scripts/audit-ranked-loadouts.mjs.
// Cross the same builds in both seats with both openers. No live player data.
import assert from 'node:assert/strict';
import { LOADOUT_CAP_BASE, LOADOUT_CAP_SUB } from '../api/_entitlements.js';
import { makeLevelRoster, simulateFight } from './pvp-level-balance-sim.js';

assert.equal(LOADOUT_CAP_SUB, LOADOUT_CAP_BASE + 1, 'This experiment varies one technique at a time.');

function score(sets) {
    const outcomes = sets.flat();
    const games = outcomes.length;
    assert.ok(games);
    const wins = outcomes.filter(value => value === 1).length;
    const losses = outcomes.filter(value => value === 0).length;
    const draws = games - wins - losses;
    return { games, wins, draws, losses, scored: (wins + draws / 2) / games };
}

function cross(regular, supporter) {
    const outcomes = [];
    for (const opener of ['p1', 'p2']) {
        for (const [p1, p2, seat] of [[regular, supporter, 'p2'], [supporter, regular, 'p1']]) {
            const { winner } = simulateFight(p1, p2, opener);
            outcomes.push(winner === 'draw' ? 0.5 : Number(winner === seat));
        }
    }
    return outcomes;
}

// Retain build identity, gear and the relative order and mastery of every
// remaining technique. Only common starter attacks can vary in this sample.
function without(build, full, omitted) {
    const copy = structuredClone(build);
    const source = full.fighter.character;
    const loadout = source.jutsu.filter(move => move.id !== omitted);
    const mastery = source.jutsuMastery.filter(row => row.jutsuId !== omitted);
    assert.equal(loadout.length, LOADOUT_CAP_BASE);
    assert.deepEqual(loadout.map(move => move.id), mastery.map(row => row.jutsuId));
    copy.loadoutSize = LOADOUT_CAP_BASE;
    copy.jutsu = structuredClone(loadout);
    copy.fighter.character.jutsu = copy.jutsu;
    copy.fighter.character.jutsuMastery = structuredClone(mastery);
    return copy;
}

function atLevel(level) {
    const bases = makeLevelRoster(level, { loadoutSize: LOADOUT_CAP_BASE });
    const full = makeLevelRoster(level, { loadoutSize: LOADOUT_CAP_SUB });
    assert.equal(bases.length, full.length);
    const equal = [], usual = [], varied = [];
    const perBuild = bases.map((base, i) => {
        const plus = full[i];
        const alternatives = plus.jutsu.filter(move =>
            move.id.startsWith('starter-') && move.id !== 'starter-universal-flicker');
        const extra = plus.jutsu.at(-1);
        assert.equal(extra.id, alternatives.pop()?.id);
        const control = without(plus, plus, extra.id);
        const { patreon, ...same } = control.fighter.character;
        assert.equal(patreon.active, true);
        assert.deepEqual(same, base.fighter.character);
        equal.push(cross(base, control));
        const standard = cross(base, plus);
        usual.push(standard);
        const changes = alternatives.map(move => cross(without(base, plus, move.id), plus));
        varied.push(...changes);
        return {
            rank: base.bloodlineRank, role: base.archetype, extra: extra.name,
            standard: score([standard]), varied: score(changes),
        };
    });
    return {
        level, equal: score(equal), usual: score(usual), varied: score(varied),
        buildAverage: perBuild.reduce((sum, row) => sum + row.varied.scored, 0) / perBuild.length,
        perBuild,
    };
}

for (const level of [10, 25, 50, 80, 100]) {
    const report = atLevel(level);
    console.log(JSON.stringify(report));
}
