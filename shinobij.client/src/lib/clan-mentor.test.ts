import assert from "node:assert/strict";
import test from "node:test";
import { assignStudent, claimMentor, fetchMentorView, releaseStudent } from "./clan-mentor";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action";

const empty = { asSensei: { students: [] }, asStudent: { sensei: null } };
const active = { student: "Wren", startedAt: 1, claimed: [], claimable: ["academy"] };

test("an unavailable mentor roster is distinct from a confirmed empty list", async (t) => {
    let reply: unknown = empty;
    let status = 200;
    t.mock.method(globalThis, "fetch", async () => Response.json(reply, { status }));
    assert.deepEqual(await fetchMentorView("Koi"), empty);
    reply = { ...empty, asSensei: { students: [active] } };
    assert.deepEqual(await fetchMentorView("Koi"), reply);
    status = 503;
    assert.equal(await fetchMentorView("Koi"), null);
    status = 200;
    for (reply of [null, {}, { ...empty, asStudent: {} }, { ...empty, asSensei: { students: [{ ...active, claimed: null }] } },
        { ...empty, asSensei: { students: [{ ...active, claimable: [{}] }] } }]) {
        assert.equal(await fetchMentorView("Koi"), null);
    }
});

test("all mentor actions handle a lost response and a refused release explains why", async (t) => {
    const mock = t.mock.method(globalThis, "fetch", async () => { throw new TypeError("Disconnected"); });
    assert.equal(await fetchMentorView("Koi"), null);
    for (const run of [assignStudent, claimMentor]) {
        const lost = await run("Koi", "Wren");
        assert.equal(lost.ok, false);
        assert.equal(lost.error, AMBIGUOUS_ACTION_MESSAGE);
    }
    const errors: string[] = [];
    const report = (message: string) => { errors.push(message); };
    assert.equal(await releaseStudent("Koi", "Wren", report), false);
    assert.deepEqual(errors, [AMBIGUOUS_ACTION_MESSAGE]);
    mock.mock.restore();
    const error = "This student has a pending payment.";
    t.mock.method(globalThis, "fetch", async () => Response.json({ error }, { status: 409 }));
    assert.equal(await releaseStudent("Koi", "Wren", report), false);
    assert.deepEqual(errors, [AMBIGUOUS_ACTION_MESSAGE, error]);
});

test("only a confirmed mentor payment carries a snapshot to the save coordinator", async (t) => {
    const paid = { ok: true, claimed: 1, seals: 1, contrib: 25, milestones: ["academy"], character: { name: "Koi" }, _saveVersion: 18 };
    let reply: unknown = paid;
    t.mock.method(globalThis, "fetch", async () => Response.json(reply));
    const got = await claimMentor("Koi", "Wren");
    assert.equal(got.ok, true);
    assert.deepEqual(got.character, paid.character);
    assert.equal(got._saveVersion, 18);
    for (reply of [{ ok: true }, { ...paid, claimed: -1 }, { ...paid, character: null }, { ...paid, _saveVersion: null },
        { ...paid, character: { name: "SomeoneElse" } }, { ...paid, contrib: "25" }]) {
        const invalid = await claimMentor("Koi", "Wren");
        assert.equal(invalid.ok, false);
        assert.equal(invalid.character, undefined);
    }
    reply = { ...paid, claimed: 0 };
    const repeat = await claimMentor("Koi", "Wren");
    assert.equal(repeat.ok, true);
    assert.equal(repeat.claimed, 0);
    assert.equal(repeat.character, undefined);
});
