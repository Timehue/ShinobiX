import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-warlord-test';

let warlord: typeof import('./_warlord.js');
let expeditions: typeof import('../../shared/coast-expeditions.js');
before(async () => {
    warlord = await import('./_warlord.js');
    expeditions = await import('../../shared/coast-expeditions.js');
});

const clear = (runId: string, expedition: string, extra: Partial<import('./_warlord.js').WarlordClear> = {}) =>
    ({ runId, expedition, infamy: 8, runLevel: 100, playerLevel: 100, championBeaten: true, ...extra });

test('only a level 100 clear at Infamy 8 with the champion beaten counts', () => {
    const id = Object.keys(expeditions.COAST_EXPEDITIONS)[0]!;
    assert.equal(warlord.warlordClearCounts(clear('r', id)), true);
    assert.equal(warlord.warlordClearCounts(clear('r', id, { infamy: 7 })), false);
    assert.equal(warlord.warlordClearCounts(clear('r', id, { playerLevel: 99 })), false);
    assert.equal(warlord.warlordClearCounts(clear('r', id, { runLevel: 99 })), false);
    assert.equal(warlord.warlordClearCounts(clear('r', id, { championBeaten: false })), false);
    assert.equal(warlord.warlordClearCounts(clear('r', 'not-an-expedition')), false);
});

test('each clear is a Seal, the first in a territory its stamp, and five stamps open the trials', async () => {
    const slug = 'warlord-one';
    const defs = Object.values(expeditions.COAST_EXPEDITIONS).sort((a, b) => a.region - b.region);
    assert.equal(defs.length, 5);
    assert.deepEqual(await warlord.recordWarlordClear(slug, clear('run-a', defs[0]!.id)), { counted: true, stamped: true });
    assert.deepEqual(await warlord.recordWarlordClear(slug, clear('run-a', defs[0]!.id)), { counted: false, stamped: false }, 'a repeated payout counts once');
    assert.deepEqual(await warlord.recordWarlordClear(slug, clear('run-b', defs[0]!.id)), { counted: true, stamped: false });
    assert.deepEqual(await warlord.recordWarlordClear(slug, clear('run-c', defs[1]!.id, { infamy: 6 })), { counted: false, stamped: false });
    let view = await warlord.coastWarlordView(slug);
    assert.equal(view.seals, 2);
    assert.deepEqual(view.territories.map((entry) => entry.stamped), [true, false, false, false, false]);
    assert.equal(view.trialsOpen, false);
    for (const [index, def] of defs.slice(1).entries()) await warlord.recordWarlordClear(slug, clear(`run-${index}-x`, def.id));
    view = await warlord.coastWarlordView(slug);
    assert.equal(view.seals, 6);
    assert.equal(view.trialsOpen, true);
});

test('the trials open on five stamps, each clear writes its title once, and three clears open the Throne', async () => {
    const { kv } = await import('../_storage.js');
    const trials = await import('../../shared/coast-warlord-trials.js');
    const { payCoastExpMember, applyCoastExpChoice } = await import('./_expedition.js');
    const slug = 'warlord-two';
    await kv.set(`save:${slug}`, { _saveVersion: 1, character: { name: slug, displayName: slug, level: 100, tideCoins: 5, serverTitles: [], earnedTitles: [] } });

    assert.equal((await warlord.coastWarlordRunRefusal(slug, 'shattered-standard', 99))?.code, 'level-gate');
    assert.equal((await warlord.coastWarlordRunRefusal(slug, 'shattered-standard', 100))?.code, 'trials-shut');
    for (const def of Object.values(expeditions.COAST_EXPEDITIONS)) await warlord.recordWarlordClear(slug, clear(`s-${def.id}`, def.id));
    assert.equal(await warlord.coastWarlordRunRefusal(slug, 'shattered-standard', 100), null);
    assert.equal((await warlord.coastWarlordRunRefusal(slug, 'throne-of-exiles', 100))?.code, 'throne-shut');
    assert.equal((await warlord.coastWarlordRunRefusal(slug, 'not-a-trial', 100))?.code, 'invalid-expedition');

    // A won trial run is paid as nothing but its clear: no coins, no standing, the title once.
    const won = (id: string, runId: string) => ({ id: runId, expedition: id, status: 'over', end: 'banked', beaten: ['champion'], spoils: 120, members: [{ slug, displayName: slug }], paid: {} }) as never;
    const paid = await payCoastExpMember(won('shattered-standard', 'cexp-t1'), slug);
    assert.deepEqual([paid?.tideCoins, paid?.standing], [0, 0]);
    assert.deepEqual(await warlord.recordWarlordTrialClear(slug, 'shattered-standard', 'cexp-t2'), { first: false, title: trials.SHATTERED_STANDARD.title });
    let save = await kv.get<{ character: { tideCoins: number; serverTitles: string[]; earnedTitles: string[] } }>(`save:${slug}`);
    assert.equal(save!.character.tideCoins, 5, 'a trial pays no Tide Coins');
    assert.deepEqual(save!.character.serverTitles, [trials.SHATTERED_STANDARD.title]);
    assert.deepEqual(save!.character.earnedTitles, [trials.SHATTERED_STANDARD.title]);
    assert.deepEqual((save!.character as { coastBadges?: string[] }).coastBadges, [trials.SHATTERED_STANDARD.badge]);
    assert.equal((save!.character as { ryo?: number }).ryo, trials.COAST_TRIAL_CLEAR_RYO, 'the first clear pays its ryo once');

    // A lost run records nothing.
    await payCoastExpMember({ ...(won('nameless-hunt', 'cexp-t3') as object), beaten: [] } as never, slug);
    let view = await warlord.coastWarlordView(slug);
    assert.deepEqual(view.trials.map((entry) => [entry.id, entry.cleared, entry.open]), [
        ['shattered-standard', true, true], ['nameless-hunt', false, true], ['black-covenant', false, true], ['throne-of-exiles', false, false],
    ]);
    await warlord.recordWarlordTrialClear(slug, 'nameless-hunt', 'cexp-t4');
    await warlord.recordWarlordTrialClear(slug, 'black-covenant', 'cexp-t5');
    assert.equal(await warlord.coastWarlordRunRefusal(slug, 'throne-of-exiles', 100), null);
    await warlord.recordWarlordTrialClear(slug, 'throne-of-exiles', 'cexp-t6');
    view = await warlord.coastWarlordView(slug);
    assert.ok(view.trials.every((entry) => entry.cleared));
    save = await kv.get(`save:${slug}`);
    assert.deepEqual(save!.character.serverTitles, trials.COAST_WARLORD_TITLES);
    // The Seals and stamps are untouched by the trials.
    assert.equal(view.seals, 5);

    // A trial cannot be banked.
    const live = { id: 'cexp-t7', expedition: 'black-covenant', status: 'active', stage: 'check1', endsAt: Date.now() + 60_000, spoils: 40, members: [], hpPct: {}, shop: {}, boons: [], favours: {}, beaten: [], recentRequests: [] } as never;
    const banked = applyCoastExpChoice(live, { kind: 'bank' }, 'req-bank-1', Date.now());
    assert.equal((banked as { code?: string }).code, 'trial-no-bank');
});

