process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'pet-equip-test-admin';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

/*
 * N01 — re-equipping the PvE item already in the slot used to write
 * `pveDurability = 20` again: a worn item at 1 durability became a fresh one
 * for free, with no inventory debit (the `itemId !== current` guard skipped the
 * removal). These drive the mounted handler with its real decision logic over
 * the in-memory KV.
 */

type Json = Record<string, unknown>;
type Handler = (req: never, res: never) => Promise<unknown>;

let kv: typeof import('../_storage.js').kv;
let handler: Handler;
let PET_BREEDING_MIGRATION_VERSION: number;

const PLAYER = 'petequipowner';
const SAVE_KEY = `save:${PLAYER}`;

function response() {
    const out: { statusCode: number; body?: Json } = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status(code: number) { out.statusCode = code; return res; },
        json(body: Json) { out.body = body; return res; },
        end: () => res,
    };
    return { out, res: res as never };
}

async function post(body: Json) {
    const { out, res } = response();
    await handler({
        method: 'POST',
        body: { playerName: PLAYER, ...body },
        query: {},
        headers: { 'content-type': 'application/json', 'x-admin-password': process.env.ADMIN_PASSWORD, 'x-forwarded-for': '127.0.0.91' },
        socket: { remoteAddress: '127.0.0.91' },
    } as never, res);
    return out;
}

function pet(loadout: Json): Json {
    return { id: 'pet-1', name: 'Fang', level: 5, maxLevel: 50, element: 'Fire', loadout };
}

async function seed(loadout: Json, inventory: string[]) {
    await kv.set(SAVE_KEY, {
        _saveVersion: 3,
        _saveAt: Date.now(),
        character: {
            name: PLAYER,
            level: 10,
            petBreedingMigrationVersion: PET_BREEDING_MIGRATION_VERSION,
            inventory,
            itemStacks: [],
            pets: [pet(loadout)],
            activePetId: 'pet-1',
        },
    });
}

async function storedPet(): Promise<Json> {
    const record = await kv.get<Json>(SAVE_KEY);
    return ((record?.character as Json).pets as Json[])[0];
}

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ PET_BREEDING_MIGRATION_VERSION } = await import('./_owned-pet.js'));
    handler = (await import('./progress.js')).default as unknown as Handler;
});

after(async () => {
    await kv.del(SAVE_KEY);
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.ADMIN_PASSWORD;
});

