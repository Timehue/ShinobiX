import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchShardPrices, openShardCheckout, refreshPurchasedSave } from "./shard-store";

const pack = "shards-35";
const basket = { ok: true, packageId: pack, checkoutUrl: "https://payments.invalid/basket" };
const tab = () => ({
    location: { href: "about:blank" }, closed: false,
    close() { this.closed = true; },
});

test("a blocked or closed checkout does not start a basket", async t => {
    const send = t.mock.method(globalThis, "fetch", async () => Response.json(basket));
    assert.equal((await openShardCheckout(pack, null)).ok, false);
    const popup = tab();
    popup.close();
    assert.equal((await openShardCheckout(pack, popup as unknown as Window)).ok, false);
    assert.equal(send.mock.callCount(), 0);
});

test("checkout requires the selected package and an HTTPS destination in a live window", async t => {
    let response: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(response));
    for (response of [
        null, { ...basket, ok: "yes" }, { ...basket, packageId: "shards-155" },
        { ...basket, checkoutUrl: {} }, { ...basket, checkoutUrl: "about:blank" },
    ]) {
        const popup = tab();
        assert.equal((await openShardCheckout(pack, popup as unknown as Window)).ok, false);
        assert.equal(popup.closed, true);
        assert.equal(popup.location.href, "about:blank");
    }
    response = basket;
    const popup = tab();
    assert.equal((await openShardCheckout(pack, popup as unknown as Window)).ok, true);
    assert.equal(popup.location.href, basket.checkoutUrl);
    assert.equal(popup.closed, false);
});

test("an abandoned checkout cannot report a successful redirect", async t => {
    const popup = tab();
    t.mock.method(globalThis, "fetch", async () => {
        popup.close();
        return Response.json(basket);
    });
    assert.equal((await openShardCheckout(pack, popup as unknown as Window)).ok, false);
    assert.equal(popup.location.href, "about:blank");
});

test("a balance refresh requires the current player and a valid versioned balance", async t => {
    const character = { name: "Vale", level: 26, fateShards: 35 };
    let data: unknown;
    t.mock.method(globalThis, "fetch", async (url: string) => {
        assert.equal(url, "/api/save/vale");
        return Response.json(data);
    });
    for (data of [
        { character }, { character, _saveVersion: 0 }, { character, _saveVersion: "8" },
        ...[{ name: "Birch" }, { fateShards: -1 }, { fateShards: "35" }, { fateShards: 0.5 }]
            .map(fields => ({ character: { ...character, ...fields }, _saveVersion: 8 })),
    ]) assert.equal(await refreshPurchasedSave("vale"), null);
    data = { character, _saveVersion: 8 };
    assert.deepEqual(await refreshPurchasedSave("vale"), { character, version: 8 });
});

test("a partial price list retains only valid offers and ignores error replies", async t => {
    const good = { packageId: pack, amount: 4.95, currency: "EUR" };
    let status = 200;
    t.mock.method(globalThis, "fetch", async () => Response.json({ prices: [
        null, good, { ...good, currency: "?" }, { ...good, amount: "4.95" },
        { ...good, amount: -1 }, { amount: 2, currency: "USD" },
    ] }, { status }));
    assert.deepEqual(await fetchShardPrices(), [good]);
    status = 503;
    assert.deepEqual(await fetchShardPrices(), []);
});
