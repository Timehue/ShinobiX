import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    BEAST_CLOAK, BEAST_HOST_WEEK_MS, BEAST_SEAL_MS, beastBoostOf, beastBoostTails, beastHostSlug, beastSealView, boostedBuildingLevel,
    clanRecordBuildingLevel, memberClanBuildingLevels, sealBeast,
} from '../../shared/beast-seal.js';
import { CLAN_OBJECTIVES } from '../../shared/clan-objectives.js';
import { tailedBeast } from '../../shared/tailed-beasts.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * Seal a Tailed Beast (Phase 4): the building boost (+1 effective level per
 * tail for four weeks) and the weekly Beast Host with the Beast Cloak.
 */

type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let jutsu: typeof import('./_clan-jutsu.js');
let cloak: typeof import('./_beast-cloak.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    jutsu = await import('./_clan-jutsu.js');
    cloak = await import('./_beast-cloak.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    jutsu.evictClanJutsuCache();
    cloak.evictBeastSealCache();
});

const NOW = 1_800_000_000_000;
const three = tailedBeast(3)!;

test('the boost lifts only built buildings, one level per tail, never past 50', () => {
    assert.equal(boostedBuildingLevel(0, 9), 0, 'an unbuilt building stays unbuilt');
    assert.equal(boostedBuildingLevel(1, 3), 4);
    assert.equal(boostedBuildingLevel(48, 9), 50, 'capped at 50');
    assert.equal(boostedBuildingLevel(50, 9), 50);
    assert.equal(boostedBuildingLevel(10, 0), 10);
    const seal = sealBeast(null, three, ['a'], NOW);
    assert.equal(seal.until, NOW + BEAST_SEAL_MS, 'four weeks');
    const record = { upgrades: { trainingGrounds: 10, warRoom: 0 }, beastSeal: seal };
    assert.equal(clanRecordBuildingLevel(record, 'trainingGrounds', NOW), 13);
    assert.equal(clanRecordBuildingLevel(record, 'warRoom', NOW), 0);
    assert.equal(clanRecordBuildingLevel(record, 'trainingGrounds', seal.until), 10, 'the boost ends with the seal');
    const member = { clanUpgradeLevels: { petDen: 5 }, clanBeastBoost: beastBoostOf(seal, NOW) };
    assert.deepEqual(memberClanBuildingLevels(member, NOW), { petDen: 8 });
    assert.equal(beastBoostTails({ tails: 3, until: NOW - 1 }, NOW), 0, 'an expired mirror adds nothing');
    assert.equal(beastBoostTails({ tails: 40, until: NOW + 1 }, NOW), 0, 'a forged tail count adds nothing');
});

test('a smaller sealing never shrinks a bigger beast still bound', () => {
    const big = sealBeast(null, tailedBeast(6)!, ['a'], NOW);
    const small = sealBeast(big, three, ['b'], NOW + 1000);
    assert.equal(small.tails, 6);
    assert.equal(small.until, NOW + 1000 + BEAST_SEAL_MS, 'the four weeks restart');
    const afterLapse = sealBeast(big, three, ['b'], big.until + 1);
    assert.equal(afterLapse.tails, 3);
});

test('the Beast Host passes weekly down the ranking, and nobody hosts twice with four contributors', () => {
    const seal = sealBeast(null, three, ['akira', 'rei', 'kuro', 'mei', 'extra'], NOW);
    const hosts = [0, 1, 2, 3].map((week) => beastHostSlug(seal, NOW + week * BEAST_HOST_WEEK_MS + 1));
    assert.deepEqual(hosts, ['akira', 'rei', 'kuro', 'mei']);
    assert.equal(beastHostSlug(seal, seal.until), null, 'no host once the seal lapses');
    const two = sealBeast(null, three, ['akira', 'rei'], NOW);
    assert.equal(beastHostSlug(two, NOW + 2 * BEAST_HOST_WEEK_MS), 'akira', 'a small roster takes turns');
    assert.equal(beastHostSlug(sealBeast(null, three, [], NOW), NOW), null);
    const view = beastSealView(seal, () => 'Mirewing', NOW + BEAST_HOST_WEEK_MS + 5);
    assert.equal(view?.host, 'rei');
    assert.equal(view?.hostUntil, NOW + 2 * BEAST_HOST_WEEK_MS, 'the host\'s week ends on the seal\'s weekly boundary');
    assert.equal(beastSealView(seal, () => 'Mirewing', seal.until), null, 'nothing to show once it lapses');
});

