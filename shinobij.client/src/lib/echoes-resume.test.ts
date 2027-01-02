import assert from "node:assert/strict";
import { test } from "node:test";
import { readEchoesLinks, updateEchoesLinks } from "./echoes-resume";

function memory() {
    const data = new Map<string, string>();
    return {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
        removeItem: (key: string) => { data.delete(key); },
    };
}
const one = "echoes-1-tovin";
const two = "echoes-2-vetta";

test("floor links are scoped to the character and a result only clears that floor", () => {
    const store = memory();
    const before = updateEchoesLinks("Rill", {}, one, "table1", store);
    const after = updateEchoesLinks("Rill", before, two, "table2", store);
    assert.deepEqual(before, { [one]: "table1" });
    assert.deepEqual(readEchoesLinks(" RILL ", store), after);
    assert.deepEqual(readEchoesLinks("Lark", store), {});
    updateEchoesLinks("Lark", {}, one, "other", store);
    updateEchoesLinks("Rill", after, one, null, store);
    assert.deepEqual(readEchoesLinks("Rill", store), { [two]: "table2" });
    assert.deepEqual(readEchoesLinks("Lark", store), { [one]: "other" });
});

test("the old single link stays until its own table is resumed or replaced", () => {
    const store = memory();
    const key = "echoesAiMatch.v1";
    store.setItem(key, JSON.stringify({ encounterId: one, matchId: "first" }));
    const links = updateEchoesLinks("Rill", readEchoesLinks("Rill", store), two, "second", store);
    assert.deepEqual(readEchoesLinks("Rill", store), { [one]: "first", [two]: "second" });
    updateEchoesLinks("Rill", links, one, "first", store);
    assert.equal(store.getItem(key), null);
    assert.deepEqual(readEchoesLinks("Lark", store), {});
    for (const raw of ["{", "3", '{"matchId":" ","encounterId":"echoes-1-tovin"}', '{"matchId":"lost","encounterId":"unknown"}']) {
        store.setItem(key, raw);
        assert.deepEqual(readEchoesLinks("Rill", store), links);
    }
});

test("unavailable session storage still leaves a working in-memory link", () => {
    const denied = (): never => { throw new Error("unavailable"); };
    const store = { getItem: denied, setItem: denied, removeItem: denied };
    const old = readEchoesLinks("Lark", store);
    assert.deepEqual(old, {});
    const links = updateEchoesLinks("Lark", old, one, "first", store);
    assert.deepEqual(links, { [one]: "first" });
    assert.equal(updateEchoesLinks("Lark", links, one, "  ", store), links);
    assert.deepEqual(updateEchoesLinks("Lark", links, one, null, store), {});
});
