import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CLAN_SPIRIT_SCROLL_ID, CLAN_SPIRITS, CLAN_SPIRITS_DURATION_MS } from '../../shared/clan-spirits.js';
import { CLAN_SPIRIT_ART_PAINTED, CLAN_SPIRIT_SCROLL_IMAGE, clanSpiritArtFor } from '../../shared/clan-spirit-art.js';
import { CLAN_JUTSU_ID, CLAN_SCROLL_USES } from '../../shared/clan-jutsu.js';
import { CLAN_OBJECTIVES } from '../../shared/clan-objectives.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * The clan spirits (Summoning Contract, owner rulings 2026-12-03): every member
 * of a clan holding a live grant may call one in PvE party fights. The mark is
 * written or removed for every fighter, so no save can claim it.
 */

type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let mod: typeof import('./_clan-spirits.js');
let jutsu: typeof import('./_clan-jutsu.js');
let store: typeof import('./_objective-store.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    mod = await import('./_clan-spirits.js');
    jutsu = await import('./_clan-jutsu.js');
    store = await import('./_objective-store.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    mod.evictClanSpiritsCache();
    jutsu.evictClanJutsuCache();
});

const NOW = 1_800_000_000_000;
const FIELD = 'clanSpiritsUntil';
const fighter = (clan: string, extra: Json = {}, scroll: unknown = CLAN_SPIRIT_SCROLL_ID) => ({ clan, scroll, character: { name: 'x', level: 60, specialty: 'Ninjutsu', jutsu: [], ...extra } as Json });

