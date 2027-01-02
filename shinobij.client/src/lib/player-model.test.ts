import assert from "node:assert/strict";
import test from "node:test";
import { isPlayerModel, matchesModelSelection, starterModel } from "./player-model";

test("the persisted starter choice wins when the visible portrait is a shared URL", () => {
    assert.equal(starterModel("/api/img?id=avatar:rill", "starter-two"), "starter-two");
    assert.equal(starterModel("/api/img?id=avatar:rill", "starter-one"), "starter-one");
    assert.equal(starterModel("/starter-avatar-two.webp?v=2"), "starter-two");
    assert.equal(starterModel("/api/img?id=avatar:rill", "kuroto"), "starter-one");
});

test("only a pinned, server-issued sprite reference resolves to a player art folder", () => {
    const ref = { assetId: "ab".repeat(16), version: "cd".repeat(32) };
    assert.equal(isPlayerModel(ref), true);
    for (const invalid of [null, {}, { ...ref, version: 1 }, { ...ref, version: "" },
        { ...ref, assetId: "../patrol" }, { ...ref, assetId: "https://example.org/asset" },
        { ...ref, version: ref.version + "/foreign" }]) {
        assert.equal(isPlayerModel(invalid), false);
    }
});

test("model confirmation requires the previewed revision in the selected slot", () => {
    const ref = { assetId: "ab".repeat(16), version: "cd".repeat(32) };
    const revision = { ...ref, version: "ef".repeat(32) };
    const saved = { playerModel: ref, playerModelSlots: [null, ref] };
    assert.equal(matchesModelSelection(saved, ref, 2), true);
    assert.equal(matchesModelSelection(saved, ref, 1), false);
    assert.equal(matchesModelSelection(saved, revision, 2), false);
    assert.equal(matchesModelSelection({ ...saved, playerModel: revision }, ref, 2), false);
    assert.equal(matchesModelSelection({ ...saved, playerModelSlots: [null, revision] }, ref, 2), false);
    assert.equal(matchesModelSelection({ ...saved, playerModelSlots: [null, null] }, ref, 2), false);
    assert.equal(matchesModelSelection({ ...saved, playerModel: { ...ref, version: "" } }, ref, 2), false);
    assert.equal(matchesModelSelection({ playerModel: ref }, ref, 1), true);
    assert.equal(matchesModelSelection({ playerModel: ref }, ref, 2), false);
    assert.equal(matchesModelSelection({}, undefined, 1), false);
    assert.equal(matchesModelSelection({ playerModelSlots: [ref, null] }, null, 1), true);
    assert.equal(matchesModelSelection(saved, null, 2), false);
});
