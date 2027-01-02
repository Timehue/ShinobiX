import test from "node:test";
import assert from "node:assert/strict";
import { pendingTreasuryGifts, postTreasuryGift, type TreasuryOwner } from "./treasury-gifts";

type Body = Record<string, unknown>;
const owner: TreasuryOwner = { kind: "village", name: "Juniper Village", player: "Reed" };
const gift = { recipientName: "Dawn", currency: "ryo", amount: 25 };
const receipt = (body: Body, patch: Body = {}) => Response.json({
    ok: true, requestId: body.requestId, recipientName: "dawn", currency: "ryo", amount: 22, burned: 3, replayed: false, ...patch,
});

test("a retry keeps its ID while another confirmed gift uses a new one", async t => {
    const sent: Body[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        sent.push(body);
        if (sent.length === 1) throw new Error("Interrupted");
        return receipt(body, { replayed: sent.length === 2 });
    });
    await assert.rejects(postTreasuryGift(owner, gift), /unconfirmed/);
    const [order] = pendingTreasuryGifts(owner);
    assert.equal(order.requestId, sent[0].requestId);
    assert.deepEqual(pendingTreasuryGifts({ ...owner, player: "Dawn" }), []);
    assert.deepEqual(pendingTreasuryGifts({ ...owner, name: "Stone" }), []);
    assert.deepEqual(pendingTreasuryGifts({ ...owner, kind: "clan" }), []);
    await assert.rejects(postTreasuryGift(owner, gift), /pending/);
    await assert.rejects(postTreasuryGift(owner, gift, "old-id"), /no longer pending/);
    assert.equal(sent.length, 1);
    assert.equal((await postTreasuryGift(owner, order.gift, order.requestId)).replayed, true);
    assert.deepEqual(pendingTreasuryGifts(owner), []);
    await assert.rejects(postTreasuryGift(owner, gift, order.requestId), /no longer pending/);
    assert.equal((await postTreasuryGift(owner, gift)).amount, 22);
    assert.equal(sent[0].requestId, sent[1].requestId);
    assert.notEqual(sent[1].requestId, sent[2].requestId);
    assert.equal(sent[1].village, owner.name);
});

test("partial, unrelated, unbalanced and busy replies leave a pending transfer", async t => {
    const clan = { ...owner, kind: "clan" as const };
    let next: (body: Body) => Response = () => Response.json({});
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => next(JSON.parse(String(init.body))));
    await assert.rejects(postTreasuryGift(clan, gift), /unconfirmed/);
    const [order] = pendingTreasuryGifts(clan);
    const retry = () => postTreasuryGift(clan, order.gift, order.requestId);
    for (const patch of [{ ok: false }, { recipientName: "reed" }, { currency: "auraStones" }, { requestId: "wrong" },
        { replayed: null }, { amount: 25 }, { amount: -1, burned: 26 }, { burned: undefined }]) {
        next = body => receipt(body, patch);
        await assert.rejects(retry(), /unconfirmed/);
    }
    for (const status of [401, 429, 503, 409]) {
        next = () => Response.json({ error: "busy", reconcile: true }, { status });
        await assert.rejects(retry(), /busy/);
        assert.deepEqual(pendingTreasuryGifts(clan), [order]);
    }
    next = () => Response.json({ error: "denied" }, { status: 403 });
    await assert.rejects(retry(), /denied/);
    assert.deepEqual(pendingTreasuryGifts(clan), []);
});

test("a self gift needs the right item, character and save version", async t => {
    const clan = { kind: "clan" as const, player: "Reed", name: "Birch" };
    const gear = { recipientName: "REED", itemId: "blade" };
    let patch: Body = { itemId: "coat" };
    let sent: Body = {};
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        sent = JSON.parse(String(init.body));
        return Response.json({ ok: true, requestId: sent.requestId, recipientName: "reed", itemId: gear.itemId,
            character: { name: "Reed" }, _saveVersion: 13, replayed: true, ...patch });
    });
    await assert.rejects(postTreasuryGift(clan, gear), /unconfirmed/);
    const [order] = pendingTreasuryGifts(clan);
    for (patch of [{ item: { id: "coat" } }, { character: { name: "Another" } }, { _saveVersion: 0 }]) {
        await assert.rejects(postTreasuryGift(clan, order.gift, order.requestId), /unconfirmed/);
    }
    patch = { item: { id: gear.itemId } };
    const saved = await postTreasuryGift(clan, order.gift, order.requestId);
    assert.equal(sent.clanName, "Birch");
    assert.equal(sent.requestId, order.requestId);
    assert.equal(saved.item?.id, gear.itemId);
    assert.equal(saved.character?.name, "Reed");
    assert.equal(saved._saveVersion, 13);
    assert.deepEqual(pendingTreasuryGifts(clan), []);
});

test("a gift to a name with a space is confirmed by the recipient's account slug", async t => {
    const spaced = { recipientName: "Dark Wolf", currency: "ryo", amount: 25 };
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) =>
        receipt(JSON.parse(String(init.body)), { recipientName: "darkwolf" }));
    assert.equal((await postTreasuryGift(owner, spaced)).amount, 22);
    assert.deepEqual(pendingTreasuryGifts(owner), []);
});