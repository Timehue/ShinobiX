import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { GEAR_CRAFT_RYO, SUPPLY_CRAFT_RYO } from '../../shared/craft-fees.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'craft-forge-telemetry-isolated-test-secret';

/*
 * I-19 (2026-10 economy rebalance, PCG-8): the Crafter records the ryo fee it
 * burns and the Aura Dust / Bone Charms a currency recipe makes, once, after the
 * commit, from the committed character. A replayed requestId and a refused craft
 * record nothing. The profession mastery respec records its 50,000-ryo fee.
 */

type Json = Record<string, unknown>;
type LoggedTxn = { txnId: string; player: string; currency: string; delta: number; source: string };
type Handler = (req: never, res: never) => Promise<unknown>;
type Ingredient = { ids: readonly string[]; count: number };
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let drainBackgroundWork: typeof import('../_background-work.js').drainBackgroundWork;
let gearCraftIngredients: typeof import('../../shared/crafting-recipes.js').gearCraftIngredients;
let SUPPLY_CRAFT_RECIPES: typeof import('../../shared/crafting-recipes.js').SUPPLY_CRAFT_RECIPES;
let ITEM_CATALOG: typeof import('../pvp/_item-catalog.js').ITEM_CATALOG;
let forge: Handler;
let mastery: Handler;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ drainBackgroundWork } = await import('../_background-work.js'));
    ({ gearCraftIngredients, SUPPLY_CRAFT_RECIPES } = await import('../../shared/crafting-recipes.js'));
    ({ ITEM_CATALOG } = await import('../pvp/_item-catalog.js'));
    forge = (await import('./forge.js')).default as unknown as Handler;
    mastery = (await import('../profession/mastery.js')).default as unknown as Handler;
});

async function call(endpoint: Handler, player: string, body: Json) {
    const output = { status: 200, body: {} as Json };
    const res = { setHeader: () => res, status: (status: number) => { output.status = status; return res; },
        json: (value: Json) => { output.body = value; return res; }, end: () => res };
    await endpoint({ method: 'POST', body: { playerName: player, ...body },
        headers: { 'x-player-token': issuePlayerToken(player) }, socket: { remoteAddress: '203.0.113.151' } } as never, res as never);
    return output;
}

/** A save holding exactly the cheapest accepted id of each row, and the matching selection. */
async function seedFor(player: string, ingredients: readonly Ingredient[], character: Json) {
    const itemStacks = ingredients.map((row) => ({ itemId: row.ids[0], count: row.count }));
    const materials = ingredients.map((row) => ({ [row.ids[0]]: row.count }));
    await kv.set(`save:${player}`, { _saveVersion: 1, character: { name: player, level: 100, inventory: [], itemStacks, ...character } });
    return materials;
}

async function txns(player: string) {
    await drainBackgroundWork();
    return ((await kv.get<LoggedTxn[]>('econ:txns')) ?? [])
        .filter((txn) => txn.player === player)
        .map(({ txnId, currency, delta, source }) => ({ txnId, currency, delta, source }));
}

test('the fixed weapon recipes are retired: the Crafter refuses one and logs nothing', async () => {
    const player = 'crafttelemetry1';
    const weapon = Object.values(ITEM_CATALOG).find((item) => item.slot === 'hand' && item.rarity === 'rare'
        && item.weaponEp != null && !item.id.startsWith('named-') && gearCraftIngredients(item).length > 0)!;
    assert.ok(weapon, 'a rare weapon that used to have a recipe exists');
    const materials = await seedFor(player, gearCraftIngredients(weapon), { ryo: GEAR_CRAFT_RYO.rare + 400 });
    const stored = await kv.get(`save:${player}`);
    const refused = await call(forge, player, { requestId: 'craft-telemetry-0001', kind: 'weapon', recipeId: weapon.id, quantity: 1, materials });
    assert.notEqual(refused.status, 200);
    assert.deepEqual(await kv.get(`save:${player}`), stored, 'nothing is spent');
    assert.deepEqual(await txns(player), []);
});

