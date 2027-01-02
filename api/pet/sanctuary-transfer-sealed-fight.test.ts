import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'pet-sanctuary-sealed-fight-memory-only';
delete process.env.SESSION_SECRET;

/*
 * A pet battle seals each fighter's consumable at kickoff, and battle-result
 * spends it from the carried roster when the fight settles. A companion moved
 * to the Sanctuary mid-fight left the roster with that item still equipped, so
 * the fight used it and nothing was spent. Only the sealed pet waits now.
 */

type Handler = (req: never, res: never) => Promise<unknown>;
type Reply = { status: number; body: Record<string, any> };

let kv: typeof import('../_storage.js').kv;
let createOwnedPet: typeof import('./_owned-pet.js').createOwnedPet;
let sanctuary: Handler;

const PLAYER = 'sealedtamer';
const TOKEN = 'sealed-fight-token';

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ createOwnedPet } = await import('./_owned-pet.js'));
    sanctuary = (await import('./sanctuary-transfer.js')).default as unknown as Handler;
});

beforeEach(async () => {
    for (const key of await kv.keys('*')) await kv.del(key);
});

async function toSanctuary(petId: string, action: 'to-sanctuary' | 'to-roster' | 'release' = 'to-sanctuary', storedAt?: number): Promise<Reply> {
    const output: Reply = { status: 200, body: {} };
    const res = {
        setHeader() { return res; },
        status(n: number) { output.status = n; return res; },
        json(payload: Record<string, any>) { output.body = payload; return res; },
        end() { return res; },
    };
    await sanctuary({
        method: 'POST',
        body: { playerName: PLAYER, petId, action, storedAt },
        query: {},
        headers: { 'x-admin-password': process.env.ADMIN_PASSWORD },
        socket: { remoteAddress: '127.0.0.93' },
    } as never, res as never);
    return output;
}

function equipped(templateId: string): Record<string, unknown> {
    return { ...createOwnedPet(templateId, { origin: 'wild' }), level: 20, loadout: { consumable: 'pet-tonic' } };
}

async function seed(pets: Array<Record<string, unknown>>): Promise<void> {
    await kv.set(`save:${PLAYER}`, { _saveVersion: 1, character: { name: PLAYER, level: 30, ryo: 0, pets } });
}

async function openFight(sealedPets: Array<Record<string, unknown>>, options: { pointerOnly?: boolean } = {}): Promise<void> {
    await kv.set(`pet:battle-active:${PLAYER}`, TOKEN, { ex: 900 });
    if (options.pointerOnly) return;
    await kv.set(`pet:battle-token:${PLAYER}:${TOKEN}`, {
        playerName: PLAYER,
        playerPetIds: sealedPets.map((pet) => pet.id),
        casualPveSeal: { version: 1, playerPets: sealedPets, opponentPets: [], params: {} },
    }, { ex: 900 });
}

async function carriedIds(): Promise<string[]> {
    const saved = await kv.get<Record<string, any>>(`save:${PLAYER}`);
    return (saved?.character.pets ?? []).map((pet: Record<string, unknown>) => String(pet.id));
}

describe('a companion in a sealed pet fight stays carried', { concurrency: false }, () => {
    test('the fighter whose consumable the fight sealed cannot be stored', async () => {
        const fighter = equipped('standard-0');
        await seed([fighter]);
        await openFight([{ id: fighter.id, loadout: { consumable: 'pet-tonic' } }]);

        const stored = await toSanctuary(String(fighter.id));
        assert.equal(stored.status, 409, JSON.stringify(stored.body));
        assert.equal(stored.body.error, 'pet-is-in-active-battle');
        assert.deepEqual(await carriedIds(), [fighter.id], 'the fighter stayed in the roster');
    });

    test('a companion outside the fight still moves', async () => {
        const fighter = equipped('standard-0');
        const bystander = equipped('standard-6');
        await seed([fighter, bystander]);
        await openFight([{ id: fighter.id, loadout: { consumable: 'pet-tonic' } }]);

        const stored = await toSanctuary(String(bystander.id));
        assert.equal(stored.status, 200, JSON.stringify(stored.body));
        assert.deepEqual(await carriedIds(), [fighter.id]);
    });

    test('a fighter that sealed no consumable still moves', async () => {
        const fighter = equipped('standard-0');
        await seed([fighter]);
        await openFight([{ id: fighter.id }]);

        const stored = await toSanctuary(String(fighter.id));
        assert.equal(stored.status, 200, JSON.stringify(stored.body));
        assert.deepEqual(await carriedIds(), []);
    });

    test('a pointer whose battle token is gone blocks nothing', async () => {
        const fighter = equipped('standard-0');
        await seed([fighter]);
        await openFight([], { pointerOnly: true });

        const stored = await toSanctuary(String(fighter.id));
        assert.equal(stored.status, 200, JSON.stringify(stored.body));
        assert.deepEqual(await carriedIds(), []);
    });
});

