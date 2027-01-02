import test from 'node:test';
import assert from 'node:assert/strict';
import { readVillageClaim, territoryYield } from './village-claim';

const request = { playerName: 'Sky Lake', village: 'Stormveil Village', claimDate: '2026-12-30' };
const funds = { ryo: 1740, honorSeals: 22, boneCharms: 1, fateShards: 3 };
const stamp = { ...request, playerName: 'skylake', _saveVersion: 12, villageMerit: 40, ok: true, alreadyClaimed: false };
const map = { ...stamp, sectors: 2, balances: funds, granted: { ryo: 200, honorSeals: 4, boneCharms: 0, fateShards: 0 } };
const agenda = {
    ...stamp, treasury: funds, treasuryAlreadyClaimed: false, personalAlreadyClaimed: false,
    personal: { balances: funds, granted: { ryo: 750, honorSeals: 8, boneCharms: 1 }, alreadyClaimed: false },
};

test('town receipts belong to one player, one village and the day the claim started', () => {
    const result = readVillageClaim('map-control', request, map);
    assert.equal(result?.date, request.claimDate);
    assert.deepEqual(result?.patch, { ...funds, villageMerit: 40 });
    for (const wrong of [{ playerName: 'stranger' }, { village: 'East' }, { claimDate: '2026-12-31' },
        { _saveVersion: 0 }, { _saveVersion: 1.5 }, { villageMerit: -2 }, { ok: false }]) {
        assert.equal(readVillageClaim('map-control', request, { ...map, ...wrong }), null);
        assert.equal(readVillageClaim('daily-agenda', request, { ...agenda, ...wrong }), null);
    }
    for (const wrong of [null, [], agenda, { ...map, sectors: -1 }, { ...map, sectors: 0 },
        { ...map, granted: {} }, { ...map, balances: { ...funds, fateShards: undefined } }]) {
        assert.equal(readVillageClaim('map-control', request, wrong), null);
    }
    assert.equal(readVillageClaim('map-control', request, { ...map, alreadyClaimed: true }), null);
    const paid = { ...map, alreadyClaimed: true, sectors: 0, granted: { ryo: 0, honorSeals: 0, boneCharms: 0, fateShards: 0 } };
    assert.equal(readVillageClaim('map-control', request, paid)?.sectors, 0);
});

test('fresh and replayed claims replace balances even when the grant and treasury differ', () => {
    const stored = { ryo: 991, boneCharms: 2, honorSeals: 13 };
    const fresh = readVillageClaim('daily-agenda', request, { ...agenda, personal: { ...agenda.personal, balances: stored } });
    assert.equal(fresh?.version, stamp._saveVersion);
    assert.deepEqual(fresh?.patch, { ...stored, villageMerit: stamp.villageMerit });
    const grant = { ryo: 0, honorSeals: 0, boneCharms: 0 };
    const replay = { ...stamp, alreadyClaimed: true, _saveVersion: stamp._saveVersion + 1 };
    const current = { ...stored, ryo: 18 };
    const daily = readVillageClaim('daily-agenda', request, {
        ...replay, personalAlreadyClaimed: true, treasuryAlreadyClaimed: true, treasury: {},
        personal: { alreadyClaimed: true, balances: current, granted: grant },
    });
    const territory = readVillageClaim('map-control', request, {
        ...replay, sectors: 0, granted: { ...grant, fateShards: 0 }, balances: { ...current, fateShards: 9 },
    });
    assert.deepEqual(daily?.patch, { ...current, villageMerit: stamp.villageMerit });
    assert.deepEqual(territory?.patch, { ...current, villageMerit: stamp.villageMerit, fateShards: 9 });
    assert.equal(daily?.version, replay._saveVersion);
    assert.equal(territory?.version, replay._saveVersion);
});

test('agenda retry can repair the village half and cannot change unrelated currencies', () => {
    const personal = { ...agenda.personal, alreadyClaimed: true, granted: { ryo: 0, honorSeals: 0, boneCharms: 0 } };
    const late = { ...agenda, personal, personalAlreadyClaimed: true };
    const result = readVillageClaim('daily-agenda', request, late);
    assert.equal(result?.treasury, funds);
    assert.equal(result?.alreadyClaimed, false);
    assert.equal('fateShards' in result!.patch, false);
    for (const wrong of [map, { ...agenda, personal }, { ...late, alreadyClaimed: true },
        { ...late, personal: { ...personal, balances: null } }, { ...late, treasury: {} }]) {
        assert.equal(readVillageClaim('daily-agenda', request, wrong), null);
    }
    assert.equal(readVillageClaim('daily-agenda', request, { ...late, alreadyClaimed: true, treasuryAlreadyClaimed: true })?.alreadyClaimed, true);
});

test('the territory preview includes shards for both professions and skips zero rewards', () => {
    assert.match(territoryYield(13, true), /26 Honor Seals · \+1 Fate Shard · \+4 Bone Charms/);
    assert.match(territoryYield(13, false), /1 Fate Shard/);
    assert.doesNotMatch(territoryYield(25, false), /Honor/);
    assert.doesNotMatch(territoryYield(12, true), /Shard/);
    assert.equal(territoryYield(1, false), '+100 ryo');
    assert.match(territoryYield(0, false), /Hold a sector/);
});
