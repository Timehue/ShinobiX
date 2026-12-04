import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * A settled Tower team PvP match (Team Arena, ranked 2v2, clan-war 2v2)
 * credits pvpWin / pvpLoss to every roster member's clan objective, once per
 * match however many clients settle it, with the 1v1 per-opponent daily cap
 * (api/towers/_pvp-objective-credit.ts).
 */
type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let credit: typeof import('./_pvp-objective-credit.js');
let store: typeof import('../clan/_objective-store.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    credit = await import('./_pvp-objective-credit.js');
    store = await import('../clan/_objective-store.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    store.evictClanObjectiveCache();
});

const NOW = Date.UTC(2026, 11, 2, 12);
// kaze (Azure) and ryu (Gale) fight on opposite teams; each clan has its own run.
async function seed(ryuClan = 'Gale') {
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'kaze', members: [{ name: 'kaze' }, ...(ryuClan === 'Azure' ? [{ name: 'ryu' }] : [])], level: 15, hallTier: 1 });
    await kv.set('save:clan-gale', { name: 'Gale', founderName: 'ryu', members: [{ name: 'ryu' }], level: 15, hallTier: 1 });
    for (const [name, clan] of [['kaze', 'Azure'], ['ryu', ryuClan], ['mori', ''], ['tanu', '']] as const) {
        await kv.set(`save:${name}`, { _saveVersion: 1, _saveAt: NOW, character: { name, clan, level: 40 } });
    }
    const run = (await store.pickClanObjective('kaze', 'claim-new-ground', NOW)).run!;
    const ryuRun = ryuClan === 'Gale' ? (await store.pickClanObjective('ryu', 'claim-new-ground', NOW)).run! : run;
    return { ...run, ryuRunId: ryuRun.runId };
}
const holdBar = async (runId: string, member: string) => (await kv.get<Json>(store.clanObjectivePointsKey(runId, member)))?.bars?.[2] ?? 0;

let seq = 0;
function match(overrides: Json = {}): any {
    seq += 1;
    return {
        matchId: `tpvp_${String(seq).padStart(20, '0')}`,
        status: 'done',
        winner: 'amber',
        combat: { round: 4 },
        roster: [
            { slug: 'kaze', teamId: 'amber' }, { slug: 'mori', teamId: 'amber' },
            { slug: 'ryu', teamId: 'violet' }, { slug: 'tanu', teamId: 'violet' },
        ],
        ...overrides,
    };
}

test('every roster member is credited once per match, however many clients settle', async () => {
    const run = await seed();
    const m = match();
    // Four clients settle the same match.
    for (let i = 0; i < 4; i++) await credit.creditTowerPvpObjectives(m, NOW);
    assert.equal(await holdBar(run.runId, 'kaze'), 5, 'the winner gets one pvpWin');
    assert.equal(await holdBar(run.ryuRunId, 'ryu'), 2, 'the loser gets one pvpLoss');
});

test('a match against a clanmate fills no bar for either of them', async () => {
    const run = await seed('Azure');
    const out = await credit.creditTowerPvpObjectives(match(), NOW);
    assert.equal(out.kaze, null);
    assert.equal(out.ryu, null);
    assert.equal(await holdBar(run.runId, 'kaze'), 0);
    assert.equal(await holdBar(run.runId, 'ryu'), 0);
});

test('a draw or a match with no completed round credits nothing', async () => {
    const run = await seed();
    await credit.creditTowerPvpObjectives(match({ winner: 'draw' }), NOW);
    await credit.creditTowerPvpObjectives(match({ combat: { round: 1 } }), NOW);
    await credit.creditTowerPvpObjectives(match({ status: 'cancelled', winner: null }), NOW);
    assert.equal(await holdBar(run.runId, 'kaze'), 0);
    assert.equal(await holdBar(run.ryuRunId, 'ryu'), 0);
});

test('the same opponents count at most 3 times a day', async () => {
    const run = await seed();
    for (let i = 0; i < 5; i++) await credit.creditTowerPvpObjectives(match(), NOW);
    assert.equal(await holdBar(run.runId, 'kaze'), 15, '3 wins of 5 points');
    assert.equal(await holdBar(run.ryuRunId, 'ryu'), 6, '3 losses of 2 points');
});

test('every Tower team PvP settle surface credits through settleTowerPvpMatch', () => {
    const source = readFileSync(resolve('api/towers/_pvp-lifecycle.ts'), 'utf8');
    assert.match(source, /import \{ creditTowerPvpObjectives \} from '\.\/_pvp-objective-credit\.js';/);
    assert.match(source, /creditObjectives\(result\.response\.match\)/);
    for (const file of ['api/towers/pvp-settle.ts', 'api/pvp/ranked-2v2.ts', 'api/clan/war/pvp-2v2.ts']) {
        assert.match(readFileSync(resolve(file), 'utf8'), /settleTowerPvpMatch\(/, `${file} settles through settleTowerPvpMatch`);
    }
});