test('a schematic build logs its ryo fee as a sink once; the replay returns the same piece and logs nothing', async () => {
    const player = 'crafttelemetry5';
    const { SCHEMATIC_BUILD_FEE, schematicIngredients } = await import('../../shared/schematic-recipes.js');
    const schematic = (await import('./schematic.js')).default as unknown as Handler;
    await seedFor(player, [...schematicIngredients('rare', 'weapon'), { ids: ['schematic-rare-weapon'], count: 1 }],
        { level: 30, ryo: SCHEMATIC_BUILD_FEE.rare + 400 });
    const body = { requestId: 'schematictelemetry0001', schematicId: 'schematic-rare-weapon' };
    const first = await call(schematic, player, body);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const character = first.body.character as Json;
    const item = first.body.item as Json;
    assert.equal(character.ryo, 400, 'the build fee comes off the balance');
    assert.deepEqual(character.itemStacks, [], 'the schematic and every material are spent');
    assert.deepEqual(character.inventory, [item.id]);
    assert.match(String(item.id), /^forged-rare-weapon-[0-9a-f]{32}$/);
    const saved = (await kv.get<Json>(`save:${player}`))!;
    assert.deepEqual((saved.creatorItems as Json[]).map((entry) => entry.id), [item.id], 'the definition is stored with the save');
    const replay = await call(schematic, player, body);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.replayed, true);
    assert.deepEqual(replay.body.item, item);
    assert.equal((replay.body.character as Json).ryo, 400);
    // A second build with nothing left is refused and spends nothing.
    const broke = await call(schematic, player, { requestId: 'schematictelemetry0002', schematicId: 'schematic-rare-weapon' });
    assert.equal(broke.status, 409);
    // Below the tier's level the build is refused even with everything in hand.
    const low = 'crafttelemetry6';
    await seedFor(low, [...schematicIngredients('rare', 'weapon'), { ids: ['schematic-rare-weapon'], count: 1 }], { level: 29, ryo: 1_000_000 });
    const gated = await call(schematic, low, { requestId: 'schematictelemetry0003', schematicId: 'schematic-rare-weapon' });
    assert.equal(gated.status, 409);
    assert.match(String(gated.body.error), /level 30/);
    assert.deepEqual(await txns(low), []);
    assert.deepEqual(await txns(player), [
        { txnId: `schematic:${player}:schematictelemetry0001:ryo`, currency: 'ryo', delta: -SCHEMATIC_BUILD_FEE.rare, source: 'craft.schematic' },
    ]);
});

test('a schematic build counts once toward Legacy crafts', async (t) => {
    process.env.ENABLE_LEGACY = '1';
    t.after(() => { delete process.env.ENABLE_LEGACY; });
    const player = 'crafttelemetry6';
    const { SCHEMATIC_BUILD_FEE, schematicIngredients } = await import('../../shared/schematic-recipes.js');
    const { getLegacyStats } = await import('../_legacy-track.js');
    const schematic = (await import('./schematic.js')).default as unknown as Handler;
    await seedFor(player, [...schematicIngredients('rare', 'weapon'), { ids: ['schematic-rare-weapon'], count: 1 }],
        { level: 30, ryo: SCHEMATIC_BUILD_FEE.rare });
    const before = Number((await getLegacyStats(player)).craftsCompleted) || 0;
    const body = { requestId: 'schematiclegacy000001', schematicId: 'schematic-rare-weapon' };
    assert.equal((await call(schematic, player, body)).status, 200);
    assert.equal((await call(schematic, player, body)).body.replayed, true);
    assert.equal((await getLegacyStats(player)).craftsCompleted, before + 1);
});

