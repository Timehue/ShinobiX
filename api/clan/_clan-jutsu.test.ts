import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLAN_JUTSU_DURATION_MS, CLAN_JUTSU_ID, CLAN_SCROLL_USES } from '../../shared/clan-jutsu.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * The clan jutsu (Phase 3): every member of a clan holding a live grant
 * carries it into PvE party fights, at +10% power per other clanmate in the
 * fight (up to +30%). 1v1 PvP and Tower PvP never see it.
 */

type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let mod: typeof import('./_clan-jutsu.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    mod = await import('./_clan-jutsu.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    mod.evictClanJutsuCache();
});

const NOW = 1_800_000_000_000;
const fighter = (clan: string, specialty = 'Ninjutsu', scroll: unknown = CLAN_JUTSU_ID) => ({ clan, scroll, character: { name: 'x', level: 60, specialty, jutsu: [{ id: 'own' }], jutsuMastery: [] } as Json });
const clanJutsuOf = (c: Json) => (c.jutsu as Json[]).find((j) => j.id === CLAN_JUTSU_ID);

async function seedClan(name: string, grant: Json | null) {
    await kv.set(`save:clan-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, { name, members: [], ...(grant ? { clanJutsu: grant } : {}) });
}

test('clanmates in a party fight carry the clan jutsu, scaled by clanmates present', async () => {
    await seedClan('Leaf', { grantedAt: NOW - 1000, until: NOW + CLAN_JUTSU_DURATION_MS });
    const a = fighter('Leaf'), b = fighter('Leaf', 'Taijutsu'), outsider = fighter('Mist');
    await mod.applyClanJutsuToParty([a, b, outsider], NOW);
    const ja = clanJutsuOf(a.character), jb = clanJutsuOf(b.character);
    assert.ok(ja && jb, 'both clanmates carry it');
    assert.equal(clanJutsuOf(outsider.character), undefined, 'a fighter from another clan does not');
    assert.equal(ja.effectPower, 39.6, 'one other clanmate = +10%');
    assert.equal(ja.type, 'Ninjutsu', 'the jutsu takes each fighter\'s specialty');
    assert.equal(jb.type, 'Taijutsu');
    assert.equal(ja.ap, 60);
    assert.deepEqual(ja.tags.map((t: Json) => t.name), ['Increase Damage Taken', 'Wound']);
    assert.ok(String(ja.image).endsWith('.webp'), 'painted card art');
    assert.ok((a.character.jutsu as Json[]).some((j) => j.id === 'own'), 'the regular loadout is kept');
    assert.ok((a.character.jutsuMastery as Json[]).some((m) => m.jutsuId === CLAN_JUTSU_ID));
});

test('the clanmate bonus caps at +30%, and a lone member fights at base power', async () => {
    await seedClan('Leaf', { grantedAt: NOW, until: NOW + 1000 });
    const five = [1, 2, 3, 4, 5].map(() => fighter('Leaf'));
    await mod.applyClanJutsuToParty(five, NOW);
    assert.equal(clanJutsuOf(five[0]!.character)?.effectPower, 46.8);
    mod.evictClanJutsuCache();
    const solo = fighter('Leaf');
    await mod.applyClanJutsuToParty([solo], NOW);
    assert.equal(clanJutsuOf(solo.character)?.effectPower, 36);
});

test('no grant, an expired grant, or no clan adds nothing; applying twice never duplicates', async () => {
    await seedClan('Leaf', { grantedAt: NOW - 2000, until: NOW - 1 });
    await seedClan('Mist', null);
    const expired = fighter('Leaf'), none = fighter('Mist'), clanless = fighter('');
    await mod.applyClanJutsuToParty([expired, none, clanless], NOW);
    for (const f of [expired, none, clanless]) assert.equal(clanJutsuOf(f.character), undefined);
    await seedClan('Sand', { grantedAt: NOW, until: NOW + 1000 });
    const twice = fighter('Sand');
    await mod.applyClanJutsuToParty([twice], NOW);
    await mod.applyClanJutsuToParty([twice], NOW);
    assert.equal((twice.character.jutsu as Json[]).filter((j) => j.id === CLAN_JUTSU_ID).length, 1);
});

test('only a fighter wearing the scroll carries the jutsu', async () => {
    await seedClan('Leaf', { grantedAt: NOW, until: NOW + 1000 });
    const worn = fighter('Leaf'), bare = fighter('Leaf', 'Ninjutsu', null);
    await mod.applyClanJutsuToParty([worn, bare], NOW);
    assert.ok(clanJutsuOf(worn.character));
    assert.equal(clanJutsuOf(bare.character), undefined, 'the scroll slot is empty, so no jutsu');
    assert.equal(mod.wornClanScroll({ equipment: { scroll: CLAN_JUTSU_ID } }), CLAN_JUTSU_ID);
    assert.equal(mod.wornClanScroll(undefined), undefined);
});

test('wearing the scroll needs a live clan grant; taking it off always works', async () => {
    await kv.set('save:wearer', { character: { name: 'wearer', clan: 'Leaf', level: 60, equipment: { hand: 'kunai' } } });
    await assert.rejects(() => mod.setClanScrollEquipped('wearer', true, NOW), /no Forbidden Scroll/);
    await seedClan('Leaf', { grantedAt: NOW, until: NOW + 5000 });
    const worn = await mod.setClanScrollEquipped('wearer', true, NOW);
    const status = { until: NOW + 5000, equipped: true, contractUntil: null, worn: CLAN_JUTSU_ID, uses: { [CLAN_JUTSU_ID]: CLAN_SCROLL_USES } };
    assert.deepEqual(worn.scroll, status);
    assert.equal((worn.character.equipment as Json).scroll, CLAN_JUTSU_ID);
    assert.equal((worn.character.equipment as Json).hand, 'kunai', 'other gear is untouched');
    assert.deepEqual(await mod.clanScrollStatus('wearer', NOW), status);
    const off = await mod.setClanScrollEquipped('wearer', false, NOW);
    assert.equal((off.character.equipment as Json).scroll, undefined);
    assert.equal((off.character.equipment as Json).hand, 'kunai');
});

test('an ordinary save can neither add nor drop the scroll slot', async () => {
    const { enforceRawSaveLedgerBoundary } = await import('../save/_sanitize-ledger.js');
    const previous = process.env.STRICT_RAW_SAVE_LEDGER;
    try {
        for (const strict of ['1', '0']) {
            process.env.STRICT_RAW_SAVE_LEDGER = strict;
            const stored: Json = { level: 60, inventory: [], equipment: { scroll: CLAN_JUTSU_ID } };
            const dropped: Json = { equipment: {}, inventory: [] };
            enforceRawSaveLedgerBoundary(dropped, stored, false, structuredClone(dropped));
            assert.equal(dropped.equipment.scroll, CLAN_JUTSU_ID, `strict=${strict}: the client cannot take it off by saving`);
            const forged: Json = { equipment: { scroll: CLAN_JUTSU_ID }, inventory: [] };
            enforceRawSaveLedgerBoundary(forged, { level: 60, inventory: [], equipment: {} }, false, structuredClone(forged));
            assert.equal(forged.equipment.scroll, undefined, `strict=${strict}: the client cannot put it on by saving`);
        }
    } finally {
        if (previous === undefined) delete process.env.STRICT_RAW_SAVE_LEDGER; else process.env.STRICT_RAW_SAVE_LEDGER = previous;
    }
});

test('a new grant runs four weeks; a win during a live grant extends it from its end', () => {
    const fresh = mod.grantClanJutsu(null, NOW);
    assert.equal(fresh.until, NOW + CLAN_JUTSU_DURATION_MS);
    const extended = mod.grantClanJutsu(fresh, NOW + 1000);
    assert.equal(extended.until, NOW + 2 * CLAN_JUTSU_DURATION_MS);
    const afterLapse = mod.grantClanJutsu({ grantedAt: 0, until: NOW - 5 }, NOW);
    assert.equal(afterLapse.until, NOW + CLAN_JUTSU_DURATION_MS);
});

test('1v1 PvP and Tower PvP never reach the clan jutsu', () => {
    // It is added only after sealing, by the party call sites. The shared
    // sealer and both PvP builders must never import it.
    for (const file of ['api/towers/_seal.ts', 'api/pvp/session.ts', 'api/towers/_pvp-store.ts', 'api/_forged-item-registry.ts']) {
        assert.ok(!readFileSync(file, 'utf8').includes('_clan-jutsu'), `${file} must not inject the clan jutsu`);
    }
    for (const file of ['api/towers/start.ts', 'api/clan-boss/assault-start.ts', 'api/clan/_objective-finale.ts', 'api/world-boss-event/_encounter.ts']) {
        assert.ok(readFileSync(file, 'utf8').includes('applyClanJutsuToParty('), `${file} injects it for its party`);
    }
});