describe('pet equip — same-item re-equip is a true no-op', { concurrency: false }, () => {
    it('leaves worn PvE gear at its remaining durability and touches nothing else', async () => {
        await seed({ pve: 'pve-hunters-bond-harness', pveDurability: 1 }, []);
        const before = await kv.get<Json>(SAVE_KEY);

        const out = await post({ action: 'equip', petId: 'pet-1', slot: 'pve', itemId: 'pve-hunters-bond-harness' });
        assert.equal(out.statusCode, 200, JSON.stringify(out.body));

        const stored = await storedPet();
        assert.equal((stored.loadout as Json).pve, 'pve-hunters-bond-harness');
        assert.equal((stored.loadout as Json).pveDurability, 1, 'durability must not be refreshed to 20');
        const record = await kv.get<Json>(SAVE_KEY);
        assert.deepEqual((record?.character as Json).inventory, [], 'no inventory movement');
        assert.equal(record?._saveVersion, before?._saveVersion, 'a no-op publishes no new save version');
        assert.equal(out.body?._saveVersion, before?._saveVersion, 'the response echoes the unchanged version');

        // A retry of the same no-op is still a no-op.
        const again = await post({ action: 'equip', petId: 'pet-1', slot: 'pve', itemId: 'pve-hunters-bond-harness' });
        assert.equal(again.statusCode, 200);
        assert.equal(((await storedPet()).loadout as Json).pveDurability, 1);
    });

    it('a genuine replacement debits one item and grants full durability exactly once', async () => {
        await seed({ pve: 'pve-hunters-bond-harness', pveDurability: 1 }, ['pve-frenzy-claw']);

        const out = await post({ action: 'equip', petId: 'pet-1', slot: 'pve', itemId: 'pve-frenzy-claw' });
        assert.equal(out.statusCode, 200, JSON.stringify(out.body));
        let stored = await storedPet();
        assert.equal((stored.loadout as Json).pve, 'pve-frenzy-claw');
        assert.equal((stored.loadout as Json).pveDurability, 20, 'a real replacement starts at the existing full durability');
        assert.deepEqual(((await kv.get<Json>(SAVE_KEY))?.character as Json).inventory, [], 'the replacement was consumed');

        // Wear it, then retry the SAME equip request (a lost-ACK retry): the
        // slot already holds the item, so nothing may be repaired or debited.
        const worn = await kv.get<Json>(SAVE_KEY);
        const wornPets = ((worn?.character as Json).pets as Json[]).map((p) => ({ ...p, loadout: { ...(p.loadout as Json), pveDurability: 3 } }));
        await kv.set(SAVE_KEY, { ...worn, character: { ...(worn?.character as Json), pets: wornPets } });

        const retry = await post({ action: 'equip', petId: 'pet-1', slot: 'pve', itemId: 'pve-frenzy-claw' });
        assert.equal(retry.statusCode, 200);
        stored = await storedPet();
        assert.equal((stored.loadout as Json).pveDurability, 3, 'a retried replacement cannot repair the gear');
    });

    it('still refuses a replacement the player does not own', async () => {
        await seed({ pve: 'pve-hunters-bond-harness', pveDurability: 1 }, []);
        const out = await post({ action: 'equip', petId: 'pet-1', slot: 'pve', itemId: 'pve-frenzy-claw' });
        assert.equal(out.statusCode, 409);
        assert.equal(((await storedPet()).loadout as Json).pveDurability, 1);
    });
});

/*
 * 2026-10 item-use pass: each slot takes only its own kind. Any owned item used
 * to fit any slot, and a PvE summon healed 25% for whatever sat in the Consumable
 * slot, so an 80-ryo Treat did the work of a 1,600-ryo Second Wind.
 */
describe('pet equip — each slot takes only its own kind of item', { concurrency: false }, () => {
    it('refuses a Treat in the Consumable slot and keeps the Treat', async () => {
        await seed({}, ['pet-treat']);
        const out = await post({ action: 'equip', petId: 'pet-1', slot: 'consumable', itemId: 'pet-treat' });
        assert.equal(out.statusCode, 400, JSON.stringify(out.body));
        assert.equal(((await storedPet()).loadout as Json).consumable, undefined);
        assert.deepEqual(((await kv.get<Json>(SAVE_KEY))?.character as Json).inventory, ['pet-treat'], 'nothing was debited');
    });

    it('refuses PvP gear in the PvE slot and a collar in the PvP slot', async () => {
        await seed({}, ['pvp-aegis-pendant', 'collar-crimson']);
        assert.equal((await post({ action: 'equip', petId: 'pet-1', slot: 'pve', itemId: 'pvp-aegis-pendant' })).statusCode, 400);
        assert.equal((await post({ action: 'equip', petId: 'pet-1', slot: 'pvp', itemId: 'collar-crimson' })).statusCode, 400);
        assert.deepEqual((await storedPet()).loadout, {});
    });

    it('still equips a real battle consumable, which moves onto the pet', async () => {
        await seed({}, ['consum-phantom-charm']);
        const out = await post({ action: 'equip', petId: 'pet-1', slot: 'consumable', itemId: 'consum-phantom-charm' });
        assert.equal(out.statusCode, 200, JSON.stringify(out.body));
        assert.equal(((await storedPet()).loadout as Json).consumable, 'consum-phantom-charm');
        assert.deepEqual(((await kv.get<Json>(SAVE_KEY))?.character as Json).inventory, []);
    });
});

