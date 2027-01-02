import test from "node:test";
import assert from "node:assert/strict";
import { PLAY_GAMES_REWARD_PRODUCTS } from "../../../shared/play-games-rewards";
import { claimPlayRewardPurchase, describePlayRewardBundle, playRewardLabelForProduct } from "./google-play-games";

test("every server Play reward product is claimable from the app with the same label", () => {
    for (const product of PLAY_GAMES_REWARD_PRODUCTS) {
        assert.equal(playRewardLabelForProduct(product.productId), product.label, product.productId);
    }
});

test("the pre-registration box describes every part of its payout", () => {
    assert.equal(
        describePlayRewardBundle({ ryo: 10_000, fateShards: 50, boneCharms: 10, supporterDays: 14 }),
        `${(10_000).toLocaleString()} Ryo, 50 Fate Shards, 10 Bone Charms and 14 days of Shinobi Supporter`,
    );
    assert.equal(describePlayRewardBundle({ ryo: 0, fateShards: 5, boneCharms: 0, supporterDays: 0 }), "5 Fate Shards");
});

test("a Play claim sends the account and receipt only and accepts each complete offer or replay", async (t) => {
    const playerName = "Rowan";
    const purchaseToken = "local-test-receipt-only";
    let response: unknown;
    const requests = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        assert.equal(url, "/api/play/reward-claim");
        assert.equal(init.credentials, "include");
        assert.equal(init.method, "POST");
        const payload = JSON.parse(String(init.body));
        assert.deepEqual(payload, { playerName, purchaseToken, productId: payload.productId });
        return Response.json(response);
    });
    for (const product of PLAY_GAMES_REWARD_PRODUCTS) {
        const purchase = { productId: product.productId, purchaseToken };
        const reward = product.kind === "title" ? { title: product.title }
            : product.kind === "ryo" ? { ryo: product.amount } : { bundle: product.contents };
        for (const alreadyOwned of [false, true]) {
            const receipt = {
                ok: true, character: { name: playerName }, saveVersion: 23, rewardLabel: product.label,
                ...reward, granted: !alreadyOwned, alreadyOwned, acknowledged: alreadyOwned,
            };
            response = receipt;
            assert.deepEqual(await claimPlayRewardPurchase(playerName, purchase), receipt);
            response = { ...receipt, title: null, bundle: {}, ryo: 1 };
            await assert.rejects(claimPlayRewardPurchase(playerName, purchase), /could not confirm/);
        }
    }
    const calls = requests.mock.callCount();
    for (const productId of ["constructor", "toString", "invalid"]) {
        assert.equal(playRewardLabelForProduct(productId), null);
        await assert.rejects(claimPlayRewardPurchase(playerName, { purchaseToken, productId }), /not supported/);
    }
    assert.equal(requests.mock.callCount(), calls);
});

test("an interrupted or wrong-account success cannot refresh the wallet", async (t) => {
    const purchase = { productId: "sj_reward_ryo_cache_small", purchaseToken: "local-test-receipt-only" };
    const receipt = {
        ok: true, rewardLabel: playRewardLabelForProduct(purchase.productId), character: { name: "Rowan" },
        granted: true, alreadyOwned: false, acknowledged: true, ryo: 100, saveVersion: 1,
    };
    let reply: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(reply));
    for (const patch of [
        { character: { name: "Kestrel" } }, { saveVersion: 1.25 }, { saveVersion: -1 }, { saveVersion: null },
        { acknowledged: undefined }, { granted: "yes" }, { alreadyOwned: undefined }, { rewardLabel: "Unrelated" },
        { ryo: undefined }, { ryo: 200 }, { title: "Other" },
    ]) {
        reply = { ...receipt, ...patch };
        await assert.rejects(claimPlayRewardPurchase("Rowan", purchase), /could not confirm/);
    }
    reply = null;
    await assert.rejects(claimPlayRewardPurchase("Rowan", purchase), /Could not claim/);
});
