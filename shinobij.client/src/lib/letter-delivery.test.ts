import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmsLetter, prepareLetter } from "./letter-delivery";

test("retries keep a Courier receipt only for the original target and message", () => {
    const letter = prepareLetter("Fern", "See you.");
    assert.equal(prepareLetter("Fern", "See you.", letter), letter);
    assert.notEqual(prepareLetter("Mist", "See you.", letter).requestId, letter.requestId);
    assert.notEqual(prepareLetter("Fern", "At the gate.", letter).requestId, letter.requestId);
    assert.notEqual(prepareLetter("Fern", "See you.").requestId, letter.requestId);
});

test("delivery needs this player's receipt, including when a reply is already present", () => {
    const letter = prepareLetter("Fern", "West     gate");
    const confirmed = { from: "cloudrunner", text: "West gate", ts: 1, requestId: letter.requestId };
    const reply = { from: "fern", text: "On my way!", ts: 2 };
    assert.ok(confirmsLetter([confirmed, reply], "Cloud Runner", letter));
    assert.equal(confirmsLetter([], "Cloud Runner", letter), false);
    assert.equal(confirmsLetter([{ ...confirmed, requestId: undefined }], "Cloud Runner", letter), false);
    assert.equal(confirmsLetter([{ ...confirmed, requestId: "older" }], "Cloud Runner", letter), false);
    assert.equal(confirmsLetter([{ ...confirmed, from: "fern" }], "Cloud Runner", letter), false);
});
