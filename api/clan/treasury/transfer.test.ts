import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDurableSettlement, settlementTransactionId } from '../../_durable-settlement.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'clan-transfer-handler-test-admin';
delete process.env.SESSION_SECRET;

type Handler = (req: never, res: never) => Promise<unknown>;
type ResponseOut = { statusCode: number; body: Record<string, unknown> | undefined };
let handler: Handler;
let kv: typeof import('../../_storage.js').kv;
const CLAN_KEY = 'save:clan-ashwind';
const RECIPIENT_KEY = 'save:recipient';

before(async () => {
    ({ kv } = await import('../../_storage.js'));
    handler = (await import('./transfer.js')).default as unknown as Handler;
});

beforeEach(async () => {
    await kv.set(CLAN_KEY, {
        founderName: 'Founder',
        members: [{ name: 'Founder', isFounder: true }, { name: 'Recipient' }],
        treasury: { ryo: 100 },
    });
    await kv.set(RECIPIENT_KEY, { _saveVersion: 1, character: { name: 'Recipient', clan: 'Ashwind', ryo: 10 } });
    for (const key of await kv.keys('economy-settlement:*')) await kv.del(key);
});

after(() => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SHINOBIX_QA_MEMORY_KV;
});

function fakeReq(body: Record<string, unknown>) {
    return { method: 'POST', body, headers: { 'x-admin-password': process.env.ADMIN_PASSWORD! }, socket: { remoteAddress: '127.0.0.1' } } as never;
}
function fakeRes() {
    const out: ResponseOut = { statusCode: 200, body: undefined };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}
async function post(body: Record<string, unknown>): Promise<ResponseOut> {
    const { res, out } = fakeRes();
    await handler(fakeReq(body), res);
    return out;
}

