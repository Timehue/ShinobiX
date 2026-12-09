import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { builtinAiProfile } from '../_ai-profile-catalog.js';
import { coastSitesInSector } from '../../shared/coast-world.js';
import { COAST_REGION_LEVELS } from '../../shared/world-maps.js';
import {
    COAST_BOONS, COAST_EXPEDITIONS, COAST_SHOP, coastBankPayout, coastExpeditionFoes, coastExpeditionLevel,
    type CoastExpeditionStage,
} from '../../shared/coast-expeditions.js';
import { applyCoastExpChoice, coastShrineOffers, endCoastExpRun, type CoastExpeditionRun } from './_expedition.js';
import { applyCoastBoons, coastFavourStat } from './_expedition-fight.js';

test('every expedition foe fights with a kit the game has, and every foe key is unique', () => {
    for (const def of Object.values(COAST_EXPEDITIONS)) {
        const foes = [...Object.values(def.routes).flatMap((route) => route.foes), def.hazard, ...def.acts.flatMap((act) => act.foes), def.champion];
        for (const foe of foes) assert.ok(builtinAiProfile(foe.profile), `${def.id}/${foe.key}: ${foe.profile} is not a built-in kit`);
        assert.equal(new Set(foes.map((foe) => foe.key)).size, foes.length, `${def.id}: a foe key repeats`);
    }
});

test('an expedition is entered from a building that exists in its sector, as the coast map names it', () => {
    const coastWorld = readFileSync(resolve('shinobij.client/src/screens/world-map/CoastWorld.tsx'), 'utf8');
    for (const def of Object.values(COAST_EXPEDITIONS)) {
        const sites = coastSitesInSector(def.sector).map((site) => site.id);
        const entries = [...coastWorld.matchAll(/"([a-z0-9-]+)": "([a-z0-9-]+)"/g)].filter((match) => match[2] === def.id).map((match) => match[1]!);
        assert.ok(entries.some((id) => sites.includes(id)), `${def.id} has no entry building in sector ${def.sector}`);
        assert.ok(entries.includes(def.gateSite), `${def.id}'s own gate ${def.gateSite} is wired for when it is painted`);
        assert.ok(COAST_REGION_LEVELS[def.region - 1], `${def.id}: region ${def.region} has levels`);
    }
});

test('one expedition per region, each with two open routes, a Nameless third, a boss champion and its own gate', () => {
    const defs = Object.values(COAST_EXPEDITIONS);
    assert.deepEqual(defs.map((def) => def.region).sort(), [1, 2, 3, 4, 5]);
    assert.equal(new Set(defs.map((def) => def.gateSite)).size, defs.length);
    for (const def of defs) {
        assert.equal(def.routes.intercept.pledge, undefined, def.id);
        assert.equal(def.routes.follow.pledge, undefined, def.id);
        assert.equal(def.routes.third.pledge, 'nameless', def.id);
        assert.ok(def.routes.follow.bonusSpoils, `${def.id}: following pays a bigger cache`);
        assert.ok(def.routes.intercept.pouch && def.routes.third.pouch && !def.routes.follow.pouch, `${def.id}: only the long way faces the hazard`);
        assert.equal(def.champion.count, 1, def.id);
        assert.match(def.gateSite, new RegExp(`-gate-${def.sector}$`), def.id);
        assert.equal(def.sector >= 101 + (def.region - 1) * 10 && def.sector <= 100 + def.region * 10, true, `${def.id}: sector ${def.sector} is in region ${def.region}`);
    }
    assert.deepEqual(COAST_EXPEDITIONS['emptied-garrison']!.requiresQuest?.id, 'crossing-war-1');
});

test('the pouch skips act II\'s hazard; the long way faces it', () => {
    const def = COAST_EXPEDITIONS['relay-ford']!;
    const act2 = (route: 'intercept' | 'follow' | 'third') => coastExpeditionFoes(def, 'act2', route).map((foe) => foe.key);
    assert.deepEqual(act2('intercept'), ['convoy']);
    assert.deepEqual(act2('third'), ['convoy']);
    assert.deepEqual(act2('follow'), ['hazard', 'convoy']);
    for (const stage of ['route', 'check1', 'shrine', 'over'] as CoastExpeditionStage[]) assert.deepEqual(coastExpeditionFoes(def, stage, 'follow'), []);
});