test('a currency recipe logs the Aura Dust or Bone Charms it makes, and the ryo fee it burns', async () => {
    const player = 'crafttelemetry2';
    const dust = SUPPLY_CRAFT_RECIPES['currency:aura-dust'];
    const materials = await seedFor(player, dust.ingredients, { ryo: 10_000, auraDust: 5 });
    const made = await call(forge, player, { requestId: 'craft-telemetry-0002', kind: 'supply', recipeId: 'currency:aura-dust', quantity: 1, materials });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.equal((made.body.character as Json).auraDust, 55);

    const charm = SUPPLY_CRAFT_RECIPES['currency:bone-charm'];
    const charmMaterials = charm.ingredients.map((row) => ({ [row.ids[0]]: row.count }));
    const record = (await kv.get<Json>(`save:${player}`))!;
    const character = record.character as Json;
    await kv.set(`save:${player}`, { ...record, character: { ...character, itemStacks: charm.ingredients.map((row) => ({ itemId: row.ids[0], count: row.count })) } });
    const charmed = await call(forge, player, { requestId: 'craft-telemetry-0003', kind: 'supply', recipeId: 'currency:bone-charm', quantity: 1, materials: charmMaterials });
    assert.equal(charmed.status, 200, JSON.stringify(charmed.body));
    const byId = (a: { txnId: string }, b: { txnId: string }) => a.txnId.localeCompare(b.txnId);
    assert.deepEqual((await txns(player)).sort(byId), [
        { txnId: `craft:${player}:craft-telemetry-0002:auraDust`, currency: 'auraDust', delta: 50, source: 'craft.currency' },
        { txnId: `craft:${player}:craft-telemetry-0002:ryo`, currency: 'ryo', delta: -SUPPLY_CRAFT_RYO['currency:aura-dust'], source: 'craft.fee' },
        { txnId: `craft:${player}:craft-telemetry-0003:boneCharms`, currency: 'boneCharms', delta: 1, source: 'craft.currency' },
        { txnId: `craft:${player}:craft-telemetry-0003:ryo`, currency: 'ryo', delta: -SUPPLY_CRAFT_RYO['currency:bone-charm'], source: 'craft.fee' },
    ]);
});

test('a refused craft logs nothing', async () => {
    const player = 'crafttelemetry3';
    await kv.set(`save:${player}`, { _saveVersion: 1, character: { name: player, level: 100, ryo: 0, inventory: [], itemStacks: [] } });
    const refused = await call(forge, player, { requestId: 'craft-telemetry-0004', kind: 'supply', recipeId: 'currency:aura-dust', quantity: 1, materials: [] });
    assert.equal(refused.status, 409);
    assert.deepEqual(await txns(player), []);
});

test('a mastery respec logs its 50,000-ryo fee as a sink', async () => {
    const player = 'respectelemetry1';
    await kv.set(`save:${player}`, { _saveVersion: 1, character: { name: player, level: 50, ryo: 60_000, profession: 'vanguard', professionXp: 40_000, masterySpec: { sealDailyCapFlat: 1 } } });
    const out = await call(mastery, player, { action: 'respec' });
    assert.equal(out.status, 200, JSON.stringify(out.body));
    assert.equal((out.body.character as Json).ryo, 10_000);
    const refused = await call(mastery, player, { action: 'respec' });
    assert.equal(refused.status, 409, 'a second respec is refused: nothing left to respec and no ryo for the fee');
    assert.deepEqual(await txns(player), [
        { txnId: `profession-respec:${player}:${out.body._saveVersion}`, currency: 'ryo', delta: -50_000, source: 'profession.respec' },
    ]);
});

test('replaying a relic forge with enough fragments for two spends only the original five', async () => {
    const player = 'relicretry';
    await seedFor(player, [], { itemStacks: [{ itemId: 'dungeon-legendary-fragment', count: 10 }] });
    const recipe = { requestId: 'relic-forge-retry-01', kind: 'relic', recipeId: 'dungeon-legendary-relic', quantity: 1 };
    const first = await call(forge, player, recipe);
    const replay = await call(forge, player, recipe);
    assert.equal(first.status, 200);
    assert.equal(replay.body.replayed, true);
    assert.equal(replay.body._saveVersion, first.body._saveVersion);
    assert.deepEqual((replay.body.character as Json).itemStacks, [
        { itemId: 'dungeon-legendary-fragment', count: 5 }, { itemId: 'dungeon-legendary-relic', count: 1 },
    ]);
});

