import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { clanObjectiveBarSize, clanObjectiveMemberCap, donationPoints } from '../../shared/clan-objectives.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * Clan Objectives (docs/clan-objectives-plan.md): leadership picks, members
 * fill three bars from activities the server already settled, and a bar
 * counts only current members, each up to their share.
 */

type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let store: typeof import('./_objective-store.js');
let credit: typeof import('./_objective-credit.js').creditClanObjective;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    store = await import('./_objective-store.js');
    ({ creditClanObjective: credit } = await import('./_objective-credit.js'));
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    store.evictClanObjectiveCache();
});

const NOW = Date.UTC(2026, 11, 2, 12);
async function seed(members = ['akira', 'rei', 'kuro', 'mei', 'sora', 'taro'], opts: { active?: string[] } = {}) {
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'akira', roleOverrides: { Rei: 'Officer' }, members: members.map((name) => ({ name })), xp: 0, level: 1 });
    const active = opts.active ?? members;
    for (const name of members) {
        await kv.set(`save:${name}`, {
            _saveVersion: 1, _saveAt: active.includes(name) ? NOW - 86_400_000 : NOW - 30 * 86_400_000,
            character: { name, clan: 'Azure', itemStacks: [{ itemId: 'gather-field-herb', count: 20 }, { itemId: 'gather-ember-ore', count: 3 }], inventory: [] },
        });
    }
    return members;
}
const pts = async (runId: string, name: string) => (await kv.get<Json>(store.clanObjectivePointsKey(runId, name)))?.bars;

test('bar size is 20 per active member (3 to 25) and each member may add 40 or a fifth', () => {
    assert.deepEqual([2, 6, 12, 25, 40].map(clanObjectiveBarSize), [60, 120, 240, 500, 500]);
    assert.deepEqual([60, 120, 240, 500].map(clanObjectiveMemberCap), [40, 40, 48, 100]);
    assert.equal(donationPoints('gather-field-herb', 5), 2, 'common: 1 per 2');
    assert.equal(donationPoints('gather-ember-ore', 3), 15, 'rare: 5 each');
    assert.equal(donationPoints('kunai', 9), 0);
});

test('only leadership picks; the bars are sized from members active in the last 7 days', async () => {
    await seed(['akira', 'rei', 'kuro', 'mei', 'sora', 'taro'], { active: ['akira', 'rei', 'kuro', 'mei'] });
    await assert.rejects(store.pickClanObjective('kuro', 'festival', NOW), /leader or an officer/);
    const view = await store.pickClanObjective('rei', 'festival', NOW);
    assert.equal(view.run?.objectiveId, 'festival');
    assert.equal(view.run?.countedMembers, 4);
    assert.equal(view.run?.barSize, 80);
    assert.equal(view.run?.memberCap, 40);
    assert.equal(view.canPick, true);
    assert.equal((await store.clanObjectiveView('kuro', NOW)).canPick, false);
});

test('activities credit the bars that count them, once per event, up to the member share', async () => {
    await seed();
    const { run } = await store.pickClanObjective('akira', 'festival', NOW);
    const runId = run!.runId;
    const first = await credit({ player: 'kuro', activity: 'mission', eventId: 'mission:1', now: NOW });
    assert.deepEqual(first, { objectiveId: 'festival', objectiveName: 'Clan Festival', bars: [{ key: 'peace', label: 'Keep the peace', added: 5 }] });
    assert.equal(await credit({ player: 'kuro', activity: 'mission', eventId: 'mission:1', now: NOW }), null, 'a retried settle adds nothing');
    assert.deepEqual(await pts(runId, 'kuro'), [0, 0, 5]);
    for (let i = 2; i < 12; i++) await credit({ player: 'kuro', activity: 'mission', eventId: `mission:${i}`, now: NOW });
    assert.deepEqual(await pts(runId, 'kuro'), [0, 0, 40], 'capped at the member share');
    assert.equal(await credit({ player: 'kuro', activity: 'caravan', eventId: 'caravan:1', now: NOW }).then((r) => r?.bars[0]?.added), 15);
    assert.equal(await credit({ player: 'kuro', activity: 'explore', eventId: 'explore:1', now: NOW }), null, 'festival has no explore bar');
});

test('explores count one point per five, and daily caps hold', async () => {
    await seed();
    const { run } = await store.pickClanObjective('akira', 'training-grounds', NOW);
    for (let i = 1; i <= 9; i++) await credit({ player: 'mei', activity: 'explore', eventId: `explore:${i}`, now: NOW });
    assert.deepEqual(await pts(run!.runId, 'mei'), [1, 0, 0]);
    for (let i = 10; i <= 200; i++) await credit({ player: 'mei', activity: 'explore', eventId: `explore:${i}`, now: NOW });
    assert.deepEqual(await pts(run!.runId, 'mei'), [20, 0, 0], 'explore is capped at 20 points a day');
    await credit({ player: 'mei', activity: 'explore', eventId: 'explore:next-day-1', now: NOW + 86_400_000 });
    for (let i = 2; i <= 5; i++) await credit({ player: 'mei', activity: 'explore', eventId: `explore:next-day-${i}`, now: NOW + 86_400_000 });
    assert.deepEqual(await pts(run!.runId, 'mei'), [21, 0, 0], 'a new UTC day opens the cap again');
});

