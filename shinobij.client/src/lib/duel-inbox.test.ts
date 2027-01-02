import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { DuelChallenge } from "../types/duel-challenge";
import { openDuelChallenges, reconcileDuelInbox } from "./duel-inbox";
import { noteServerTime, resetServerClock } from "./server-clock";

const now = 1_800_000_000_000;
const row = (id: string, patch: Partial<DuelChallenge> = {}) => ({
    id, fromName: "Reed", toName: "Stone", createdAt: now, challenger: { name: "Reed" }, ...patch,
}) as DuelChallenge;
const ids = (rows: DuelChallenge[]) => rows.map(r => r.id);
const receive = (current: DuelChallenge[], snapshot: DuelChallenge[] | undefined, dismissed: string[] = []) =>
    reconcileDuelInbox(current, snapshot, "Stone", new Set(dismissed), c => {
        if (c.name === "broken") throw new Error("incomplete roster");
        return c;
    }, now);

afterEach(resetServerClock);

test("an omitted list keeps the inbox, an empty snapshot retires withdrawn invitations only", () => {
    const issued = row("mine", { fromName: "Stone", toName: "Rain" });
    const current = [issued, row("withdrawn"), row("live", { battleId: "road", sectorAttack: true })];
    assert.equal(receive(current, undefined), current);
    assert.deepEqual(ids(receive(current, [])), ["mine", "live"]);
    assert.deepEqual(ids(receive(current, [row("new")])), ["mine", "live", "new"]);
    assert.equal(receive(current, [])[0], issued);
});

test("a response takes the place of the matching outgoing spar only once", () => {
    const issued = row("mine", { fromName: "Stone", toName: "Rain" });
    const accepted = row("mine", { accepted: true, fromName: "Rain", battleId: "fight" });
    const first = receive([issued], [accepted, accepted]);
    assert.deepEqual(first, [accepted]);
    assert.deepEqual(receive(first, [accepted], ["mine"]), []);
    const declined = row("other", { declined: true, challenger: undefined });
    assert.deepEqual(receive([], [declined]), [declined]);
});

test("a damaged or unrelated entry cannot prevent delivery of a valid invitation", () => {
    const snapshot = [null, {}, row("a", { challenger: undefined }), { ...row("b"), toName: 15 },
        { ...row("c"), challenger: { name: "broken" } }, row("d", { toName: "Ash" }),
        { ...row("e"), accepted: "false" }, { ...row("f"), createdAt: "later" },
        row("answered"), row("ok", { toName: "STONE" })] as DuelChallenge[];
    assert.deepEqual(ids(receive([], snapshot, ["answered"])), ["ok"]);
});

test("an ordinary spar expires on the server boundary, independent of Kage, campaign and battle clocks", () => {
    const long = [row("Kage", { kageChallengeId: "village" }),
        { ...row("campaign"), villageWarObjective: { runId: "war" } },
        row("battle", { battleId: "live" }), row("answer", { accepted: true }), row("declined", { declined: true })];
    const all = [...long, row("spar")];
    assert.equal(openDuelChallenges(all, now + 179_999), all);
    assert.deepEqual(openDuelChallenges(all, now + 180_000), long);
    assert.deepEqual(ids(receive([], [row("stale", { createdAt: now - 180_000 }), row("fresh")])), ["fresh"]);
});

test("a corrected device clock can advance or delay the next pending invitation", () => {
    const all = [row("first"), row("next", { createdAt: now + 95_000 })];
    noteServerTime(now + 210_000);
    assert.deepEqual(ids(openDuelChallenges(all)), ["next"]);
    noteServerTime(now + 80_000);
    assert.equal(openDuelChallenges(all), all);
});