async function seedClan(name: string, grant: Json | null, jutsu: Json | null = null) {
    await kv.set(`save:clan-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, { name, members: [], ...(grant ? { clanSpirits: grant } : {}), ...(jutsu ? { clanJutsu: jutsu } : {}) });
}

test('only a fighter wearing the Summoning Contract can call spirits', async () => {
    await seedClan('Leaf', { grantedAt: NOW, until: NOW + 5000 });
    const contract = fighter('Leaf'), bare = fighter('Leaf', {}, null), forbidden = fighter('Leaf', {}, CLAN_JUTSU_ID);
    await mod.applyClanSpiritsToParty([contract, bare, forbidden], NOW);
    assert.equal(contract.character[FIELD], NOW + 5000);
    assert.equal(bare.character[FIELD], undefined, 'an empty Scroll slot calls nothing');
    assert.equal(forbidden.character[FIELD], undefined, 'the Forbidden Scroll does not call spirits');
});

test('the Scroll slot holds one scroll: wearing the contract replaces the Forbidden Scroll', async () => {
    await kv.set('save:wearer', { character: { name: 'wearer', clan: 'Leaf', level: 60, equipment: { hand: 'kunai' } } });
    await assert.rejects(() => jutsu.setClanScrollEquipped('wearer', CLAN_SPIRIT_SCROLL_ID, NOW), /no Summoning Contract/);
    await assert.rejects(() => jutsu.setClanScrollEquipped('wearer', 'some-other-item', NOW), /not a clan scroll/);
    await seedClan('Leaf', { grantedAt: NOW, until: NOW + 9000 }, { grantedAt: NOW, until: NOW + 5000 });
    await jutsu.setClanScrollEquipped('wearer', true, NOW);
    const swapped = await jutsu.setClanScrollEquipped('wearer', CLAN_SPIRIT_SCROLL_ID, NOW);
    assert.equal((swapped.character.equipment as Json).scroll, CLAN_SPIRIT_SCROLL_ID);
    assert.equal((swapped.character.equipment as Json).hand, 'kunai', 'other gear is untouched');
    assert.deepEqual(swapped.scroll, {
        until: NOW + 5000, equipped: false, contractUntil: NOW + 9000, worn: CLAN_SPIRIT_SCROLL_ID,
        uses: { [CLAN_JUTSU_ID]: CLAN_SCROLL_USES, [CLAN_SPIRIT_SCROLL_ID]: CLAN_SCROLL_USES },
    });
    assert.equal(jutsu.wornClanScroll(swapped.character), CLAN_SPIRIT_SCROLL_ID);
    const off = await jutsu.setClanScrollEquipped('wearer', false, NOW);
    assert.equal((off.character.equipment as Json).scroll, undefined);
});

test('members of a clan with live spirits are marked; everyone else is cleared, forged marks included', async () => {
    await seedClan('Leaf', { grantedAt: NOW - 1000, until: NOW + CLAN_SPIRITS_DURATION_MS });
    await seedClan('Mist', null);
    const a = fighter('Leaf'), b = fighter('Leaf'), outsider = fighter('Mist', { [FIELD]: NOW * 2 }), clanless = fighter('', { [FIELD]: 1 });
    await mod.applyClanSpiritsToParty([a, b, outsider, clanless], NOW);
    assert.equal(a.character[FIELD], NOW + CLAN_SPIRITS_DURATION_MS);
    assert.equal(b.character[FIELD], NOW + CLAN_SPIRITS_DURATION_MS);
    assert.equal(outsider.character[FIELD], undefined, 'a save-carried mark is removed');
    assert.equal(clanless.character[FIELD], undefined);
});

test('an expired grant marks nobody', async () => {
    await seedClan('Leaf', { grantedAt: 0, until: NOW - 1 });
    const a = fighter('Leaf');
    await mod.applyClanSpiritsToParty([a], NOW);
    assert.equal(a.character[FIELD], undefined);
});

test('the party call sites mark fighters through applyClanJutsuToParty', async () => {
    await seedClan('Leaf', { grantedAt: NOW - 1000, until: NOW + 5000 });
    const a = fighter('Leaf');
    await jutsu.applyClanJutsuToParty([a], NOW);
    assert.equal(a.character[FIELD], NOW + 5000);
});

test('a new grant runs four weeks; a win during a live grant extends it from its end', () => {
    const fresh = mod.grantClanSpirits(null, NOW);
    assert.equal(fresh.until, NOW + CLAN_SPIRITS_DURATION_MS);
    assert.equal(mod.grantClanSpirits(fresh, NOW + 1000).until, NOW + 2 * CLAN_SPIRITS_DURATION_MS);
    assert.equal(mod.grantClanSpirits({ grantedAt: 0, until: NOW - 5 }, NOW).until, NOW + CLAN_SPIRITS_DURATION_MS);
    assert.equal(mod.cleanClanSpiritGrant({ until: 0 }), null);
    assert.equal(mod.cleanClanSpiritGrant('junk'), null);
});

test('the Summoning Contract stays locked until the spirits are painted', () => {
    const def = CLAN_OBJECTIVES['summoning-contract'];
    assert.equal(def.payoff.kind, 'clan-spirits');
    assert.equal(def.paysFateShards, true, 'a big objective pays Fate Shards (ruling D2)');
    const hall = { name: 'Leaf', level: 30, hallTier: 4 } as never;
    assert.equal(store.objectiveLocked(def, hall), !CLAN_SPIRIT_ART_PAINTED);
});

test('once the spirits are marked painted, every image the brief names exists', () => {
    if (!CLAN_SPIRIT_ART_PAINTED) return;
    for (const spirit of CLAN_SPIRITS) {
        for (const path of Object.values(clanSpiritArtFor(spirit.id))) {
            assert.ok(existsSync(`shinobij.client/public${path}`), `${spirit.id}: ${path} is painted`);
        }
    }
    assert.ok(existsSync(`shinobij.client/public${CLAN_SPIRIT_SCROLL_IMAGE}`), 'the Summoning Contract scroll is painted');
});

test('1v1 PvP and Tower PvP never reach the clan spirits', () => {
    for (const file of ['api/towers/_seal.ts', 'api/pvp/session.ts', 'api/towers/_pvp-store.ts', 'api/_forged-item-registry.ts']) {
        assert.ok(!readFileSync(file, 'utf8').includes('_clan-spirits'), `${file} must not mark spirits`);
    }
    // The engine refuses them in Tower PvP too (api/towers/_clan-spirits.test.ts).
    assert.ok(readFileSync('api/towers/_engine.ts', 'utf8').includes("coopSession(session) || Number(actor.character.clanSpiritsUntil"));
});

test('a clan save cannot write, extend or clear its own spirits', async () => {
    const { validateClanSaveWrite } = await import('../_clan-save-validate.js');
    const ctx = { callerName: 'leader', isAdmin: false };
    const forged = { grantedAt: NOW, until: NOW * 9 };
    const base = { name: 'Leaf', leader: 'leader', members: [{ name: 'leader', role: 'Leader' }] };
    assert.equal(validateClanSaveWrite(null, { ...base, clanSpirits: forged } as never, ctx).next.clanSpirits, undefined, 'no grant on a first write');
    const live = { grantedAt: NOW, until: NOW + 5 };
    assert.deepEqual(validateClanSaveWrite({ ...base, clanSpirits: live } as never, { ...base, clanSpirits: forged } as never, ctx).next.clanSpirits, live, 'no extension');
    assert.deepEqual(validateClanSaveWrite({ ...base, clanSpirits: live } as never, { ...base } as never, ctx).next.clanSpirits, live, 'no clearing');
});
