import assert from "node:assert/strict";
import test from "node:test";
import { advanceVnTypewriter, initialTextSpeed, nextTextSpeed, saveTextSpeed, vnTypingPace } from "./vn-typewriter";

test("a queued typewriter tick cannot hide text after tap-to-reveal completes the line", () => {
    const completed = { key: "scene:0:0", count: 42 };
    const afterStaleTick = advanceVnTypewriter(completed, "scene:0:0", 8, 42);

    assert.equal(afterStaleTick, completed);
    assert.equal(afterStaleTick.count, 42);
});

test("typewriter progress remains monotonic within a line and resets for a new line", () => {
    assert.deepEqual(
        advanceVnTypewriter({ key: "scene:0:0", count: 18 }, "scene:0:0", 12, 42),
        { key: "scene:0:0", count: 18 },
    );
    assert.deepEqual(
        advanceVnTypewriter({ key: "scene:0:0", count: 42 }, "scene:0:1", 2, 30),
        { key: "scene:0:1", count: 2 },
    );
});

function withStorage(storage: Pick<Storage, "getItem" | "setItem">, run: () => void) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
    try { run(); } finally {
        if (previous) Object.defineProperty(globalThis, "window", previous);
        else Reflect.deleteProperty(globalThis, "window");
    }
}

test("the saved text speed is read back, and an unknown value reads as normal", () => {
    for (const [saved, expected] of [
        ["normal", "normal"], ["fast", "fast"], ["instant", "instant"], ["warp", "normal"], [null, "normal"],
    ] as const) withStorage({ getItem: (key) => key === "vnTextSpeed.v1" ? saved : null, setItem: () => {} }, () => {
        assert.equal(initialTextSpeed(), expected);
    });
});

test("blocked storage reads as normal and never throws", () => {
    const blocked = () => { throw new Error("blocked"); };
    withStorage({ getItem: blocked, setItem: blocked }, () => {
        assert.equal(initialTextSpeed(), "normal");
        assert.doesNotThrow(() => saveTextSpeed("fast"));
    });
    assert.equal(initialTextSpeed(), "normal", "no window at all");
});

test("the setting cycles and saves under the story reader's key", () => {
    assert.deepEqual((["normal", "fast", "instant"] as const).map(nextTextSpeed), ["fast", "instant", "normal"]);
    const written: string[][] = [];
    withStorage({ getItem: () => null, setItem: (...entry) => { written.push(entry); } }, () => saveTextSpeed("instant"));
    assert.deepEqual(written, [["vnTextSpeed.v1", "instant"]]);
});

test("story scenes keep their writing speed", () => {
    assert.deepEqual(vnTypingPace("normal"), { characters: 2, interval: 23 });
    assert.deepEqual(vnTypingPace("fast"), { characters: 3, interval: 14 });
});