describe('pet equipment changes and release', { concurrency: false }, () => {
    const harness = 'pve-hunters-bond-harness';
    const charm = 'consum-phantom-charm';
    const claw = 'pve-frenzy-claw';
    const release = { action: 'release', petId: 'pet-1' };
    const remove = { action: 'equip', petId: 'pet-1', slot: 'pve' };

    it('a delayed replacement or discard cannot destroy a newer piece or spend another copy', async () => {
        await seed({ pve: harness, pveDurability: 19 }, [claw]);
        const before = await kv.get<Json>(SAVE_KEY);
        for (const expected of [{ previous: null }, { previous: claw }, { previous: harness, remaining: 1 }]) {
            for (const itemId of [undefined, claw]) {
                const result = await post({ ...remove, itemId, ...expected });
                assert.equal(result.statusCode, 409, JSON.stringify(result.body));
                assert.deepEqual(await kv.get<Json>(SAVE_KEY), before);
            }
        }
        const replace = { ...remove, previous: harness, remaining: 19, itemId: claw };
        assert.equal((await post(replace)).statusCode, 200);
        const after = await kv.get<Json>(SAVE_KEY);
        assert.deepEqual((after?.character as Json).inventory, []);
        assert.equal((await post(replace)).statusCode, 200);
        assert.deepEqual(await kv.get<Json>(SAVE_KEY), after);
    });

    it('an invalid item cannot silently discard gear and clearing an empty slot is a no-op', async () => {
        await seed({ pve: harness, pveDurability: 1 }, []);
        const before = await kv.get<Json>(SAVE_KEY);
        assert.equal((await post({ ...remove, itemId: {} })).statusCode, 400);
        assert.deepEqual(await kv.get<Json>(SAVE_KEY), before);
        assert.equal((await post(remove)).statusCode, 200);
        const empty = await kv.get<Json>(SAVE_KEY);
        assert.equal((await post(remove)).statusCode, 200);
        assert.deepEqual(await kv.get<Json>(SAVE_KEY), empty);
    });

    it('release returns one unused battle item, discards summon gear and never duplicates unlocks', async () => {
        await seed({ pve: harness, pveDurability: 5, consumable: charm, collar: 'collar-crimson' }, ['collar-crimson', charm]);
        const stale = await post({ ...release, previous: null, remaining: 0 });
        assert.equal(stale.statusCode, 409);
        const result = await post({ ...release, previous: harness, remaining: 5 });
        assert.equal(result.statusCode, 200, JSON.stringify(result.body));
        const after = await kv.get<Json>(SAVE_KEY);
        const saved = after?.character as Json;
        assert.deepEqual(saved.inventory, ['collar-crimson', charm, charm]);
        assert.deepEqual(saved.pets, []);
        assert.equal(saved.activePetId, undefined);
        assert.equal((await post(release)).statusCode, 404);
        assert.deepEqual(await kv.get<Json>(SAVE_KEY), after);
    });

    it('an old invalid slot cannot create an inventory item on removal or release', async () => {
        for (const action of [release, { ...remove, slot: 'consumable' }]) {
            await seed({ consumable: 'pet-treat' }, []);
            assert.equal((await post(action)).statusCode, 200);
            assert.deepEqual(((await kv.get<Json>(SAVE_KEY))?.character as Json).inventory, []);
        }
    });

    it('keeps the fighter and its item until the battle finishes, without blocking another pet', async () => {
        await seed({ consumable: charm }, [charm]);
        const pointer = 'pet:battle-active:' + PLAYER;
        const token = 'pet:battle-token:' + PLAYER + ':active';
        const before = await kv.get<Json>(SAVE_KEY);
        await kv.set(pointer, 'active');
        await kv.set(token, { playerName: PLAYER, casualPveSeal: { playerPets: [pet({ consumable: charm })] } });
        try {
            const result = await post(release);
            assert.equal(result.statusCode, 409, JSON.stringify(result.body));
            assert.deepEqual(await kv.get<Json>(SAVE_KEY), before);
            await kv.set(token, { playerName: PLAYER, casualPveSeal: { playerPets: [{ id: 'pet-2', loadout: { consumable: charm } }] } });
            assert.equal((await post(release)).statusCode, 200);
        } finally {
            await kv.del(token);
            await kv.del(pointer);
        }
    });
});

