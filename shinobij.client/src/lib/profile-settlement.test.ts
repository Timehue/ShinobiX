import assert from "node:assert/strict";
import test from "node:test";
import { settleProfileAction, type ProfileSettlementAction } from "./profile-settlement";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action";
import { baseStats } from "./stats";

const choices: Array<[ProfileSettlementAction, number, Record<string, unknown>]> = [
    [{ type: "purchase-title", title: " Stone Traveler " }, 10, { customTitle: "Stone Traveler" }],
    [{ type: "purchase-title-style", styleId: "frost" }, 40, { customTitleStyle: "frost" }],
    [{ type: "purchase-title-icon", icon: "⭐" }, 25, { customTitleIcon: "⭐" }],
    [{ type: "respec-stats" }, 50, { stats: baseStats(), unspentStats: 24 }],
];

for (const [action, cost, selection] of choices) {
    test(`Profile confirms only the selected ${action.type} and its matching save`, async (t) => {
        const playerName = "Rowan";
        const character = { name: playerName, fateShards: 0, ...selection };
        const receipt = { ok: true, changed: true, cost, character, action: action.type, _saveVersion: 4 };
        let reply: unknown = receipt;
        let posted: unknown;
        t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
            posted = [url, init.method, JSON.parse(String(init.body))];
            return Response.json(reply);
        });
        const submit = () => settleProfileAction(playerName, action);
        assert.deepEqual(await submit(), { ok: true, changed: true, cost, character, _saveVersion: 4 });
        assert.deepEqual(posted, ["/api/profile/settle", "POST", { playerName, action }]);
        for (const patch of [
            { ok: 1 }, { cost: cost + 1 }, { cost: 0 }, { cost: String(cost) }, { changed: false },
            { action: "other" }, { _saveVersion: undefined }, { _saveVersion: -1 }, { _saveVersion: 2.3 },
            { character: { ...character, name: "Sage" } }, { character: { ...character, fateShards: -1 } },
            { character: { name: playerName, fateShards: 0, stats: { ...baseStats(), speed: 11 }, unspentStats: 24 } },
        ]) {
            reply = { ...receipt, ...patch };
            assert.deepEqual(await submit(), { ok: false, error: AMBIGUOUS_ACTION_MESSAGE }, JSON.stringify(patch));
        }
        reply = { ...receipt, changed: false, cost: 0 };
        assert.equal((await submit()).ok, action.type !== "respec-stats");
    });
}

test("an unconfirmed profile charge has recovery advice, and a confirmed refusal has its own explanation", async (t) => {
    const action = choices[0][0];
    const replies = [
        Response.json({ error: "You need 10 Fate Shards." }, { status: 409 }),
        new Response("{"), Response.json(null), Response.json({ ok: true }),
    ];
    t.mock.method(globalThis, "fetch", async () => {
        if (!replies.length) throw new Error("Disconnected");
        return replies.shift()!;
    });
    const submit = () => settleProfileAction("Rowan", action);
    assert.deepEqual(await submit(), { ok: false, error: "You need 10 Fate Shards." });
    for (let index = 0; index < 4; index++) {
        assert.deepEqual(await submit(), { ok: false, error: AMBIGUOUS_ACTION_MESSAGE });
    }
});
