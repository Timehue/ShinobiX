import test from "node:test";
import assert from "node:assert/strict";
import { clearFreePlayTable, FREE_PLAY_TABLE_KEY, readFreePlayTable, rememberFreePlayTable } from "./free-play-table.js";

test("a blocked session store cannot reopen another table, leak a seat or clear a newer selection", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    let saved: string | null = JSON.stringify({ matchId: "legacy" });
    let full = false;
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
        getItem(key: string) { assert.equal(key, FREE_PLAY_TABLE_KEY); return saved; },
        setItem(key: string, value: string) {
            assert.equal(key, FREE_PLAY_TABLE_KEY);
            if (full) throw new Error("storage full");
            saved = value;
        },
        removeItem(key: string) {
            assert.equal(key, FREE_PLAY_TABLE_KEY);
            if (full) throw new Error("storage blocked");
            saved = null;
        },
    } });
    try {
        const owner = "River";
        assert.equal(readFreePlayTable(owner)?.data.matchId, "legacy");
        for (const invalid of ["{", "null", "[]", '{"matchId":42}', '{"matchId":"   "}']) {
            saved = invalid;
            assert.equal(readFreePlayTable(owner), null);
        }
        rememberFreePlayTable(owner, "first");
        const first = readFreePlayTable(owner)!;
        assert.equal(saved, '{"matchId":"first"}');
        full = true;
        rememberFreePlayTable(owner, "second");
        const second = readFreePlayTable(" RIVER ")!;
        assert.equal(second.data.matchId, "second");
        assert.equal(saved, first.raw);
        assert.equal(readFreePlayTable("Brook"), null);
        clearFreePlayTable("Brook", second.raw);
        clearFreePlayTable(owner, first.raw);
        assert.deepEqual(readFreePlayTable(owner), second);
        clearFreePlayTable(owner, second.raw);
        assert.equal(readFreePlayTable(owner), null);
        full = false;
        rememberFreePlayTable("Brook", "third");
        assert.equal(saved, '{"matchId":"third"}');
        assert.equal(readFreePlayTable("River"), null);
        clearFreePlayTable("Brook", readFreePlayTable("Brook")!.raw);
        assert.equal(readFreePlayTable("Brook"), null);
    } finally {
        if (original) Object.defineProperty(globalThis, "sessionStorage", original);
        else Reflect.deleteProperty(globalThis, "sessionStorage");
    }
});
