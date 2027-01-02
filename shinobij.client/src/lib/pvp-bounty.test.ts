import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contractHunterIdFor } from "../../../shared/contract-hunter";
import { claimBountyOnWin, fetchBountyBoard, fetchBountyReceipt, pendingBountyPlacements, placeBounty, startBountyHunter } from "./pvp-bounty";

function response(status: number, body: Record<string, unknown>): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

describe("PvP bounty completion callback", () => {
    it("treats a legacy shared-connection 403 as a successful no-payout result", async () => {
        const result = await claimBountyOnWin(
            "Rill",
            "pvp-rill-dopey-shared-connection",
            undefined,
            async () => response(403, {
                error: "Bounty not paid: you and that player share a connection.",
            }),
        );

        assert.equal(result, null);
    });

    it("keeps unrelated authorization failures retryable", async () => {
        await assert.rejects(
            claimBountyOnWin(
                "Rill",
                "pvp-wrong-winner",
                undefined,
                async () => response(403, {
                    error: "Only the winner of that battle can claim its bounty.",
                }),
            ),
            /Only the winner of that battle can claim its bounty/,
        );
    });

    it("accepts the current server's explicit shared-connection no-payout response", async () => {
        const result = await claimBountyOnWin(
            "Rill",
            "pvp-rill-dopey-current-server",
            undefined,
            async () => response(200, {
                ok: true,
                amount: 0,
                voided: "shared-connection",
            }),
        );

        assert.equal(result, null);
    });
});

/*
 * A 409 after the sealed recovery window is a final no-payout answer about an
 * optional bounty. It must not re-trap the winner's durable PvP completion.
 * This call is the first remote step of App.handlePvpWin, so throwing here
 * previously kept the rest of battle completion pending.
 */
describe("PvP bounty claims that outlived their window", () => {
    it("settles a battle that is past the bounty recovery window", async () => {
        const result = await claimBountyOnWin(
            "Rill",
            "pvp-too-old-for-a-bounty",
            undefined,
            async () => response(409, { error: "That battle is too old to claim a bounty." }),
        );

        assert.equal(result, null);
    });

    it("settles a battle whose session and sealed snapshot have both expired", async () => {
        const result = await claimBountyOnWin(
            "Rill",
            "pvp-session-long-gone",
            undefined,
            async () => response(404, { error: "Battle session not found or expired." }),
        );

        assert.equal(result, null);
    });

    it("still rejects a throttle, an expired login and a server fault", async () => {
        for (const status of [429, 401, 500]) {
            await assert.rejects(
                claimBountyOnWin(
                    "Rill",
                    "pvp-retryable",
                    undefined,
                    async () => response(status, { error: `transient ${status}` }),
                ),
                new RegExp(`transient ${status}`),
                `HTTP ${status} can still succeed on the Retry the result screen offers`,
            );
        }
    });
});

describe("confirmed PvP bounty receipts", () => {
    const paid = { ok: true, amount: 400, target: "Sumire", balances: { ryo: 512 } };
    it("keeps a damaged claim pending until a replay returns a confirmed result", async () => {
        const claim = (reply: Response) => claimBountyOnWin("Rill", "bounty-one", undefined, async () => reply);
        for (const reply of [
            new Response("{"), new Response("null"), response(200, {}), response(200, { ok: false, amount: 0 }),
            response(200, { ...paid, amount: -10 }), response(200, { ...paid, amount: "400" }),
            response(200, { ...paid, balances: {} }), response(200, { ...paid, balances: { ryo: -1 } }),
            response(200, { ...paid, amount: 0.5 }), response(200, { ...paid, target: {} }),
        ]) await assert.rejects(claim(reply), /bounty/i);
        assert.deepEqual(await claim(response(200, { ...paid, alreadyClaimed: true })), {
            amount: 400, target: "Sumire", balances: { ryo: 512 },
        });
        assert.equal(await claim(response(200, { ok: true, amount: 0, alreadyClaimed: true })), null);
    });

    it("shows only paid receipts in the finished battle and never requests a new payout", async t => {
        let reply: Record<string, unknown> = paid;
        const actions: unknown[] = [];
        t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
            actions.push(JSON.parse(String(init.body)));
            return response(200, reply);
        });
        const read = () => fetchBountyReceipt("Rill", "bounty-one");
        assert.deepEqual(await read(), { amount: 400, target: "Sumire" });
        for (const fields of [{ amount: -1 }, { amount: 0 }, { amount: 1.5 }, { amount: "400" },
            { target: {} }, { target: " " }, { ok: false }]) {
            reply = { ...paid, ...fields };
            assert.equal(await read(), null);
        }
        for (const action of actions) assert.deepEqual(action, { action: "receipt", playerName: "Rill", battleId: "bounty-one" });
    });
});

