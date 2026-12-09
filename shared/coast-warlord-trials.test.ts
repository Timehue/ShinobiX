import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { builtinAiProfile } from '../api/_ai-profile-catalog.js';
import { coastSitesInSector } from './coast-world.js';
import { COAST_EXPEDITIONS } from './coast-expeditions.js';
import { COAST_TRIAL_IDS, COAST_WARLORD_RUNS, COAST_WARLORD_TITLES, THRONE_OF_EXILES } from './coast-warlord-trials.js';

test('three trials and the Throne, in their planned sectors, apart from the five expeditions', () => {
    assert.deepEqual(COAST_TRIAL_IDS, ['shattered-standard', 'nameless-hunt', 'black-covenant']);
    assert.deepEqual(Object.values(COAST_WARLORD_RUNS).map((def) => [def.id, def.sector]), [
        ['shattered-standard', 143], ['nameless-hunt', 141], ['black-covenant', 145], ['throne-of-exiles', 150],
    ]);
    for (const id of Object.keys(COAST_WARLORD_RUNS)) assert.equal(Object.hasOwn(COAST_EXPEDITIONS, id), false, `${id} is not one of the five expeditions`);
    assert.equal(THRONE_OF_EXILES.requiresQuest?.id, 'crossing-war-5');
    assert.equal(new Set(COAST_WARLORD_TITLES).size, 4);
});

test('every trial foe fights with a kit the game has, keys are unique, and the masters are bosses', () => {
    for (const def of Object.values(COAST_WARLORD_RUNS)) {
        const foes = [...Object.values(def.routes).flatMap((route) => route.foes), def.hazard, ...def.acts.flatMap((act) => act.foes), def.champion];
        for (const foe of foes) assert.ok(builtinAiProfile(foe.profile), `${def.id}/${foe.key}: ${foe.profile}`);
        assert.equal(new Set(foes.map((foe) => foe.key)).size, foes.length, `${def.id}: a foe key repeats`);
        assert.deepEqual([def.champion.role, def.champion.count], ['boss', 1], def.id);
        // Harder than any expedition's champion.
        assert.ok(def.champion.hpPct > 180 && def.champion.statPct > 110, def.id);
        assert.equal(def.routes.third.pledge, 'nameless', def.id);
    }
});

test('every trial, the Throne and every expedition is entered only from its own painted site in its sector', () => {
    const coastWorld = readFileSync(resolve('shinobij.client/src/screens/world-map/CoastWorld.tsx'), 'utf8');
    for (const def of [...Object.values(COAST_EXPEDITIONS), ...Object.values(COAST_WARLORD_RUNS)]) {
        const entries = [...coastWorld.matchAll(/"([a-z0-9-]+)": "([a-z0-9-]+)"/g)].filter((match) => match[2] === def.id).map((match) => match[1]!);
        const gate = coastSitesInSector(def.sector).find((site) => site.id === def.gateSite);
        assert.ok(gate, `${def.id}: ${def.gateSite} is in sector ${def.sector}`);
        assert.ok(gate.sprite && gate.scene, `${def.id}: ${def.gateSite} is painted`);
        assert.deepEqual(entries, [def.gateSite], def.id);
    }
});