test('each Throne win is one Regalia pick, each Regalia is given once, and a sixth win gives nothing more', async () => {
    const { kv } = await import('../_storage.js');
    const { WARLORDS_REGALIA_IDS } = await import('../../shared/relics.js');
    const slug = 'warlord-regalia';
    await kv.set(`save:${slug}`, { _saveVersion: 1, character: { name: slug, displayName: slug, level: 100, inventory: [], serverTitles: [], earnedTitles: [] } });
    const inventory = async () => (await kv.get<{ character: { inventory: string[] } }>(`save:${slug}`))!.character.inventory;

    assert.equal((await warlord.claimWarlordRegalia(slug, WARLORDS_REGALIA_IDS[0]!) as { code?: string }).code, 'no-regalia-pick');
    await warlord.recordWarlordTrialClear(slug, 'throne-of-exiles', 'throne-1');
    await warlord.recordWarlordTrialClear(slug, 'throne-of-exiles', 'throne-1');
    assert.equal((await warlord.coastWarlordView(slug)).regalia.picks, 1, 'one run counts once');
    assert.equal((await warlord.claimWarlordRegalia(slug, 'not-a-regalia') as { code?: string }).code, 'invalid-regalia');

    const fire = await warlord.claimWarlordRegalia(slug, 'warlords-regalia-fire');
    assert.equal(fire.ok, true);
    assert.deepEqual(await inventory(), ['warlords-regalia-fire']);
    assert.equal((await warlord.claimWarlordRegalia(slug, 'warlords-regalia-fire') as { code?: string }).code, 'regalia-owned');
    assert.equal((await warlord.claimWarlordRegalia(slug, 'warlords-regalia-water') as { code?: string }).code, 'no-regalia-pick');

    // A later win (the clear is already recorded) still earns a pick, up to all five.
    for (const run of ['throne-2', 'throne-3', 'throne-4', 'throne-5', 'throne-6']) await warlord.recordWarlordTrialClear(slug, 'throne-of-exiles', run);
    assert.equal((await warlord.coastWarlordView(slug)).regalia.picks, 4, 'six wins choose all five and no more');
    for (const id of WARLORDS_REGALIA_IDS.slice(1)) assert.equal((await warlord.claimWarlordRegalia(slug, id)).ok, true, id);
    assert.deepEqual([...await inventory()].sort(), [...WARLORDS_REGALIA_IDS].sort());
    const view = await warlord.coastWarlordView(slug);
    assert.deepEqual([view.regalia.picks, view.regalia.choices.every(choice => choice.taken)], [0, true]);
});

