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

test('the holder wields the blade in every fight: hand slot and definition are projected', async () => {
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

test('no projection for non-holders, an expired hold or a holder below level 90', async () => {
    const { save } = await seed('rei');
    assert.equal(await augment(save as Json), save);
    blade.evictClanBladeCache();
    const { save: low } = await seed('akira', 80);
    assert.equal(await augment(low as Json), low);
    blade.evictClanBladeCache();
    const { save: held } = await seed('akira');
    assert.equal(await blade.applyClanBladeToSave(held as Json, NOW + CLAN_BLADE_HOLD_MS + 1), held);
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
});
