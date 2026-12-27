import { strict as assert } from 'node:assert';
import { it } from 'node:test';
import { purchaseCatalogItem } from '../../../../api/shop/_purchase';
import { captureWildPet } from '../../lib/wild-binding-api';
import type { Character } from '../../types/character';
import { journeySealCount, journeySupplies, journeyTreat, treatXp } from './journey-supplies';
import type { Pet } from '../../types/pet';
import { PET_FOOD_DAILY_XP } from '../../../../shared/pet-food';

const worn = 'beast-seal-worn';
const reinforced = 'beast-seal-reinforced';
const traveler = (overrides = {}) => ({
    name: 'Fenwick', level: 50, ryo: 40_000, inventory: [], itemStacks: [], ...overrides,
} as unknown as Character);

it('distinguishes a declined seal from a missing receipt without spending another seal', async (t) => {
    const requests: unknown[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
        assert.ok(options.signal);
        requests.push(JSON.parse(String(options.body)));
        if (requests.length === 1) throw new TypeError('Connection lost');
        if (requests.length === 2) return new Response('No response', {status: 502});
        if (requests.length === 3) return Response.json({error: 'Unavailable'}, {status: 503});
        return Response.json({error: 'No seal left'}, {status: 409});
    });
    for (const uncertain of [true, true, true, false]) {
        const result = await captureWildPet('Fenwick', 'road-crossing', worn, 'same-attempt');
        assert.ok('error' in result);
        assert.equal(result.uncertain, uncertain);
    }
    assert.deepEqual(requests, Array(4).fill({
        playerName: 'Fenwick', token: 'road-crossing', action: 'capture', sealId: worn, attemptId: 'same-attempt',
    }));
});

it('limits real-world feeding to available food XP and resets at the same UTC boundary as the pet service', () => {
    const now = Date.UTC(2026, 10, 6, 22);
    const pet = { level: 12, maxLevel: 100, foodXpDay: Math.floor(now / 86400000),
        foodXpUsed: PET_FOOD_DAILY_XP - treatXp } as Pet;
    const last = journeyTreat(pet, now);
    assert.equal(last.remaining, treatXp);
    assert.equal(last.reason, '');
    pet.foodXpUsed = PET_FOOD_DAILY_XP;
    assert.match(journeyTreat(pet, last.resetsAt - 1).reason, /midnight UTC/);
    assert.equal(journeyTreat(pet, last.resetsAt).remaining, PET_FOOD_DAILY_XP);
    assert.equal(journeyTreat({...pet, level:pet.maxLevel}, last.resetsAt).reason, 'At max level');
});

it('counts all carried Beast Seals across loose and stacked inventory, ignoring shrine progress and food', () => {
    assert.equal(journeySealCount(traveler({
        inventory: [worn, 'pet-treat', worn],
        itemStacks: [{ itemId: reinforced, count: 4 }, { itemId: 'beast-seal-tempered', count: 3 },
            { itemId: 'beast-seal-ancient', count: 1 }, { itemId: 'beast-seal-master', count: 2 }],
    })), 12);
});

it('offers only ryo supplies and quotes the same line, wallet and limits that the server settles', () => {
    for (const shop of [0, 10, 35]) {
        const player = traveler({ villageUpgrades: { shop } });
        const stock = journeySupplies(player).items.filter(row => row.stocked);
        assert.deepEqual(stock.map(row => row.item.id), [worn, reinforced, 'pet-treat', 'potion-rejuvenation']);
        for (const row of stock) {
            const purchase = purchaseCatalogItem({ ...player }, row.item.id, row.maximum);
            assert.ok(purchase.ok, row.item.id);
            assert.ok(row.maximum > 0);
            assert.equal(purchase.item.currency, 'ryo');
            assert.equal(purchase.item.qty, row.maximum);
            assert.equal(purchase.item.unitCost, row.unit);
            assert.equal(purchase.character.ryo, player.ryo - row.unit * row.maximum);
            assert.ok(row.item.image);
        }
    }
});

it('respects a nearly full bag, the last affordable seal and the level gate', () => {
    const carry = (n: number, ryo = 10_000) => journeySupplies(traveler({
        ryo, inventory: [worn], itemStacks: [{ itemId: worn, count: n }],
    })).items[0];
    const price = carry(0).unit;
    assert.equal(carry(97).maximum, 1);
    assert.equal(carry(98).maximum, 0);
    assert.equal(carry(98).reason, 'Bag full');
    assert.equal(carry(0, price - .1).reason, 'Not enough ryo');
    assert.equal(carry(0, price).maximum, 1);
    assert.equal(journeySupplies(traveler({ level: 1 })).items.at(-1)?.maximum, 0);
    for (const row of journeySupplies(traveler()).items.filter(line => !line.stocked)) {
        assert.equal(row.maximum, 0);
    }
});