it('a carried release retires an interrupted deposit and only returns the live slot', async () => {
    const { storePetInSanctuary, getPetFromSanctuary } = await import('./_sanctuary.js');
    const charm = 'consum-phantom-charm';
    await seed({ consumable: charm }, []);
    await storePetInSanctuary(PLAYER, pet({ consumable: 'consum-second-wind' }), 'roster');
    const released = await post({ action: 'release', petId: 'pet-1' });
    assert.equal(released.statusCode, 200, JSON.stringify(released.body));
    assert.deepEqual(((await kv.get<Json>(SAVE_KEY))?.character as Json).inventory, [charm]);
    assert.equal(await getPetFromSanctuary(PLAYER, 'pet-1'), null);
});

describe('equipment reserved for a summoned companion', { concurrency: false }, () => {
    const charm = 'consum-phantom-charm';
    const harness = 'pve-hunters-bond-harness';
    const gear = { consumable: charm, pve: harness, pveDurability: 11 };
    const receipt = { petId: 'pet-1', pveGearId: harness, consumableId: charm };
    const clear = { action: 'equip', petId: 'pet-1', slot: 'consumable', previous: charm };

    for (const engine of ['solo', 'tower'] as const) {
        it(`a ${engine} fight keeps the exact slots it can still spend`, async () => {
            await seed(gear, []);
            const id = 'summon-equipment';
            const tower = engine === 'tower';
            const pointer = (tower ? 'battle-lock:' : 'battle-state:') + PLAYER;
            const key = (tower ? 'tower:' : 'solo-pve:') + id;
            await kv.set(pointer, tower
                ? { battleId: id, kind: 'battleTowers', screen: 'battleTowers', startedAt: Date.now(), meta: { runId: id } }
                : { version: 1, sessionId: id, expiresAt: Date.now() + 60_000, kind: 'solo-pve' });
            const session = tower ? { runId: id, rewardSettlementState: 'pending' }
                : { ownerSlug: PLAYER, runtime: 'solo-pve', schemaVersion: 1, version: 1, sessionId: id, settlementState: 'pending' };
            try {
                const before = await kv.get<Json>(SAVE_KEY);
                await kv.set(key, { ...session, status: 'active', pendingCompanion: receipt });
                assert.equal((await post(clear)).statusCode, 409);
                assert.equal((await post({ ...clear, slot: 'pve', previous: harness })).statusCode, 409);
                assert.equal((await post({ ...clear, itemId: charm })).statusCode, 200, 'retry has no cost');
                assert.equal((await post({ petId: 'pet-1', action: 'release' })).statusCode, 409);
                await kv.set(key, { ...session, status: 'done', companionUsage: receipt });
                assert.equal((await post(clear)).statusCode, 409, 'settlement still owes the charge');
                assert.deepEqual(await kv.get<Json>(SAVE_KEY), before);
                await kv.set(key, { ...session, status: 'active', pendingCompanion: { ...receipt, petId: 'other' } });
                assert.equal((await post(clear)).statusCode, 200);
                assert.deepEqual(((await kv.get<Json>(SAVE_KEY))?.character as Json).inventory, [charm]);
                await kv.set(key, { ...session, status: 'active', pendingCompanion: { petId: 'pet-1' } });
                assert.equal((await post({ ...clear, slot: 'pve', previous: harness })).statusCode, 200, 'this gear was not in the fight');
            } finally {
                await kv.del(pointer);
                await kv.del(key);
            }
        });
    }
});
