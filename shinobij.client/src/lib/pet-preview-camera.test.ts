import assert from "node:assert/strict";
import test from "node:test";
import { PET_PREVIEW_FIT } from "../generated/pet-preview-fit";
import { PET_PREVIEW_HEIGHT, petPreviewCamera } from "./pet-preview-camera";
import { PET_TRAVEL_MS } from "../generated/pet-travel";

test("an entire turn fits the canvas in the yard and on first reveal", () => {
    assert.deepEqual(Object.keys(PET_PREVIEW_FIT).sort(), Object.keys(PET_TRAVEL_MS).sort());
    for (const [id, envelope] of Object.entries(PET_PREVIEW_FIT)) {
        assert.equal(envelope.length, 9, id);
        assert.ok(envelope.every(n => Number.isFinite(n) && n >= 0), id);
        for (const [index, shot] of (["idle", "travel", "move"] as const).entries()) {
            const [radius, up, down] = envelope.slice(3 * index).map(v => v * PET_PREVIEW_HEIGHT / 100);
            for (const [width, height] of [[240, 220], [576, 260], [144, 144], [180, 220]]) {
                const { aim, rise, zoom } = petPreviewCamera(id, width, height, shot);
                const angle = Math.atan2(rise, 10);
                const span = Math.max(up - aim, down + aim) * Math.cos(angle) + radius * Math.sin(angle);
                assert.ok(span * zoom < height / 2, id + " vertical reach");
                assert.ok(radius * zoom < width / 2, id + " horizontal reach");
            }
        }
    }
});

test("a coiled snake can fill a card and extend its tail for a strike", () => {
    const still = petPreviewCamera("rare-11", 230, 220, "idle");
    const action = petPreviewCamera("rare-11", 230, 220, "move");
    assert.ok(still.zoom > action.zoom * 1.5);
    assert.ok(petPreviewCamera("unknown", 230, 220, "idle").zoom > 0);
});
