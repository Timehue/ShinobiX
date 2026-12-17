import { strict as assert } from "node:assert";
import test from "node:test";
import { freePlayWaitEnded, freePlayWaitEndedTitle, freePlayWaitingNote } from "./card-clash-freeplay-wait";

test("the free-play wait counts down to the join deadline", () => {
    const note = freePlayWaitingNote({ status: "awaiting-opponent", joinBy: 61_500 }, 1_000);
    assert.match(note, /61s/);
    assert.match(freePlayWaitingNote({ status: "awaiting-opponent", joinBy: 1_000 }, 5_000), /0s/);
    assert.equal(freePlayWaitingNote({ status: "awaiting-opponent" }), "Waiting for your opponent to join the showdown.");
    assert.equal(freePlayWaitEnded({ status: "awaiting-opponent" }), false);
});

test("a table that ended unstarted says how, and stops waiting", () => {
    assert.equal(freePlayWaitEnded({ status: "done" }), true);
    assert.match(freePlayWaitingNote({ status: "done", terminalReason: "no-show", winner: "rill", viewerWon: true }), /pays nothing/);
    assert.match(freePlayWaitingNote({ status: "done", terminalReason: "no-show", winner: "kaede", viewerWon: false }), /did not arrive/);
    assert.match(freePlayWaitingNote({ status: "done", terminalReason: "cancelled-unjoined" }), /called off/);
});

test("the heading over an ended wait agrees with its note", () => {
    assert.equal(freePlayWaitEndedTitle({ status: "done", terminalReason: "no-show", winner: "rill", viewerWon: true }), "Your opponent forfeits");
    assert.equal(freePlayWaitEndedTitle({ status: "done", terminalReason: "no-show", winner: "kaede", viewerWon: false }), "Showdown forfeited");
    assert.equal(freePlayWaitEndedTitle({ status: "done", terminalReason: "cancelled-unjoined" }), "Duel called off");
});
