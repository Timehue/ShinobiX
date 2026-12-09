import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CLAN_BLADE_COOLDOWN_MS, CLAN_BLADE_HOLD_MS } from '../../shared/clan-blade.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * The clan legendary blade (ruling D3, revised 2026-12-02): a real named
 * weapon roll, passed weekly to the top contributor at level 90 who has not
 * held it in 4 weeks, and wielded by that holder in every fight, PvE and PvP,
 * without ever entering an inventory.
 */

type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let blade: typeof import('./_clan-blade.js');
let augment: typeof import('../_forged-item-registry.js').augmentSaveWithForgedDefs;
let FORGED_ITEM_ID: RegExp;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    blade = await import('./_clan-blade.js');
    ({ augmentSaveWithForgedDefs: augment, FORGED_ITEM_ID } = await import('../_forged-item-registry.js'));
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    blade.evictClanBladeCache();
});

const NOW = Date.UTC(2026, 11, 2, 12);
const DAY = 86_400_000;

test('forging rolls a real named weapon with its own forged id and rolled tags', () => {
    const forged = blade.forgeClanBlade('Azure', NOW);
    assert.match(forged.def.id, FORGED_ITEM_ID);
    assert.equal(forged.def.name, 'Azure Blade');
    assert.equal(forged.def.slot, 'hand');
    assert.equal(forged.holder, null);
    assert.ok(Array.isArray(forged.def.weaponTags));
});

test('the blade goes to the top contributor at level 90 who has not held it in 4 weeks', () => {
    const forged = blade.forgeClanBlade('Azure', NOW);
    const ranked = [{ slug: 'low', level: 60 }, { slug: 'akira', level: 95 }, { slug: 'rei', level: 92 }];
    const first = blade.rotateClanBlade(forged, ranked, NOW);
    assert.deepEqual(first.holder, { slug: 'akira', from: NOW, until: NOW + CLAN_BLADE_HOLD_MS });
    // A week later Akira is still inside the 4-week cooldown, so Rei is next.
    const second = blade.rotateClanBlade(first, ranked, NOW + 7 * DAY);
    assert.equal(second.holder?.slug, 'rei');
    // Nobody eligible: it rests in the hall.
    const third = blade.rotateClanBlade(second, ranked, NOW + 14 * DAY);
    assert.equal(third.holder, null);
    // After the cooldown Akira may hold it again.
    assert.equal(blade.rotateClanBlade(third, ranked, NOW + CLAN_BLADE_COOLDOWN_MS + 1).holder?.slug, 'akira');
});

async function seed(holder: string | null, level = 95) {
    const forged = blade.forgeClanBlade('Azure', NOW);
    const clanBlade = holder ? blade.rotateClanBlade(forged, [{ slug: holder, level: 95 }], NOW) : forged;
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'akira', roleOverrides: { Rei: 'Officer' }, members: [{ name: 'akira' }, { name: 'rei' }], clanBlade });
    const save = { character: { name: 'akira', clan: 'Azure', level, equipment: { hand: 'kunai' } }, creatorItems: [] };
    return { clanBlade, save };
}

/** Projection reads the real clock; pin it inside the seeded week so these tests never age out. */
function pinClock(t: { mock: { timers: { enable(options: { apis: ['Date']; now: number }): void } } }) {
    t.mock.timers.enable({ apis: ['Date'], now: NOW + DAY });
}

test('the holder wields the blade in every fight: hand slot and definition are projected', async (t) => {
    pinClock(t);
    const { clanBlade, save } = await seed('akira');
    const out = await augment(save as Json) as Json;
    assert.equal(out.character.equipment.hand, clanBlade.def.id);
    const def = out.creatorItems.find((item: Json) => item.id === clanBlade.def.id);
    assert.ok(def, 'the definition joins creatorItems so hydration resolves it');
    assert.equal(def.image, '/items/shop-ashen-dragon-katana-v1.webp');
    // The stored save is untouched: the blade never enters an inventory.
    assert.equal(save.character.equipment.hand, 'kunai');
    assert.equal(save.creatorItems.length, 0);
});

test('no projection for non-holders, an expired hold or a holder below level 90', async (t) => {
    pinClock(t);
    const { save } = await seed('rei');
    assert.equal(await augment(save as Json), save);
    blade.evictClanBladeCache();
    const { save: low } = await seed('akira', 80);
    assert.equal(await augment(low as Json), low);
    blade.evictClanBladeCache();
    const { save: held } = await seed('akira');
    assert.equal(await blade.applyClanBladeToSave(held as Json, NOW + CLAN_BLADE_HOLD_MS + 1), held);
});

const SOVEREIGN = { coastBanner: 'sovereigns', hallTier: 1, level: 10 };
const RANKED = [{ slug: 'akira', level: 95 }, { slug: 'rei', level: 92 }, { slug: 'mio', level: 91 }];

test('Clan blade twice: a Sovereign clan forges a second blade on its next Forge win; one member never carries both', () => {
    // The first forging win makes only the first blade.
    const first = blade.clanBladePayoffPatch({ name: 'Azure', ...SOVEREIGN }, true, 'Azure', RANKED, NOW);
    assert.equal((first.clanBlade as Json).holder.slug, 'akira');
    assert.equal(first.clanBlade2, undefined);
    // The next Forge win, at the Iron Sovereigns banner and a Fortified Dojo, forges the second.
    const record = { name: 'Azure', ...SOVEREIGN, clanBlade: first.clanBlade };
    const second = blade.clanBladePayoffPatch(record, true, 'Azure', RANKED, NOW + DAY);
    assert.equal(second.clanBlade, undefined, 'the first blade keeps its holder for the week');
    const twin = second.clanBlade2 as Json;
    assert.equal(twin.def.name, 'Azure Second Blade');
    assert.notEqual(twin.def.id, (first.clanBlade as Json).def.id);
    assert.equal(twin.holder.slug, 'rei', 'akira carries the first blade, so the second goes to the next contributor');
    // A week on, both are free. The 4-week wait counts either blade, so Akira and Rei both wait:
    // Mio takes the first, and nobody is left for the second, which rests in the hall.
    const later = blade.clanBladePayoffPatch({ ...record, clanBlade2: twin }, false, 'Azure', RANKED, NOW + 8 * DAY);
    assert.equal((later.clanBlade as Json).holder.slug, 'mio');
    assert.equal((later.clanBlade2 as Json).holder, null);
});

