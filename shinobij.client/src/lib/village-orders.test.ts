import assert from "node:assert/strict";
import { test } from "node:test";
import { makeNoticePost } from "./clan-notices";
import { confirmedVillageOrders, orderForRetry } from "./village-orders";

const draft = makeNoticePost("order", "Watch", "Watch the pass", "Maple", "Kage", true, 3);
const other = { ...draft, id: "order-other" };

test("an unchanged retry keeps its order identity and an edited draft gets a new one", () => {
    assert.equal(orderForRetry(null, draft), draft);
    assert.equal(orderForRetry(draft, other), draft);
    for (const change of [{ title: "Rush" }, { body: "Return" }, { type: "raid" as const }, { author: "Reed" }, { sector: 4 }]) {
        const edit = { ...other, ...change };
        assert.equal(orderForRetry(draft, edit), edit);
    }
});

test("orders require a confirmed board and the requested edit before changing the displayed list", () => {
    const rows = [draft, other];
    const board = { ok: true, noticePosts: rows };
    for (const broken of [null, { ...board, ok: false }, { ...board, noticePosts: [null] }, { ...board, noticePosts: [draft, draft] },
        { ...board, noticePosts: [other] }, { ...board, noticePosts: [{ ...draft, author: "Reed" }] }]) {
        assert.equal(confirmedVillageOrders("post", draft, broken), null);
    }
    assert.deepEqual(confirmedVillageOrders("post", draft, { ...board, unchanged: true }), rows);
    assert.deepEqual(confirmedVillageOrders("pin", { id: draft.id, pinned: true }, board), rows);
    assert.equal(confirmedVillageOrders("pin", { id: draft.id, pinned: false }, board), null);
    assert.equal(confirmedVillageOrders("delete", draft, board), null);
    assert.deepEqual(confirmedVillageOrders("delete", draft, { ok: true, noticePosts: [other] }), [other]);
});