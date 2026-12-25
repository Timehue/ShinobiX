import assert from "node:assert/strict";
import test from "node:test";
import { firstTelling } from "./use-sector-mode";

test("an ended event is announced once per device, across reloads", () => {
    const kept = new Map<string, string>();
    const globals = globalThis as Record<string, unknown>;
    const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } } });
    try {
        assert.equal(firstTelling("run-1"), true);
        assert.equal(firstTelling("run-1"), false);
        assert.equal(firstTelling("run-2"), true);
        for (const key of kept.keys()) kept.set(key, "not json");
        assert.equal(firstTelling("run-1"), true, "an unreadable list never blocks a result");
        for (let n = 0; n < 60; n += 1) firstTelling(`many-${n}`);
        assert.equal((JSON.parse([...kept.values()][0]!) as string[]).length, 40);
    } finally {
        if (before) Object.defineProperty(globalThis, "localStorage", before); else delete globals.localStorage;
    }
});