test('a per-opponent daily limit stops repeat PvP farming', async () => {
    await seed();
    const { run } = await store.pickClanObjective('akira', 'festival', NOW);
    for (let i = 0; i < 5; i++) await credit({ player: 'sora', activity: 'pvpWin', eventId: `pvp:${i}`, dailyLimit: { key: 'pvp:rival', max: 3 }, now: NOW });
    assert.deepEqual(await pts(run!.runId, 'sora'), [0, 0, 15]);
});

test('bars sum current members only, and switching objectives clears them; re-picking does not', async () => {
    await seed();
    const { run } = await store.pickClanObjective('akira', 'festival', NOW);
    await credit({ player: 'kuro', activity: 'caravan', eventId: 'c1', now: NOW });
    await credit({ player: 'mei', activity: 'caravan', eventId: 'c2', now: NOW });
    let view = await store.clanObjectiveView('akira', NOW);
    assert.equal(view.run?.bars[1]?.total, 30);
    assert.deepEqual(view.run?.contributors.map((c) => c.name), ['kuro', 'mei']);
    // Mei leaves: her points stop counting for Azure.
    const clan = (await kv.get<Json>('save:clan-azure'))!;
    await kv.set('save:clan-azure', { ...clan, members: clan.members.filter((m: Json) => m.name !== 'mei') });
    view = await store.clanObjectiveView('akira', NOW);
    assert.equal(view.run?.bars[1]?.total, 15);
    const again = await store.pickClanObjective('akira', 'festival', NOW + 1);
    assert.equal(again.run?.runId, run!.runId, 're-picking the running objective keeps it');
    const switched = await store.pickClanObjective('akira', 'training-grounds', NOW + 2);
    assert.notEqual(switched.run?.runId, run!.runId);
    assert.deepEqual(switched.run?.bars.map((b) => b.total), [0, 0, 0]);
});

test('a player who changes clan credits their new clan only', async () => {
    await seed();
    await store.pickClanObjective('akira', 'festival', NOW);
    await kv.set('save:clan-ember', { name: 'Ember', founderName: 'zed', members: [{ name: 'zed' }, { name: 'taro' }], level: 1 });
    await kv.set('save:zed', { _saveVersion: 1, _saveAt: NOW, character: { name: 'zed', clan: 'Ember' } });
    const save = (await kv.get<Json>('save:taro'))!;
    await kv.set('save:taro', { ...save, character: { ...save.character, clan: 'Ember' } });
    assert.equal(await credit({ player: 'taro', activity: 'mission', eventId: 'm', now: NOW }), null, 'Ember has no objective');
    const azure = await store.clanObjectiveView('akira', NOW);
    assert.equal(azure.run?.bars[2]?.total, 0);
});

test('donations consume the materials once and add their points', async () => {
    await seed();
    const { run } = await store.pickClanObjective('akira', 'festival', NOW);
    const request = { itemId: 'gather-field-herb', count: 10, requestId: 'objective-donate-akira-0001' };
    const out = await store.donateToClanObjective('akira', request, NOW);
    assert.equal((out.character as Json).itemStacks.find((s: Json) => s.itemId === 'gather-field-herb').count, 10);
    await store.donateToClanObjective('akira', request, NOW + 1);
    const save = (await kv.get<Json>('save:akira'))!;
    assert.equal(save.character.itemStacks.find((s: Json) => s.itemId === 'gather-field-herb').count, 10, 'a retry takes nothing more');
    assert.deepEqual(await pts(run!.runId, 'akira'), [5, 0, 0]);
    // An activity credit on the same row keeps the donation's saga receipt.
    await credit({ player: 'akira', activity: 'mission', eventId: 'mission:after-donation', now: NOW });
    const row = (await kv.get<Json>(store.clanObjectivePointsKey(run!.runId, 'akira')))!;
    assert.equal(row.settlementReceipts?.length, 1, 'the receipt survives a credit');
    await store.donateToClanObjective('akira', { itemId: 'gather-ember-ore', count: 3, requestId: 'objective-donate-akira-0002' }, NOW);
    assert.deepEqual(await pts(run!.runId, 'akira'), [20, 0, 5]);
    await assert.rejects(store.donateToClanObjective('akira', { itemId: 'kunai', count: 1, requestId: 'objective-donate-akira-0003' }, NOW), /gathered materials/);
    await assert.rejects(store.donateToClanObjective('akira', { itemId: 'gather-field-herb', count: 50, requestId: 'objective-donate-akira-0004' }, NOW), /gathered materials/);
});

