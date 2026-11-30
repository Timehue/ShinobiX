import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import type { PlayerRecord } from "../types/character";
import { applySeamMove, dropSeamPeer, SEAM_POLL_LIVE_MS, SEAM_POLL_MIN_GAP_MS, SEAM_POLL_MS, seamStaleAfterMs, startSeamPoller, type SeamMove } from "./world-seam-peers";

const at = (from: string): SeamMove["worldPosition"] => ({ layoutVersion: "v", from, to: from, progress: 0 });
const record = (name: string, sequence: number, from = "a"): PlayerRecord => ({ name, level: 10, currentSector: 7, village: "", specialty: "Ninjutsu",
    movementSequence: sequence, worldPosition: at(from) } as PlayerRecord);
const move = (name: string, sequence: number, from = "b"): SeamMove => ({ sector: 8, name, sequence, worldPosition: at(from) });

test("a push moves a shown border player and keeps the rest of their record", () => {
    const shown = [record("Kaya", 3), record("Ren", 1)];
    const next = applySeamMove(shown, move("KAYA", 4, "z"), new Map());
    assert.equal(next.unknown, false);
    assert.equal(next.players[0].worldPosition?.from, "z");
    assert.equal(next.players[0].movementSequence, 4);
    assert.equal(next.players[0].currentSector, 8);
    assert.equal(next.players[0].level, 10);
    assert.equal(next.players[1], shown[1], "other peers keep their identity");
});

test("an older or repeated push is ignored", () => {
    const shown = [record("Kaya", 5)];
    assert.equal(applySeamMove(shown, move("Kaya", 5), new Map()).players, shown);
    assert.equal(applySeamMove(shown, move("Kaya", 2), new Map()).players, shown);
});

test("a player seen before (e.g. who just left this sector) is placed from the known record", () => {
    const known = new Map([["kaya", record("Kaya", 1)]]);
    const next = applySeamMove([], move("Kaya", 2), known);
    assert.equal(next.unknown, false);
    assert.equal(next.players.length, 1);
    assert.equal(next.players[0].worldPosition?.from, "b");
});

test("a never-seen player is reported unknown, so the caller polls for their record", () => {
    const next = applySeamMove([], move("Stranger", 1), new Map());
    assert.equal(next.unknown, true);
    assert.deepEqual(next.players, []);
});

test("a border player who walks out of view is dropped at once, and nobody else is touched", () => {
    const shown = [record("Kaya", 3), record("Ren", 1)];
    assert.deepEqual(dropSeamPeer(shown, "KAYA").map(p => p.name), ["Ren"]);
    assert.equal(dropSeamPeer(shown, "Stranger"), shown, "an unshown name leaves the list as it was");
});

test("the peer layer drops an out-of-view push instead of moving the peer", () => {
    const source = readFileSync(new URL("../components/ContinuousWorldPeers.tsx", import.meta.url), "utf8");
    assert.match(source, /if \(view === false\) \{ const kept = dropSeamPeer\(/);
});

/** A fake clock and timer queue for the poller. */
function pollHarness(live: { value: boolean }) {
    let clock = 0;
    const timers: { at: number; fn: () => void; id: number }[] = [];
    let nextId = 0, requests = 0, expired = 0;
    const shown: PlayerRecord[][] = [];
    const poller = startSeamPoller({
        request: async () => { requests++; return { ok: true, players: [record("Kaya", requests)] }; },
        onPlayers: players => shown.push(players),
        onExpire: () => { expired++; },
        hidden: () => false,
        live: () => live.value,
        now: () => clock,
        setTimer: (fn, ms) => { const id = ++nextId; timers.push({ at: clock + ms, fn, id }); return id; },
        clearTimer: id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); },
    });
    const flush = () => new Promise<void>(resolve => setImmediate(resolve));
    return {
        poller, get requests() { return requests; }, get expired() { return expired; }, shown,
        /** Advance the clock to the next timer and run it. */
        async step() { timers.sort((a, b) => a.at - b.at); const t = timers.shift(); assert.ok(t, "a poll is scheduled"); clock = t.at; t.fn(); await flush(); },
        nextDelay() { timers.sort((a, b) => a.at - b.at); return timers[0].at - clock; },
        flush,
    };
}

test("without the socket the poll keeps its 2 s pace", async () => {
    const h = pollHarness({ value: false });
    await h.flush();
    assert.equal(h.requests, 1);
    assert.equal(h.nextDelay(), SEAM_POLL_MS);
    h.poller.stop();
});

test("with the socket live the poll slows to a 10 s reconcile", async () => {
    const h = pollHarness({ value: true });
    await h.flush();
    assert.equal(h.nextDelay(), SEAM_POLL_LIVE_MS);
    await h.step();
    assert.equal(h.requests, 2);
    assert.equal(h.nextDelay(), SEAM_POLL_LIVE_MS);
    h.poller.stop();
});

test("a newcomer pulls the poll forward, but never closer than the minimum gap", async () => {
    const h = pollHarness({ value: true });
    await h.flush();
    h.poller.soon();
    assert.equal(h.nextDelay(), SEAM_POLL_MIN_GAP_MS, "right after a poll it waits out the gap");
    await h.step();
    assert.equal(h.requests, 2);
    assert.equal(h.nextDelay(), SEAM_POLL_LIVE_MS, "then back to the reconcile pace");
    h.poller.stop();
});

test("the live reconcile is well inside the stale window, so a healthy socket never blanks the peers", () => {
    assert.ok(seamStaleAfterMs(true) > SEAM_POLL_LIVE_MS * 2);
    assert.ok(seamStaleAfterMs(false) > SEAM_POLL_MS * 2);
});

test("the peer layer uses the seam poller instead of a fixed 2 s timer", () => {
    const source = readFileSync(new URL("../components/ContinuousWorldPeers.tsx", import.meta.url), "utf8");
    assert.match(source, /startSeamPoller\(/);
    assert.match(source, /onSeamMove\(/);
    assert.doesNotMatch(source, /setTimeout\(\(\) => void poll\(\), 2000\)/);
    const hook = readFileSync(new URL("./use-presence-socket.ts", import.meta.url), "utf8");
    assert.match(hook, /else publishSeamMove\(data\)/, "other sectors' world moves reach the seam channel");
    assert.match(hook, /setSeamSocketLive\(connected\)/);
});