test('an older Sanctuary pet returns with current species stats in the same saved response', async () => {
    const { PET_CATALOG } = await import('./_catalog.js');
    const { PREVIOUS_PET_SPECIES_BASES } = await import('./_species-balance-v1.js');
    const { storePetInSanctuary } = await import('./_sanctuary.js');
    const template = PET_CATALOG['legendary-3'];
    const prior = PREVIOUS_PET_SPECIES_BASES['legendary-3'];
    const stats = ['hp', 'attack', 'defense', 'speed'] as const;
    const base = Object.fromEntries(stats.map((stat, index) => [stat, prior[index]]));
    const pet: Record<string, unknown> = {
        ...createOwnedPet('legendary-3', { origin: 'wild', trait: 'Battleborn' }),
        ...base, level: 3, xp: 100, speciesBalanceVersion: undefined, growthBaseStats: base,
        growthAllocation: { vitality: 1, power: 2, guard: 0, agility: 0 }, growthPoints: 3,
        jutsus: (template.jutsus as Record<string, unknown>[]).map((move, index) => ({ ...move, power: prior[index + 4] })),
    };
    await seed([]);
    await storePetInSanctuary(PLAYER, pet, 'roster', Date.now());
    const returned = await toSanctuary(String(pet.id), 'to-roster');
    assert.equal(returned.status, 200, JSON.stringify(returned.body));
    assert.equal(returned.body.pet.speciesBalanceVersion, 1);
    assert.deepEqual(returned.body.pet.growthBaseStats, Object.fromEntries(stats.map(stat => [stat, template[stat]])));
    assert.deepEqual(returned.body.pet.growthAllocation, pet.growthAllocation);
    assert.equal(returned.body.pet.xp, 100);
    const stored = await kv.get<Record<string, any>>(`save:${PLAYER}`);
    assert.deepEqual(stored!.character.pets[0], returned.body.pet);
    const retry = await toSanctuary(String(pet.id), 'to-roster');
    assert.equal(retry.status, 200);
    assert.equal(retry.body.replayed, true);
    assert.deepEqual(retry.body.pet.growthBaseStats, returned.body.pet.growthBaseStats);
});

describe('the roster and Sanctuary change together', { concurrency: false }, () => {
    test('a carried pet keeps its progress when an older interrupted transfer left a stored copy', async () => {
        const { listPetSanctuary, storePetInSanctuary } = await import('./_sanctuary.js');
        const pet = equipped('standard-6');
        await storePetInSanctuary(PLAYER, { ...pet, nickname: 'Cinder' }, 'roster');
        await seed([{ ...pet, nickname: 'Lantern', level: 25 }]);
        const moved = await toSanctuary(String(pet.id));
        assert.equal(moved.status, 200, JSON.stringify(moved.body));
        assert.deepEqual(await carriedIds(), []);
        const stored = await listPetSanctuary(PLAYER);
        assert.equal(stored.total, 1);
        assert.equal(stored.items.length, 1);
        assert.equal(stored.items[0].pet.level, 25);
        assert.equal(stored.items[0].pet.nickname, 'Lantern');
        assert.equal((await listPetSanctuary(PLAYER, { search: 'Cinder' })).items.length, 0);
        assert.equal((await listPetSanctuary(PLAYER, { search: 'Lantern' })).items.length, 1);
        const returned = await toSanctuary(String(pet.id), 'to-roster');
        assert.equal(returned.body.pet.level, 25);
        assert.equal(returned.body.pet.nickname, 'Lantern');
        assert.equal((await listPetSanctuary(PLAYER)).total, 0);
    });

    test('an interrupted deposit or withdrawal leaves exactly one unchanged copy', async context => {
        const { listPetSanctuary } = await import('./_sanctuary.js');
        const companion = equipped('standard-6');
        const id = String(companion.id);
        await seed([companion]);
        const commit = kv.compareSetMany!.bind(kv);
        let interrupt = true;
        context.mock.method(kv as { compareSetMany: typeof commit }, 'compareSetMany', async (ops: Parameters<typeof commit>[0]) => {
            if (interrupt && ops.some(op => op.key === `save:${PLAYER}`)) {
                interrupt = false;
                throw new Error('interrupted transfer');
            }
            return commit(ops);
        });
        const before = await kv.get(`save:${PLAYER}`);
        assert.equal((await toSanctuary(id)).status, 500);
        assert.deepEqual(await kv.get(`save:${PLAYER}`), before);
        assert.equal((await listPetSanctuary(PLAYER)).total, 0);

        const moved = await toSanctuary(id);
        assert.equal(moved.status, 200, JSON.stringify(moved.body));
        const stored = await kv.get(`save:${PLAYER}`);
        assert.deepEqual(await carriedIds(), []);
        const habitat = await listPetSanctuary(PLAYER);
        assert.equal(habitat.total, 1);
        assert.equal(habitat.items[0].pet.id, id);
        assert.equal((await toSanctuary(id)).body.replayed, true);

        interrupt = true;
        assert.equal((await toSanctuary(id, 'to-roster')).status, 500);
        assert.deepEqual(await kv.get(`save:${PLAYER}`), stored);
        assert.deepEqual(await listPetSanctuary(PLAYER), habitat);
        const back = await toSanctuary(id, 'to-roster');
        assert.equal(back.status, 200, JSON.stringify(back.body));
        assert.deepEqual(await carriedIds(), [id]);
        assert.equal((await listPetSanctuary(PLAYER)).total, 0);
        const retry = await toSanctuary(id, 'to-roster');
        assert.equal(retry.body.replayed, true);
        assert.equal(retry.body._saveVersion, back.body._saveVersion);
    });
});