test('without a clan objective nothing is credited and donations are refused', async () => {
    await seed();
    assert.equal(await credit({ player: 'akira', activity: 'mission', eventId: 'x', now: NOW }), null);
    await assert.rejects(store.donateToClanObjective('akira', { itemId: 'gather-field-herb', count: 2, requestId: 'objective-donate-none-0001' }, NOW), /no objective/);
    const view = await store.clanObjectiveView('akira', NOW);
    assert.equal(view.run, null);
    assert.deepEqual(view.board.map((b) => b.id), ['festival', 'training-grounds', 'claim-new-ground', 'avenge-the-clan', 'forge-blade', 'forbidden-scroll', 'seal-beast', 'summoning-contract', 'clear-catacombs']);
});

test('hall tiers: unstamped clans read their level, stamping freezes it, Claim New Ground opens only for the next tier', async () => {
    // Level 8 = Fortified Dojo by level. Unstamped, the clan reads the Dojo.
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'akira', members: [{ name: 'akira' }], level: 8 });
    await kv.set('save:akira', { _saveVersion: 1, _saveAt: NOW, character: { name: 'akira', clan: 'Azure' } });
    assert.equal(store.storedHallTier(await kv.get('save:clan-azure')), 1);
    assert.equal(await store.stampClanHallTiers(), 1);
    assert.equal(await store.stampClanHallTiers(), 0, 'stamping is idempotent');
    // The clan reaches level 15 (the Compound's level) but has not won Claim New Ground.
    await kv.set('save:clan-azure', { ...(await kv.get<Json>('save:clan-azure'))!, level: 15 });
    assert.equal(store.storedHallTier(await kv.get('save:clan-azure')), 1, 'a level-up alone no longer raises the hall');
    let view = await store.clanObjectiveView('akira', NOW);
    assert.equal(view.board.find((b) => b.id === 'claim-new-ground')?.locked, false);
    // At the tier its level allows, Claim New Ground is locked.
    await kv.set('save:clan-azure', { ...(await kv.get<Json>('save:clan-azure'))!, hallTier: 2 });
    view = await store.clanObjectiveView('akira', NOW);
    assert.equal(view.board.find((b) => b.id === 'claim-new-ground')?.locked, true);
    await assert.rejects(store.pickClanObjective('akira', 'claim-new-ground', NOW), /Claim New Ground opens at clan level \d+, when the .+ can be built/);
});

test('a client clan save can neither raise the hall tier nor drop it, and new clans start at the Camp', async () => {
    const { validateClanSaveWrite } = await import('../_clan-save-validate.js');
    const prev = { name: 'Azure', founderName: 'akira', members: [{ name: 'akira' }], level: 20, hallTier: 1 };
    assert.equal(validateClanSaveWrite(prev, { ...prev, hallTier: 4 }, { callerName: 'akira', isAdmin: false }).next.hallTier, 1);
    const { hallTier: _dropped, ...withoutTier } = prev;
    void _dropped;
    assert.equal(validateClanSaveWrite(prev, withoutTier, { callerName: 'akira', isAdmin: false }).next.hallTier, 1);
    // An existing clan written before stamping is stamped at its level's tier.
    const legacy = { name: 'Azure', founderName: 'akira', members: [{ name: 'akira' }], level: 20 };
    assert.equal(validateClanSaveWrite(legacy, legacy, { callerName: 'akira', isAdmin: false }).next.hallTier, 2);
    const created = { name: 'Fresh', founderName: 'akira', members: [{ name: 'akira' }], level: 1 };
    assert.equal(validateClanSaveWrite(null, created, { callerName: 'akira', isAdmin: false }).next.hallTier, 0);
});

test('the view names every member by their display name', async () => {
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'Aka Ito', members: [{ name: 'Aka Ito' }, { name: 'RinTheSwift' }], level: 1 });
    await kv.set('save:akaito', { _saveVersion: 1, _saveAt: NOW, character: { name: 'Aka Ito', clan: 'Azure' } });
    const view = await store.clanObjectiveView('akaito', NOW);
    assert.deepEqual(view.names, { akaito: 'Aka Ito', rintheswift: 'RinTheSwift' });
});

test('a combined clan reward counts each bar once and leaves the settled credits intact', async () => {
    const { mergeClanObjectiveCredits: merge } = await import('./_objective-credit.js');
    assert.equal(merge(), null);
    assert.equal(merge(null, undefined), null);
    const objective = { objectiveId: 'avenge-the-clan', objectiveName: 'Avenge the Clan' };
    const sabotage = { key: 'sabotage', label: 'Sabotage', added: 8 };
    const storm = { key: 'storm', label: 'Storm their ground', added: 4 };
    const win = { ...objective, bars: [sabotage] };
    const raid = { ...objective, bars: [storm] };
    const extra = { ...objective, bars: [{ ...sabotage, added: 2 }] };
    const original = structuredClone([win, raid, extra]);
    assert.deepEqual(merge(undefined, win), win);
    assert.deepEqual(merge(win, null, raid, extra), {
        ...objective, bars: [{ ...sabotage, added: 10 }, storm],
    });
    assert.deepEqual([win, raid, extra], original);
});
