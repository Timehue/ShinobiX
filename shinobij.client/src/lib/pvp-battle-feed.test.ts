import { strict as assert } from "node:assert";
import test from "node:test";
import { readBattleChat, readBattleSpectators } from "./pvp-battle-feed";

const line = { author: "Reed", text: "Follow the crossing", role: "spectator" as const, ts: 173 };

test("only a fresh line from this sender releases the battle draft, including moderated text", () => {
    assert.deepEqual(readBattleChat([]), []);
    assert.equal(readBattleChat([], "Reed"), null);
    assert.equal(readBattleChat([line], "Ash"), null);
    assert.equal(readBattleChat([line], "Reed", line), null);
    const next = { ...line, text: "[redacted link]", ts: 178 };
    assert.deepEqual(readBattleChat([line, next], "Reed", line), [line, next]);
    assert.deepEqual(readBattleChat([{ ...line, ts: 174 }], "Reed", line), [{ ...line, ts: 174 }]);
});

test("malformed chat and spectator updates leave the last usable feed in place", () => {
    for (const row of [null, [], 3, { ...line, role: "other" }, { ...line, author: {} },
        { ...line, text: ["broken"] }, { ...line, ts: null }, { ...line, text: " " }]) {
        assert.equal(readBattleChat([line, row]), null);
    }
    const viewer = { name: "Reed", joinedAt: 173 };
    assert.deepEqual(readBattleSpectators([viewer]), [viewer]);
    assert.deepEqual(readBattleSpectators([]), []);
    for (const row of [null, "viewer", {}, { ...viewer, name: null }, { ...viewer, joinedAt: -1 }]) {
        assert.equal(readBattleSpectators([row]), null);
    }
});