test('a Regalia the save already holds is recorded, never given twice', async () => {
    const { kv } = await import('../_storage.js');
    const slug = 'warlord-regalia-held';
    // A row write lost after the save write: the save holds it, the row does not.
    await kv.set(`save:${slug}`, { _saveVersion: 1, character: { name: slug, displayName: slug, level: 100, inventory: ['warlords-regalia-wind'] } });
    await warlord.recordWarlordTrialClear(slug, 'throne-of-exiles', 'held-1');
    assert.equal((await warlord.claimWarlordRegalia(slug, 'warlords-regalia-wind')).ok, true);
    const save = await kv.get<{ character: { inventory: string[] } }>(`save:${slug}`);
    assert.deepEqual(save!.character.inventory, ['warlords-regalia-wind']);
    assert.equal((await warlord.coastWarlordView(slug)).regalia.picks, 0);
});

test('a trial badge pays its ryo once: the clear, then the achievement sync, then a replayed clear', async () => {
    const { kv } = await import('../_storage.js');
    const trials = await import('../../shared/coast-warlord-trials.js');
    const { applyAchievementSync } = await import('../achievements/_sync.js');
    const badge = trials.SHATTERED_STANDARD.badge;
    // A save whose claim list is already set up, one with no list yet but earlier unlocks, and a brand new one.
    const saves = {
        'badge-pay-claims': { unlockedAchievements: [], claimedAchievementRewards: [] },
        'badge-pay-legacy': { unlockedAchievements: ['level-10'] },
        'badge-pay-fresh': {},
    };
    for (const [slug, achievements] of Object.entries(saves)) {
        await kv.set(`save:${slug}`, { _saveVersion: 1, character: { name: slug, displayName: slug, level: 100, ryo: 0, ...achievements } });
        const read = async () => (await kv.get<{ character: Record<string, unknown> }>(`save:${slug}`))!.character;
        // A set-up save first settles what its level alone has earned, so only the badge is left to pay.
        const start = slug === 'badge-pay-claims' ? applyAchievementSync(await read()).character : await read();
        await kv.set(`save:${slug}`, { _saveVersion: 2, character: start });

        await warlord.recordWarlordTrialClear(slug, 'shattered-standard', `cexp-${slug}-1`);
        assert.equal((await read()).ryo, trials.COAST_TRIAL_CLEAR_RYO + Number(start.ryo), `${slug}: the clear pays`);
        let version = 10;
        const sync = async () => {
            const synced = applyAchievementSync(await read());
            assert.ok(!(synced.newlyRewarded as string[]).includes(badge), `${slug}: the sync never pays the badge again`);
            await kv.set(`save:${slug}`, { _saveVersion: version++, character: synced.character });
            return synced;
        };
        assert.ok(((await sync()).eligible as string[]).includes(badge), `${slug}: the badge is an achievement`);
        await sync();
        await warlord.recordWarlordTrialClear(slug, 'shattered-standard', `cexp-${slug}-2`);
        await sync();
        if (slug === 'badge-pay-claims') assert.equal((await read()).ryo, Number(start.ryo) + trials.COAST_TRIAL_CLEAR_RYO);
    }
});

test('the Regalia and the Throne pick survive an interrupted write together', async () => {
    const { kv } = await import('../_storage.js');
    const slug = 'warlord-regalia-recovery';
    const key = warlord.coastWarlordKey(slug);
    const save = 'save:' + slug;
    await kv.set(save, { _saveVersion: 1, character: { name: slug, level: 100, inventory: [] } });
    await warlord.recordWarlordTrialClear(slug, 'throne-of-exiles', 'win');
    const before = await kv.get(save);
    const set = kv.set, commit = kv.compareSetMany!;
    let after = false;
    try {
        kv.set = async (...args) => {
            if (args[0] === key) throw new Error('record interrupted');
            return set(...args);
        };
        kv.compareSetMany = async ops => {
            if (!ops.some(op => op.key === key)) return commit(ops);
            assert.ok(ops.some(op => op.key === save));
            if (!after) throw new Error('record interrupted');
            assert.equal(await commit(ops), true);
            throw new Error('reply interrupted');
        };
        await assert.rejects(warlord.claimWarlordRegalia(slug, 'warlords-regalia-fire'), /record interrupted/);
        assert.deepEqual(await kv.get(save), before, 'no free item when recording the spent pick fails');
        assert.equal((await warlord.coastWarlordView(slug)).regalia.picks, 1);
        after = true;
        const confirmed = await warlord.claimWarlordRegalia(slug, 'warlords-regalia-water');
        assert.ok(confirmed.ok, 'read-back confirms the committed save after a lost reply');
        assert.equal(confirmed.picks, 0);
        assert.deepEqual(confirmed.character.inventory, ['warlords-regalia-water']);
    } finally {
        kv.set = set;
        kv.compareSetMany = commit;
    }
    const view = await warlord.coastWarlordView(slug);
    assert.equal(view.regalia.picks, 0);
    assert.deepEqual(view.regalia.choices.filter(r => r.taken).map(r => r.id), ['warlords-regalia-water']);
    assert.equal((await warlord.claimWarlordRegalia(slug, 'warlords-regalia-fire')).ok, false);
    const latest = await kv.get<{ character: { inventory: string[] } }>(save);
    assert.deepEqual(latest?.character.inventory, ['warlords-regalia-water']);
});