test('each key payment and the elemental core keep their own receipt without crediting extra crafts', async () => {
    const key = (await import('../hollow-gate/forge-key.js')).default as unknown as Handler;
    const core = (await import('../weapon/forge-elemental-core.js')).default as unknown as Handler;
    const player = 'recoverforge';
    await seedFor(player, [], { hollowShards: 240, fateShards: 30, hollowGateAttunement: { 'key-forge': 1 },
        itemStacks: [{ itemId: 'dungeon-key', count: 10 }, { itemId: 'elemental-shard', count: 20 }] });
    const recipes = ['dungeonKeys', 'fateShards', 'hollowShards', 'core'];
    for (const [index, source] of recipes.entries()) {
        const endpoint = source === 'core' ? core : key;
        const body = { requestId: 'recover-forge-recipe-' + index, ...(source === 'core' ? {} : { source }) };
        const first = await call(endpoint, player, body);
        assert.equal(first.status, 200, JSON.stringify(first.body));
        const replay = await call(endpoint, player, body);
        assert.equal(replay.status, 200);
        assert.equal(replay.body.replayed, true);
        assert.equal(replay.body._saveVersion, index + 2);
        assert.deepEqual(replay.body.character, first.body.character);
        if (source === 'core') {
            assert.equal(replay.body.shardsSpent, 10);
            assert.equal(replay.body.coresForged, 1);
        }
    }
    const retry = { requestId: 'recover-forge-recipe-0' };
    assert.equal((await call(core, player, retry)).status, 409);
    assert.equal((await call(key, player, { ...retry, source: 'fateShards' })).status, 409);
    assert.equal((await call(core, player, { requestId: 'short' })).status, 400);
    const last = await call(key, player, { ...retry, source: 'dungeonKeys' });
    assert.equal(last.body._saveVersion, 5);
    const saved = last.body.character as Json;
    assert.equal(saved.fateShards, 15);
    assert.equal(saved.hollowShards, 120);
    assert.equal(saved.redeemedCrafts, undefined);
    const items = Object.fromEntries((saved.itemStacks as { itemId: string; count: number }[]).map(s => [s.itemId, s.count]));
    assert.deepEqual(items, { 'dungeon-key': 5, 'elemental-shard': 10, 'hollow-gate-key': 3, 'elemental-core': 1 });
    assert.equal((await txns(player)).filter(t => t.source === 'hollowgate.key-forge').length, 2);
    // Older clients omit a request id.
    assert.equal((await call(core, player, {})).status, 200);
    assert.equal((await call(key, player, { source: 'fateShards' })).status, 200);
});

test('a repeated attunement confirms the intended rank without a second save or currency sink', async () => {
    const buy = (await import('../hollow-gate/attune.js')).default as unknown as Handler;
    const player = 'rankretry';
    await seedFor(player, [], { hollowShards: 135 });
    const rank = { id: 'greedy-hands', intendedRank: 1 };
    const first = await call(buy, player, rank);
    assert.equal(first.status, 200);
    assert.equal(first.body.cost, 45);
    const retry = await call(buy, player, rank);
    assert.equal(retry.body.replayed, true);
    assert.equal(retry.body._saveVersion, first.body._saveVersion);
    assert.deepEqual(retry.body.character, first.body.character);
    assert.equal((await call(buy, player, { ...rank, intendedRank: 3 })).status, 409);
    const second = await call(buy, player, { ...rank, intendedRank: 2 });
    assert.equal(second.body.cost, 90);
    assert.equal((second.body.character as Json).hollowShards, 0);
    const late = await call(buy, player, rank);
    assert.equal(late.body.rank, 2);
    assert.equal(late.body.cost, 0);
    assert.equal(late.body._saveVersion, second.body._saveVersion);
    assert.deepEqual((await txns(player)).map(t => t.delta).sort((a, b) => a - b), [-90, -45]);
});