describe('clan treasury transfer settlement', () => {
    it('refuses a 1-unit Aura Stone gift and moves nothing (I-16)', { concurrency: false }, async () => {
        await kv.set(CLAN_KEY, {
            founderName: 'Founder',
            members: [{ name: 'Founder', isFounder: true }, { name: 'Recipient' }],
            treasury: { ryo: 100, auraStones: 5 },
        });
        await kv.set(RECIPIENT_KEY, { _saveVersion: 1, character: { name: 'Recipient', clan: 'Ashwind', ryo: 10, auraStones: 0 } });
        const refused = await post({ clanName: 'Ashwind', recipientName: 'Recipient', currency: 'auraStones', amount: 1, requestId: 'clan-transfer-one-as-01' });
        assert.equal(refused.statusCode, 400);
        assert.match(String(refused.body?.error), /^Gift at least 2 Aura Stones/);
        assert.equal((await kv.get<{ treasury?: { auraStones?: number } }>(CLAN_KEY))?.treasury?.auraStones, 5);
        assert.equal((await kv.get<{ character?: { auraStones?: number } }>(RECIPIENT_KEY))?.character?.auraStones, 0);
        // One ryo stays deliverable: the minimum covers only the laundering-capable rare currencies.
        assert.equal((await post({ clanName: 'Ashwind', recipientName: 'Recipient', currency: 'ryo', amount: 1, requestId: 'clan-transfer-one-ryo-01' })).statusCode, 200);
    });

    it('refuses a Mythic Seal gift and moves nothing (I-8)', { concurrency: false }, async () => {
        await kv.set(CLAN_KEY, {
            founderName: 'Founder',
            members: [{ name: 'Founder', isFounder: true }, { name: 'Recipient' }],
            treasury: { ryo: 100, mythicSeals: 12 },
        });
        await kv.set(RECIPIENT_KEY, { _saveVersion: 1, character: { name: 'Recipient', clan: 'Ashwind', ryo: 10, mythicSeals: 0 } });
        for (const amount of [1, 5, 50]) {
            const refused = await post({ clanName: 'Ashwind', recipientName: 'Recipient', currency: 'mythicSeals', amount, requestId: `clan-transfer-seal-${String(amount).padStart(4, '0')}` });
            assert.equal(refused.statusCode, 400, JSON.stringify(refused.body));
            assert.match(String(refused.body?.error), /Mythic Seals cannot be gifted/);
        }
        assert.equal((await kv.get<{ treasury?: { mythicSeals?: number } }>(CLAN_KEY))?.treasury?.mythicSeals, 12, 'the treasury keeps its seals');
        const recipient = await kv.get<{ _saveVersion?: number; character?: { mythicSeals?: number } }>(RECIPIENT_KEY);
        assert.equal(recipient?.character?.mythicSeals, 0);
        assert.equal(recipient?._saveVersion, 1, 'the recipient save was never written');
    });

    it('debits and credits exactly once on replay', { concurrency: false }, async () => {
        const body = { clanName: 'Ashwind', recipientName: 'Recipient', currency: 'ryo', amount: 25, requestId: 'clan-transfer-replay-01' };
        const first = await post(body);
        const replay = await post(body);
        assert.equal(first.statusCode, 200);
        assert.equal(replay.statusCode, 200);
        assert.equal((await kv.get<{ treasury?: { ryo?: number } }>(CLAN_KEY))?.treasury?.ryo, 75);
        const recipient = await kv.get<{ _saveVersion?: number; character?: { ryo?: number } }>(RECIPIENT_KEY);
                // Gift tax (api/_treasury-gift-tax.ts, 2026-08-17): the pool loses the
        // full 25, the recipient receives 22 and 3 is BURNED. 10 + 22 = 32.
        assert.equal(recipient?.character?.ryo, 32);
        // The burn is the POINT of this leg: the treasury lost 25 and the
        // recipient gained 22, so 3 ryo left the economy. Without it the
        // donate->gift round trip is a 0% laundering channel that undercuts the
        // taxed /api/player/trade.
        assert.equal(first.body?.burned, 3, 'the gift must report the burned amount');
        assert.equal(first.body?.amount, 22, 'the gift must report the CREDITED amount, not the raw one');
        // A caller's client adopts any top-level _saveVersion as its own save's
        // version, so the recipient's never goes back to anyone but the recipient.
        assert.equal('_saveVersion' in (first.body ?? {}), false, 'a fresh transfer must not echo the recipient version');
        assert.equal('_saveVersion' in (replay.body ?? {}), false, 'nor may the durable replay of its stored result');
        assert.ok(Number(recipient?._saveVersion) > 1, 'the recipient save was committed with a new version');

        assert.equal(first.body?.requestId, body.requestId);
        assert.equal(first.body?.recipientName, 'recipient');
        assert.equal(first.body?.replayed, false);
        assert.equal(replay.body?.requestId, body.requestId);
        assert.equal(replay.body?.replayed, true);
        const again = await post({ ...body, requestId: body.requestId + '-second' });
        assert.equal(again.statusCode, 200);
        assert.equal(again.body?.replayed, false);
        assert.equal(again.body?.amount, 22);
        assert.equal(again.body?.burned, 3);
        assert.equal((await kv.get<{ treasury: { ryo: number } }>(CLAN_KEY))?.treasury.ryo, 50);
        assert.equal((await kv.get<{ character: { ryo: number } }>(RECIPIENT_KEY))?.character.ryo, 54);
    });

    it('refuses absent or nonfinite amounts before changing either record', async () => {
        const before = await kv.get(CLAN_KEY);
        const recipient = await kv.get(RECIPIENT_KEY);
        for (const amount of [undefined, 'not an amount', Infinity]) {
            const result = await post({ clanName: 'Ashwind', recipientName: 'Recipient', currency: 'ryo', amount });
            assert.equal(result.statusCode, 400);
        }
        assert.deepEqual(await kv.get(CLAN_KEY), before);
        assert.deepEqual(await kv.get(RECIPIENT_KEY), recipient);
    });

    it('retries after recipient persistence fails without duplicating the debit', { concurrency: false }, async () => {
        const originalCompareSet = kv.compareSet.bind(kv);
        let failRecipient = true;
        kv.compareSet = async (key, expected, value, options) => {
            if (failRecipient && key === RECIPIENT_KEY) throw new Error('injected recipient write failure');
            return originalCompareSet(key, expected, value, options);
        };
        const body = { clanName: 'Ashwind', recipientName: 'Recipient', currency: 'ryo', amount: 25, requestId: 'clan-transfer-fault-01' };
        try {
            assert.equal((await post(body)).statusCode, 500);
            assert.equal((await kv.get<{ treasury?: { ryo?: number } }>(CLAN_KEY))?.treasury?.ryo, 75);
            assert.equal((await getDurableSettlement(
                settlementTransactionId('clan-treasury-transfer', 'clan-transfer-fault-01'),
                { kv },
            ))?.state, 'reconciliation-required');
            failRecipient = false;
            assert.equal((await post(body)).statusCode, 200);
        } finally {
            kv.compareSet = originalCompareSet;
        }
        assert.equal((await kv.get<{ treasury?: { ryo?: number } }>(CLAN_KEY))?.treasury?.ryo, 75);
        assert.equal((await kv.get<{ character?: { ryo?: number } }>(RECIPIENT_KEY))?.character?.ryo, 32);
    });

    it('recovers after the completion journal write fails without duplicating either side', { concurrency: false }, async () => {
        const originalSet = kv.set.bind(kv);
        let failCompletion = true;
        kv.set = async (key, value, options) => {
            if (failCompletion
                && key.startsWith('economy-settlement:')
                && !Array.isArray(value)
                && (value as { state?: string }).state === 'completed') {
                failCompletion = false;
                throw new Error('injected completion journal failure');
            }
            return originalSet(key, value, options);
        };
        const body = { clanName: 'Ashwind', recipientName: 'Recipient', currency: 'ryo', amount: 25, requestId: 'clan-transfer-completion-01' };
        try {
            assert.equal((await post(body)).statusCode, 500);
            assert.equal((await kv.get<{ treasury?: { ryo?: number } }>(CLAN_KEY))?.treasury?.ryo, 75);
            assert.equal((await kv.get<{ character?: { ryo?: number } }>(RECIPIENT_KEY))?.character?.ryo, 32);
            assert.equal((await post(body)).statusCode, 200);
        } finally {
            kv.set = originalSet;
        }
        assert.equal((await kv.get<{ treasury?: { ryo?: number } }>(CLAN_KEY))?.treasury?.ryo, 75);
        assert.equal((await kv.get<{ character?: { ryo?: number } }>(RECIPIENT_KEY))?.character?.ryo, 32);
    });

    it('leaves the item in the treasury when the recipient bag is full', { concurrency: false }, async () => {
        // The saga writes the source debit before creditRecipient runs, and a
        // throw after that write is unrecoverable — it marks the journal
        // reconciliation-required with no rollback. A capacity check placed in
        // creditRecipient therefore destroys the gift rather than delaying it,
        // so it lives in validateRecipient, which runs before the debit.
        await kv.set(CLAN_KEY, {
            founderName: 'Founder',
            members: [{ name: 'Founder', isFounder: true }, { name: 'Recipient' }],
            treasury: { ryo: 100, items: [{ itemId: 'rustfang-kunai', count: 1 }] },
        });
        await kv.set(RECIPIENT_KEY, {
            _saveVersion: 1,
            character: { name: 'Recipient', clan: 'Ashwind', ryo: 10, inventory: Array.from({ length: 500 }, (_, i) => `hunt-torn-hide-${i}`) },
        });

        const refused = await post({ clanName: 'Ashwind', recipientName: 'Recipient', itemId: 'rustfang-kunai' });
        assert.equal(refused.statusCode, 409);
        assert.match(String(refused.body?.error), /inventory is full/i);
        assert.match(String(refused.body?.error), /^Recipient/, 'names the blocked party, not the sender');

        assert.deepEqual(
            (await kv.get<{ treasury?: { items?: Array<{ itemId: string; count: number }> } }>(CLAN_KEY))?.treasury?.items,
            [{ itemId: 'rustfang-kunai', count: 1 }],
            'the gift must survive the refusal',
        );
        const bag = (await kv.get<{ character?: { inventory?: string[] } }>(RECIPIENT_KEY))?.character?.inventory ?? [];
        assert.equal(bag.length, 500);
        assert.equal(bag.includes('rustfang-kunai'), false);
    });

    it('delivers the same gift once the recipient makes room', { concurrency: false }, async () => {
        await kv.set(CLAN_KEY, {
            founderName: 'Founder',
            members: [{ name: 'Founder', isFounder: true }, { name: 'Recipient' }],
            treasury: { ryo: 100, items: [{ itemId: 'rustfang-kunai', count: 1 }] },
        });
        await kv.set(RECIPIENT_KEY, {
            _saveVersion: 1,
            character: { name: 'Recipient', clan: 'Ashwind', ryo: 10, inventory: Array.from({ length: 499 }, (_, i) => `hunt-torn-hide-${i}`) },
        });
        assert.equal((await post({ clanName: 'Ashwind', recipientName: 'Recipient', itemId: 'rustfang-kunai' })).statusCode, 200);
        assert.deepEqual((await kv.get<{ treasury?: { items?: unknown[] } }>(CLAN_KEY))?.treasury?.items, []);
        assert.equal(
            ((await kv.get<{ character?: { inventory?: string[] } }>(RECIPIENT_KEY))?.character?.inventory ?? []).includes('rustfang-kunai'),
            true,
        );
    });

    it('gives the recipient the definition of a gifted forged piece', { concurrency: false }, async () => {
        // The treasury holds only the id. Without the definition the recipient
        // sees a nameless piece they cannot equip or sell.
        const built = 'forged-epic-armor-0123456789abcdef0123456789abcdef', named = 'named-weapon-123456781234123412341234567890ab';
        const lost = 'forged-rare-weapon-ffffffffffffffffffffffffffffffff';
        for (const id of [built, named]) await kv.set(`forged-item:${id}`, { id, name: `Piece ${id.slice(0, 6)}`, slot: 'body' });
        await kv.set(CLAN_KEY, { founderName: 'Founder', members: [{ name: 'Founder', isFounder: true }, { name: 'Recipient' }], treasury: { ryo: 100, items: [built, named, lost].map(itemId => ({ itemId, count: 1 })) } });
        await kv.set(RECIPIENT_KEY, { _saveVersion: 1, creatorItems: [{ id: 'kept-item', name: 'Kept' }, { id: built, name: 'Stale copy' }], character: { name: 'Recipient', clan: 'Ashwind', ryo: 10, inventory: [] } });
        for (const itemId of [built, named, lost]) {
            const sent = await post({ clanName: 'Ashwind', recipientName: 'Recipient', itemId });
            assert.equal(sent.statusCode, 200, JSON.stringify(sent.body));
        }
        const saved = await kv.get<{ creatorItems?: Array<{ id: string; name: string }>; character?: { inventory?: string[] } }>(RECIPIENT_KEY);
        assert.deepEqual(saved?.character?.inventory, [built, named, lost], 'a piece with no registry copy still arrives');
        assert.deepEqual(saved?.creatorItems?.map(item => [item.id, item.name]), [['kept-item', 'Kept'], [built, 'Piece forged'], [named, 'Piece named-']]);
        assert.deepEqual((await kv.get<{ treasury?: { items?: unknown[] } }>(CLAN_KEY))?.treasury?.items, []);
    });
});
