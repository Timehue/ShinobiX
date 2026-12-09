import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    COAST_FACTIONS,
    cleanCoastPledge,
    cleanCoastStanding,
    coastCreditedStanding,
    coastStandingRank,
    coastStandingTotals,
} from './coast-factions.js';

test('standing ranks are Known 0, Trusted 100, Proven 300, Sworn 700', () => {
    assert.equal(coastStandingRank(0).id, 'known');
    assert.equal(coastStandingRank(99).id, 'known');
    assert.equal(coastStandingRank(100).id, 'trusted');
    assert.equal(coastStandingRank(299).id, 'trusted');
    assert.equal(coastStandingRank(300).id, 'proven');
    assert.equal(coastStandingRank(700).id, 'sworn');
    assert.equal(coastStandingRank(Number.NaN).id, 'known');
});

test('stored standing keeps only the five factions and whole positive numbers', () => {
    assert.deepEqual(cleanCoastStanding({ banner: 40, veil: 12.5, wild: -3, nameless: '60', pirates: 900 }), { banner: 40, nameless: 60 });
    assert.deepEqual(cleanCoastStanding(null), {});
    assert.deepEqual(cleanCoastStanding([1, 2]), {});
    assert.equal(cleanCoastStanding({ sovereigns: 5e9 }).sovereigns, 1_000_000);
});

test('a pledge needs a real faction and a time', () => {
    assert.deepEqual(cleanCoastPledge({ faction: 'veil', at: 1000 }), { faction: 'veil', at: 1000 });
    assert.equal(cleanCoastPledge({ faction: 'pirates', at: 1000 }), null);
    assert.equal(cleanCoastPledge({ faction: 'veil' }), null);
    assert.equal(cleanCoastPledge(null), null);
});

test('past choices and finished intro quests credit standing once each', () => {
    const credited = coastCreditedStanding({
        questStandings: ['tide-tallies-carried', 'tide-tallies-carried', 'uncounted-quay-pass', 'goro-spared', 42],
        finishedQuests: ['boatwright-tools-1', 'boatwright-tools-2', 'crossing-war-1', 'crossing-war-1', 'shuttered-boat'],
    });
    assert.deepEqual(credited, { banner: 50, sovereigns: 125, wild: 0, nameless: 25, veil: 25 });
});

test('standing is what the server stored plus the credit, never stored twice', () => {
    const totals = coastStandingTotals({
        coastStanding: { sovereigns: 60, veil: 'lots' },
        questStandings: ['tale-collar-cut'],
        finishedQuests: ['boatwright-tools-3'],
    });
    assert.deepEqual(totals, { banner: 0, sovereigns: 160, wild: 25, nameless: 0, veil: 0 });
    assert.deepEqual(Object.keys(totals), [...COAST_FACTIONS]);
});

test('an inherited object key is not read as a credit', () => {
    assert.deepEqual(coastCreditedStanding({ questStandings: ['constructor', 'toString'], finishedQuests: ['__proto__'] }),
        { banner: 0, sovereigns: 0, wild: 0, nameless: 0, veil: 0 });
});

test('each broker has one hideout, and every painted hideout belongs to a broker', async () => {
    const { COAST_HIDEOUT_SITES, coastFactionAtSite, COAST_FACTIONS } = await import('./coast-factions.js');
    const { COAST_WORLD } = await import('./coast-world.js');
    assert.equal(new Set(Object.values(COAST_HIDEOUT_SITES)).size, COAST_FACTIONS.length);
    for (const faction of COAST_FACTIONS) assert.equal(coastFactionAtSite(COAST_HIDEOUT_SITES[faction]), faction);
    assert.equal(coastFactionAtSite('brackwater-counter-113'), null);
    // Hideouts arrive with the Wave 2 art. Where a hideout is painted, its broker must exist, and the reverse.
    const known = new Set(Object.values(COAST_HIDEOUT_SITES));
    for (const layout of Object.values(COAST_WORLD.layouts)) {
        for (const site of Object.values((layout as { sites?: Record<string, { id: string; role: string }> }).sites ?? {})) {
            if (site.role === 'Faction hideout') assert.ok(known.has(site.id), `${site.id} has no broker`);
            if (known.has(site.id)) assert.equal(site.role, 'Faction hideout', `${site.id} is a hideout`);
        }
    }
});
