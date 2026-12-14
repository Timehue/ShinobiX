import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { builtinAiProfile } from '../_ai-profile-catalog.js';
import { coastSitesInSector } from '../../shared/coast-world.js';
import { COAST_WARLORD_RUNS } from '../../shared/coast-warlord-trials.js';
import { COAST_REGION_LEVELS } from '../../shared/world-maps.js';
import {
    COAST_BOONS, COAST_EXPEDITIONS, COAST_SHOP, coastBankPayout, coastExpeditionFoes, coastExpeditionLevel,
    type CoastExpeditionStage,
} from '../../shared/coast-expeditions.js';
import { adviseCoastParty, coastAdviceView } from './_expedition-advice.js';
import { applyCoastExpChoice, coastNewBlessings, coastShrineOffers, endCoastExpRun, type CoastExpeditionRun } from './_expedition.js';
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
    const floor = readFileSync(resolve('shinobij.client/src/lib/coast-run-floor.ts'), 'utf8');
    assert.ok(coastWorld.includes('expedition={EXPEDITION_AT[site.id]}'));
    assert.ok(coastWorld.includes('import { EXPEDITION_AT } from "../../lib/coast-run-floor"'));
    for (const def of [...Object.values(COAST_EXPEDITIONS), ...Object.values(COAST_WARLORD_RUNS)]) {
        const sites = coastSitesInSector(def.sector).map((site) => site.id);
        const entries = [...floor.matchAll(/"([a-z0-9-]+)": "([a-z0-9-]+)"/g)].filter((match) => match[2] === def.id).map((match) => match[1]!);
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

test('a dressing is only charged when at least one member can use the healing', () => {
    const run = base({ hpPct: {} });
    const item = { kind: 'shop', item: 'field-dressing' } as const;
    const full = applyCoastExpChoice(run, item, 'heal-00001', 1);
    assert.ok(!full.ok && full.code === 'full-health');
    assert.deepEqual(run.shop, {});
    assert.equal(run.spoils, 40);
    const party = base({ members: [...run.members, { slug: 'q', displayName: 'Q' }], hpPct: { p: 100, q: 90 } });
    const healed = applyCoastExpChoice(party, item, 'heal-00002', 1);
    assert.ok(healed.ok && healed.changed);
    assert.equal(healed.run.spoils, 25);
    assert.deepEqual(healed.run.hpPct, { p: 100, q: 100 });
    const replay = applyCoastExpChoice(healed.run, item, 'heal-00002', 1);
    assert.ok(replay.ok && !replay.changed);
    const second = applyCoastExpChoice(healed.run, item, 'heal-00003', 1);
    assert.ok(!second.ok && second.code === 'full-health');
});

test('a healthy squad draws useful blessings and sees the exact number still available before paying', () => {
    for (const page of [false, true]) {
        const start = base({ hpPct: {}, prep: page ? { 'illuminated-page': 'p' } : {} });
        const enter = applyCoastExpChoice(start, { kind: 'continue' }, 'shrine-0001', 1);
        assert.ok(enter.ok);
        const first = enter.run.shrine!.offers;
        assert.equal(first.length, page ? 4 : 3);
        assert.ok(!first.includes('second-wind'));
        const extra = coastNewBlessings(enter.run);
        assert.equal(extra.length, page ? 1 : 2);
        const reveal = applyCoastExpChoice(enter.run, { kind: 'reveal' }, 'shrine-0002', 1);
        assert.ok(reveal.ok);
        assert.deepEqual(reveal.run.shrine!.offers, [...first, ...extra]);
        assert.equal(new Set(reveal.run.shrine!.offers).size, 5);
        assert.equal(reveal.run.spoils, 30);
        assert.deepEqual(coastNewBlessings(reveal.run), []);
        const again = applyCoastExpChoice(reveal.run, { kind: 'reveal' }, 'shrine-0002', 1);
        assert.ok(again.ok && !again.changed && again.run.spoils === 30);
    }
    const before = base({ stage: 'shrine', shrine: { offers: ['second-wind', 'salt-skin', 'reed-edge'] }, hpPct: {} });
    const wasted = applyCoastExpChoice(before, { kind: 'boon', boon: 'second-wind' }, 'shrine-0003', 1);
    assert.ok(!wasted.ok && wasted.code === 'full-health');
    const keep = applyCoastExpChoice(before, { kind: 'reveal' }, 'shrine-0004', 1);
    assert.ok(keep.ok);
    assert.deepEqual(keep.run.shrine!.offers.slice(0, 3), before.shrine!.offers);
    const ally = { slug: 'q', displayName: 'Q' };
    const hurt = { ...before, members: [...before.members, ally], hpPct: { q: 40 } };
    const heal = applyCoastExpChoice(hurt, { kind: 'boon', boon: 'second-wind' }, 'shrine-0005', 1);
    assert.ok(heal.ok);
    assert.deepEqual(heal.run.hpPct, { p: 100, q: 70 });
});

test('the keeper clears obsolete suggestions and shows healing only where it can be used and afforded', () => {
    const members = [...base().members, { slug: 'q', displayName: 'Q' }];
    const party = base({ members, hpPct: { q: 80 }, spoils: 15 });
    const signal = { runId: party.id, decision: 'check1', prior: '', option: 'rest' };
    assert.equal(coastAdviceView(base()), null);
    assert.equal(adviseCoastParty(party, 'outsider', signal, 1).ok, false);
    assert.equal(adviseCoastParty(party, 'q', signal, party.endsAt).ok, false);
    const result = adviseCoastParty(party, 'q', signal, 1);
    assert.ok(result.ok && result.changed);
    assert.deepEqual(coastAdviceView(result.run)?.picks, [{ slug: 'q', option: 'rest' }]);
    assert.deepEqual(party.recentRequests, result.run.recentRequests);
    const healed = applyCoastExpChoice(result.run, { kind: 'shop', item: 'field-dressing' }, 'pack-00001', 2);
    assert.ok(healed.ok);
    for (const run of [healed.run, { ...result.run, hpPct: {} }, { ...result.run, spoils: 14 },
        { ...result.run, shop: { 'field-dressing': 2 } }, { ...result.run, shop: { 'field-dressing': 2, 'full-mend': 1 }, spoils: 70 }]) {
        assert.deepEqual(coastAdviceView(run), { decision: 'check1', allowed: ['continue', 'bank'], picks: [] });
        assert.equal(adviseCoastParty(run, 'q', signal, 3).ok, false);
    }
    const trial = { ...party, expedition: 'black-covenant' };
    assert.deepEqual(coastAdviceView(trial)?.allowed, ['continue', 'rest']);
    assert.equal(adviseCoastParty(trial, 'q', { ...signal, option: 'bank' }, 1).ok, false);
    const freight = base({ members, freight: { by: 'q', state: 'loaded', cost: 20 } });
    assert.deepEqual(coastAdviceView(freight)?.allowed, ['direct', 'detour']);
    assert.equal(adviseCoastParty(freight, 'q', signal, 1).ok, false);
    assert.equal(adviseCoastParty(freight, 'q', { ...signal, decision: 'freight', option: 'detour' }, 1).ok, true);
    const shrine = base({ members, stage: 'shrine', shrine: { offers: ['reed-edge', 'second-wind'] } });
    assert.deepEqual(coastAdviceView(shrine)?.allowed, ['reed-edge', 'second-wind', 'favour']);
    assert.deepEqual(coastAdviceView({ ...shrine, hpPct: {} })?.allowed, ['reed-edge', 'favour']);
    assert.equal(adviseCoastParty(shrine, 'q', { ...signal, decision: 'shrine', option: 'salt-skin' }, 1).ok, false);
    assert.equal(coastAdviceView({ ...party, stage: 'champion' }), null);
    assert.equal(coastAdviceView({ ...party, status: 'over' }), null);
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