test('a Sanctuary release binds to this arrival and returns one battle item in the same transaction', async context => {
    const { listPetSanctuary } = await import('./_sanctuary.js');
    const item = 'consum-phantom-charm';
    const companion: Record<string, unknown> = { ...equipped('standard-6'), loadout: { consumable: item, pve: 'pve-frenzy-claw', pveDurability: 9 } };
    const id = String(companion.id);
    await seed([companion]);
    assert.equal((await toSanctuary(id)).status, 200);
    const before = await kv.get(`save:${PLAYER}`);
    const habitat = await listPetSanctuary(PLAYER);
    const arrival = habitat.items[0].storedAt;
    assert.equal((await toSanctuary(id, 'release', arrival - 1)).status, 409);
    assert.deepEqual(await listPetSanctuary(PLAYER), habitat);
    const commit = kv.compareSetMany!.bind(kv);
    let interrupted = false;
    context.mock.method(kv as { compareSetMany: typeof commit }, 'compareSetMany', async (ops: Parameters<typeof commit>[0]) => {
        if (!interrupted && ops.some(op => op.key === `save:${PLAYER}`)) {
            interrupted = true;
            throw new Error('interrupted release');
        }
        return commit(ops);
    });
    assert.equal((await toSanctuary(id, 'release', arrival)).status, 500);
    assert.ok(interrupted);
    assert.deepEqual(await kv.get(`save:${PLAYER}`), before);
    assert.deepEqual(await listPetSanctuary(PLAYER), habitat);
    const released = await toSanctuary(id, 'release', arrival);
    assert.equal(released.status, 200, JSON.stringify(released.body));
    assert.deepEqual(released.body.character.inventory, [item]);
    assert.equal((await listPetSanctuary(PLAYER)).total, 0);
    assert.equal((await toSanctuary(id, 'release', arrival)).status, 404);
    const saved = await kv.get<Record<string, any>>(`save:${PLAYER}`);
    assert.deepEqual(saved?.character.inventory, [item]);
    assert.equal(saved?._saveVersion, released.body._saveVersion);
});

test('a solo fight reserves only the selected fighter through its cost settlement', async () => {
    const fighter = equipped('standard-0');
    const resting = equipped('standard-1');
    await seed([fighter, resting]);
    const sessionId = 'companion-habitat';
    await kv.set(`battle-state:${PLAYER}`, { version: 1, kind: 'solo-pve', sessionId, expiresAt: Date.now() + 60_000 });
    await kv.set(`solo-pve:${sessionId}`, {
        runtime: 'solo-pve', schemaVersion: 1, sessionId, ownerSlug: PLAYER, version: 1,
        status: 'done', settlementState: 'pending', companionUsage: { petId: fighter.id, consumableId: 'consum-phantom-charm' },
    });
    assert.equal((await toSanctuary(String(fighter.id))).status, 409);
    assert.equal((await toSanctuary(String(resting.id))).status, 200);
    assert.deepEqual(await carriedIds(), [fighter.id]);
    const { listPetSanctuary } = await import('./_sanctuary.js');
    const { storedAt } = (await listPetSanctuary(PLAYER)).items[0];
    assert.equal((await toSanctuary(String(resting.id), 'to-roster', storedAt - 1)).status, 409);
    assert.deepEqual(await carriedIds(), [fighter.id]);
    assert.equal((await toSanctuary(String(resting.id), 'to-roster', storedAt)).status, 200);
});