test('Clan blade twice: other banners, or a hall below the Dojo, field one blade', () => {
    const forged = blade.rotateClanBlade(blade.forgeClanBlade('Azure', NOW), RANKED, NOW);
    for (const record of [{ coastBanner: 'veil', hallTier: 3, level: 30 }, { coastBanner: 'sovereigns', hallTier: 0, level: 30 }, { coastBanner: 'sovereigns', level: 3 }, {}]) {
        assert.equal(blade.clanSecondBladeAllowed(record), false);
        assert.equal(blade.clanBladePayoffPatch({ ...record, clanBlade: forged }, true, 'Azure', RANKED, NOW + DAY).clanBlade2, undefined);
    }
    // A second blade forged earlier rests (never rotates) while the banner is down.
    const twin = blade.forgeClanBlade('Azure', NOW, 2);
    const resting = blade.clanBladePayoffPatch({ coastBanner: null, clanBlade: forged, clanBlade2: twin }, true, 'Azure', RANKED, NOW + 8 * DAY);
    assert.equal(resting.clanBlade2, undefined);
    assert.equal(blade.clanBladeView(twin, NOW, 2, true)!.resting, true);
    // A held second blade that starts resting loses its holder, so that member can
    // take the first blade without holding both once the banner is back up.
    const held = blade.rotateClanBlade(twin, RANKED, NOW);
    const dropped = blade.clanBladePayoffPatch({ coastBanner: null, clanBlade: forged, clanBlade2: held }, false, 'Azure', RANKED, NOW + DAY);
    assert.equal((dropped.clanBlade2 as Json).holder, null);
});

test('the second blade fights only while the clan flies the Iron Sovereigns banner at a Dojo', async (t) => {
    pinClock(t);
    const first = blade.rotateClanBlade(blade.forgeClanBlade('Azure', NOW), [{ slug: 'rei', level: 95 }], NOW);
    const twin = blade.rotateClanBlade(blade.forgeClanBlade('Azure', NOW, 2), [{ slug: 'akira', level: 95 }], NOW);
    const base = { name: 'Azure', founderName: 'akira', members: [{ name: 'akira' }, { name: 'rei' }], clanBlade: first, clanBlade2: twin };
    const save = { character: { name: 'akira', clan: 'Azure', level: 95, equipment: { hand: 'kunai' } }, creatorItems: [] };
    await kv.set('save:clan-azure', { ...base, ...SOVEREIGN });
    assert.equal(((await augment(save as Json)) as Json).character.equipment.hand, twin.def.id);
    blade.evictClanBladeCache();
    await kv.set('save:clan-azure', { ...base, coastBanner: 'wild', hallTier: 1, level: 10 });
    assert.equal(await augment(save as Json), save);
});

test('a member who leaves stops holding either blade', async () => {
    const { clanStandingReleasePatch } = await import('./_member-release.js');
    const twin = blade.rotateClanBlade(blade.forgeClanBlade('Azure', NOW, 2), [{ slug: 'akira', level: 95 }], NOW);
    const patch = clanStandingReleasePatch({ clanBlade2: twin }, 'akira')!;
    assert.equal((patch.clanBlade2 as Json).holder, null);
});

test('only the leader names the blade and picks a picture from the legendary art', async () => {
    await seed('akira');
    await assert.rejects(blade.styleClanBlade('Azure', 'rei', { name: 'Moonfall' }), { status: 403 });
    await assert.rejects(blade.styleClanBlade('Azure', 'akira', { name: 'x' }), { status: 400 });
    await assert.rejects(blade.styleClanBlade('Azure', 'akira', { name: 'Moonfall', art: 'uploaded.png' }), { status: 400 });
    await blade.styleClanBlade('Azure', 'akira', { name: '  Moonfall   Edge ', art: 'frostfang' });
    const stored = (await kv.get<Json>('save:clan-azure'))!.clanBlade;
    assert.equal(stored.def.name, 'Moonfall Edge');
    assert.equal(stored.art, 'frostfang');
    const view = blade.clanBladeView(blade.cleanClanBlade(stored), NOW)!;
    assert.equal(view.art, '/items/shop-frostfang-oathblade-v1.webp');
    assert.equal(view.holder, 'akira');
    // The second blade is named on its own slot.
    await assert.rejects(blade.styleClanBlade('Azure', 'akira', { name: 'Twinfall', slot: 2 }), { status: 409 });
    const record = (await kv.get<Json>('save:clan-azure'))!;
    await kv.set('save:clan-azure', { ...record, clanBlade2: blade.forgeClanBlade('Azure', NOW, 2) });
    await blade.styleClanBlade('Azure', 'akira', { name: 'Twinfall', slot: 2 });
    const both = (await kv.get<Json>('save:clan-azure'))!;
    assert.equal(both.clanBlade2.def.name, 'Twinfall');
    assert.equal(both.clanBlade.def.name, 'Moonfall Edge');
});
