import assert from "node:assert/strict";
import test from "node:test";
import { ArenaQueueRequests } from "./arena-queue-requests";

test("an idle reply cannot undo a completed join or release the next poll", async () => {
    const requests = new ArenaQueueRequests();
    const initial = requests.beginPoll()!;
    let release!: (state: string) => void;
    const delayed = new Promise<string>(resolve => { release = resolve; });
    let state: string;
    const response = delayed.then(reply => {
        if (!initial.aborted) state = reply;
        return requests.finishPoll(initial);
    });
    assert.equal(requests.beginPoll(), null);
    assert.equal(requests.beginAction(), true);
    assert.equal(requests.beginAction(), false);
    assert.equal(requests.beginPoll(), null);
    state = "queued";
    requests.finishAction();
    const current = requests.beginPoll()!;
    release("idle");
    assert.equal(await response, false);
    assert.equal(state, "queued");
    assert.equal(current.aborted, false);
    assert.equal(requests.beginPoll(), null);
    assert.equal(requests.finishPoll(current), true);
});

test("leaving a lobby invalidates only its own pending status request", () => {
    const team = new ArenaQueueRequests();
    const ranked = new ArenaQueueRequests();
    const old = team.beginPoll()!;
    const other = ranked.beginPoll()!;
    team.cancelPoll();
    assert.equal(old.aborted, true);
    assert.equal(other.aborted, false);
    assert.equal(team.finishPoll(old), false);
    assert.equal(ranked.finishPoll(other), true);
    assert.ok(team.beginPoll());
});