test('the level is the party\'s highest, never below the region', () => {
    assert.equal(coastExpeditionLevel([82, 90], 80), 90);
    assert.equal(coastExpeditionLevel([70], 80), 80);
    assert.equal(coastExpeditionLevel([120], 80), 100);
});

test('banking pays Tide Coins and a quarter as standing, capped', () => {
    assert.deepEqual(coastBankPayout(101), { tideCoins: 101, standing: 25 });
    assert.deepEqual(coastBankPayout(-5), { tideCoins: 0, standing: 0 });
    assert.equal(coastBankPayout(5_000).tideCoins, 1_000);
});

test('shrine offers are drawn from the run id and do not repeat', () => {
    const offers = coastShrineOffers('cexp-' + 'a'.repeat(32), 5);
    assert.equal(new Set(offers).size, 5);
    assert.deepEqual(coastShrineOffers('cexp-' + 'a'.repeat(32), 3), offers.slice(0, 3));
    for (const id of offers) assert.ok(COAST_BOONS.some((boon) => boon.id === id));
});

test('boons raise the stats they name, and the favour raises the school\'s offense', () => {
    const character = { stats: { taijutsuOffense: 1000, taijutsuDefense: 1000, speed: 500, ninjutsuOffense: 100 } };
    const edged = applyCoastBoons(character, ['reed-edge', 'salt-skin', 'ford-runner'], coastFavourStat('Ninjutsu')).stats as Record<string, number>;
    assert.equal(edged.taijutsuOffense, 1080);
    assert.equal(edged.taijutsuDefense, 1100);
    assert.equal(edged.speed, 550);
    assert.equal(edged.ninjutsuOffense, Math.floor(108 * 1.12));
    assert.equal(coastFavourStat('Nonsense'), 'taijutsuOffense');
});

const base = (patch: Partial<CoastExpeditionRun> = {}): CoastExpeditionRun => ({
    id: 'cexp-' + 'b'.repeat(32), expedition: 'relay-ford', leader: 'p', members: [{ slug: 'p', displayName: 'P' }],
    startedAt: 0, endsAt: 10_000, status: 'active', infamy: 0, infamyIds: [], level: 80, stage: 'check1', fightIndex: 0,
    spoils: 40, boons: [], shop: {}, hpPct: { p: 50 }, beaten: [], recentRequests: [], ...patch,
});

test('a choice is refused out of its stage, during a fight, or after the run is over', () => {
    assert.equal((applyCoastExpChoice(base({ stage: 'act1' }), { kind: 'bank' }, 'req-00001', 1) as { code: string }).code, 'wrong-stage');
    assert.equal((applyCoastExpChoice(base({ fight: { id: 'f', seed: 1, startedAt: 0, stage: 'act1', foeKey: 'courier' } }), { kind: 'bank' }, 'req-00002', 1) as { code: string }).code, 'in-fight');
    assert.equal((applyCoastExpChoice(base(), { kind: 'bank' }, 'req-00003', 20_000) as { code: string }).code, 'run-over');
    assert.equal((applyCoastExpChoice(base({ spoils: 20 }), { kind: 'shop', item: 'full-mend' }, 'req-00004', 1) as { code: string }).code, 'spoils');
});

test('the same request id is answered once', () => {
    const first = applyCoastExpChoice(base(), { kind: 'shop', item: 'field-dressing' }, 'req-00010', 1);
    assert.ok(first.ok && first.changed);
    const again = applyCoastExpChoice((first as { run: CoastExpeditionRun }).run, { kind: 'shop', item: 'field-dressing' }, 'req-00010', 1);
    assert.ok(again.ok && !again.changed);
    assert.equal((again as { run: CoastExpeditionRun }).run.spoils, 40 - COAST_SHOP[0]!.spoils);
});

test('only a banked run keeps its Spoils', () => {
    assert.equal(endCoastExpRun(base(), 'banked', 5).spoils, 40);
    for (const end of ['lost', 'expired', 'forfeit'] as const) assert.equal(endCoastExpRun(base(), end, 5).spoils, 0);
});