test('only the week\'s host wears the Beast Cloak, once, inside the PvE caps', async () => {
    await kv.set('save:clan-leaf', { name: 'Leaf', members: [], beastSeal: sealBeast(null, three, ['akira', 'rei'], NOW) });
    const host = { clan: 'Leaf', character: { name: 'Akira', pveDamagePct: 80, pveDamageTakenPct: 10, jutsu: [] } as Json };
    // A save can carry any field: a faked badge must not survive the party start.
    const mate = { clan: 'Leaf', character: { name: 'Rei', jutsu: [], beastCloakWorn: true } as Json };
    const outsider = { clan: 'Mist', character: { name: 'Akira', jutsu: [] } as Json };
    await jutsu.applyClanJutsuToParty([host, mate, outsider], NOW);
    await jutsu.applyClanJutsuToParty([host], NOW);
    assert.equal(host.character.pveDamagePct, 100, '80 + 30, held at the 100 ceiling');
    assert.equal(host.character.pveDamageTakenPct, 10 + BEAST_CLOAK.pveDamageTakenPct, 'applied once');
    assert.equal(mate.character.pveDamagePct, undefined, 'not this week\'s host');
    assert.equal(outsider.character.pveDamagePct, undefined, 'another clan\'s player with the same name');
    // The fight screen shows the cloak only on the host (display only).
    assert.equal(host.character.beastCloakWorn, true);
    assert.equal(mate.character.beastCloakWorn, undefined, 'a faked badge is stripped');
    assert.equal(outsider.character.beastCloakWorn, undefined);
});

test('a tower fighter never brings a Beast Cloak badge in from its save', async () => {
    const { sealTowerFighter } = await import('../towers/_seal.js');
    const sealed = sealTowerFighter({ name: 'Rei', level: 40, beastCloakWorn: true }, null, {}, null);
    assert.equal(sealed.beastCloakWorn, undefined);
});

test('the Beast Cloak never reaches 1v1 PvP or Tower PvP', () => {
    for (const file of ['api/towers/_seal.ts', 'api/pvp/session.ts', 'api/towers/_pvp-store.ts', 'api/_forged-item-registry.ts']) {
        assert.ok(!readFileSync(file, 'utf8').includes('_beast-cloak'), `${file} must not apply the cloak`);
    }
});

test('Seal a Tailed Beast opens now that the beasts\' art and floors have landed', async () => {
    const store = await import('./_objective-store.js');
    const def = CLAN_OBJECTIVES['seal-beast'];
    assert.equal(def.payoff.kind, 'beast-seal');
    assert.equal(def.paysFateShards, true);
    assert.equal(store.objectiveLocked(def, { level: 40, hallTier: 4 }), false, 'every beast floor is registered');
    assert.equal(store.objectiveLocked(def, { level: 1, hallTier: 0 }), def.hallTier > 0, 'the hall tier still gates it');
    const finale = await import('./_objective-finale.js');
    assert.equal(finale.sealingBeast({ level: 40, hallTier: 4 }, NOW).tails >= 7, true, 'a Citadel seals a seven- to nine-tails');
    assert.equal(finale.sealingBeast({ level: 15, hallTier: 2 }, NOW).tails <= 3, true);
    assert.equal(finale.sealedBeastTails(9203), 3);
    assert.equal(finale.sealedBeastTails(9001), 0, 'a Clan Boss floor is not a beast');
});

test('every server read of a clan building goes through the boost', () => {
    const member = ['api/pet/_progress.ts', 'api/player/heal.ts', 'api/shop/_settlement.ts', 'api/training/_session.ts'];
    for (const file of member) assert.match(readFileSync(file, 'utf8'), /memberClanBuildingLevels\(/, file);
    const record = ['api/clan/territory/collect-supply.ts', 'api/clan/war/_campaign-management.ts', 'api/clan/war/_campaign-provisions.ts', 'api/clan/war/_war-xp.ts', 'api/clan/war/declare.ts', 'api/clan/war/list.ts'];
    for (const file of record) assert.match(readFileSync(file, 'utf8'), /clanRecordBuildingLevel\(/, file);
});