describe("Bounty board and contract hunters", () => {
    const head = { target: "Aster Rain", amount: 3000, updatedAt: 5 };
    const hunterId = contractHunterIdFor(head.target, head);

    it("distinguishes an empty board from a failed poll", async t => {
        let result: unknown;
        t.mock.method(globalThis, "fetch", async () => Response.json(result));
        for (result of [null, {}, { ok: false, bounties: [] }, { bounties: [null] }, { bounties: [{ ...head, target: "" }] },
            { bounties: [{ ...head, expiresAt: "expired" }] }, { bounties: [{ ...head, expiresAt: 0 }] }]) {
            assert.equal(await fetchBountyBoard(), null);
        }
        result = { bounties: [] };
        assert.deepEqual(await fetchBountyBoard(), []);
        result = { bounties: [head] };
        assert.deepEqual(await fetchBountyBoard(), [head]);
    });

    it("admits a hunter only for the confirmed head and reports the three real refusals", async t => {
        let result: unknown;
        let status = 200;
        t.mock.method(globalThis, "fetch", async () => Response.json(result, { status }));
        const check = () => startBountyHunter(head.target, hunterId);
        const newer = { ...head, updatedAt: 6 };
        for (result of [
            null, { ok: true }, { reason: "no-bounty" }, { ok: "true", bounty: head },
            { ok: true, error: "failed", bounty: head }, { ok: true, bounty: newer },
            { ok: true, bounty: { ...head, amount: 0 } }, { ok: true, bounty: { ...head, target: "Aster-Rain" } },
            { ok: false, reason: "stale-hunter", bounty: head }, { ok: false, reason: "cooldown", cooldownUntil: "99" },
        ]) {
            const refused = await check();
            assert.equal(refused.ok, false);
            assert.ok(!("reason" in refused));
        }
        result = { ok: false, reason: "no-bounty" };
        status = 503;
        assert.ok(!("reason" in await check()));
        status = 200;
        for (result of [
            { ok: false, reason: "no-bounty" }, { ok: false, reason: "stale-hunter", bounty: newer },
            { ok: false, reason: "cooldown", cooldownUntil: 99 }, { ok: true, bounty: head },
        ]) assert.deepEqual(await check(), result);
    });

    it("keeps one stake through mismatched acknowledgements even after the head leaves the board", async t => {
        const player = "Amber Stone";
        const ids: string[] = [];
        const faults = [{ requestId: "another" }, { playerName: "other" }, { stake: 2000 }, { error: "interrupted" }];
        t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
            const { requestId } = JSON.parse(String(init.body));
            ids.push(requestId);
            return Response.json({ ok: true, requestId, playerName: "amberstone", stake: 3000,
                balances: { ryo: 0 }, _saveVersion: 2, bounties: [], ...faults.shift() });
        });
        const send = () => placeBounty(player, head.target, 3000);
        for (let i = 0; i < 4; i++) {
            assert.equal((await send()).ok, false);
            assert.deepEqual(pendingBountyPlacements(player), [{ requestId: ids[0], target: "aster rain", stake: 3000 }]);
            assert.deepEqual(pendingBountyPlacements("Other"), []);
        }
        assert.equal((await send()).ok, true);
        assert.equal(new Set(ids).size, 1);
        assert.deepEqual(pendingBountyPlacements(player), []);
    });
});
