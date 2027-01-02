import assert from "node:assert/strict";
import test from "node:test";
import { postWandererQuest, postWandererService } from "./wanderer-service";

const errand = { id: "lost-herbs", baseline: 23, target: 4 };
const actor = { name: "Miri", activeWandererQuest: errand };
const paid = { ok: true, ryo: 80, totalRyo: 112, _saveVersion: 23 };

test("only claim and abandon target the viewed errand, including its baseline", async t => {
    const replies = [
        { ok: true, id: errand.id, target: errand.target, baseline: 23, _saveVersion: 21 },
        paid, { ok: true, _saveVersion: 24 },
    ];
    const req = t.mock.method(globalThis, "fetch", async () => Response.json(replies.shift()));
    await postWandererQuest({ name: actor.name }, "accept", 50, "clerk", errand.id);
    assert.equal((await postWandererQuest(actor, "claim", 50, "clerk")).totalRyo, 112);
    await postWandererQuest(actor, "abandon", 50);
    assert.deepEqual(req.mock.calls.map(({ arguments: [url, init] }) => {
        assert.equal(url, "/api/sector/wanderer-quest");
        assert.equal(init?.method, "POST");
        assert.ok(init?.signal instanceof AbortSignal);
        return JSON.parse(String(init.body));
    }), [
        { action: "accept", playerName: "Miri", sector: 50, wandererId: "clerk", questId: errand.id },
        { action: "claim", playerName: "Miri", sector: 50, wandererId: "clerk", expectedQuest: errand },
        { action: "abandon", playerName: "Miri", sector: 50, expectedQuest: errand },
    ]);
});

test("an outdated errand restores the server's newer quest and revision", async t => {
    const current = { ...actor, activeWandererQuest: { ...errand, baseline: 31 } };
    const changed = { ok: false, reason: "changed", _saveVersion: 27, character: current };
    t.mock.method(globalThis, "fetch", async () => Response.json(changed));
    assert.deepEqual(await postWandererQuest(actor, "abandon", 50), changed);
});

test("offline, partial, or unacknowledged responses cannot report a successful errand", async t => {
    const cases = [
        () => Response.json(paid, { status: 503 }),
        () => new Response("{"),
        () => { throw new DOMException("timeout", "TimeoutError"); },
        () => Response.json({ ...paid, ok: "yes" }),
        () => Response.json({ ...paid, _saveVersion: undefined }),
        () => Response.json({ ...paid, totalRyo: -1 }),
        () => Response.json({ ...paid, ryo: undefined }),
        () => Response.json({ ...paid, character: { name: "Sora" } }),
    ];
    t.mock.method(globalThis, "fetch", async () => cases.shift()!());
    while (cases.length) await assert.rejects(postWandererQuest(actor, "claim", 50, "clerk"));
});

test("a stalled service reports an error and lets the dialog leave its busy state", async t => {
    const req = t.mock.method(globalThis, "fetch", async () => { throw new DOMException("timeout", "TimeoutError"); });
    const reply = await postWandererService({ action: "heal" });
    assert.equal(reply.ok, false);
    assert.ok(reply.error);
    assert.ok(req.mock.calls[0].arguments[1]?.signal instanceof AbortSignal);
});

test("gift, treatment and trade answers must match the active character, service and payment", async t => {
    const api = "/api/sector/wanderer-";
    const who = { playerName: actor.name, sector: 7, wandererId: "w-7-6213-0" };
    const character = { name: actor.name, ryo: 900, boneCharms: 17, fateShards: 2, hp: 700, chakra: 220, stamina: 215 };
    const gift = {
        ok: true, action: "gift", wandererId: who.wandererId, character, _saveVersion: 7,
        gift: { ryo: 189, boneCharms: 3, fateShards: 1 }, totals: { ryo: 900, boneCharms: 17, fateShards: 2 },
    };
    let reply: unknown = gift;
    const sent = t.mock.method(globalThis, "fetch", async () => Response.json(reply));
    const ask = (action = "gift") => postWandererService({ ...who, action });
    assert.deepEqual(await ask(), gift);
    assert.equal(sent.mock.calls[0].arguments[0], api + "gift");
    assert.ok(sent.mock.calls[0].arguments[1]?.signal instanceof AbortSignal);
    for (const patch of [
        { action: "medic" }, { wandererId: "different" }, { character: { ...character, name: "Rei" } },
        { _saveVersion: 0 }, { gift: { ...gift.gift, fateShards: -1 } }, { gift: null },
        { totals: { ...gift.totals, ryo: 894 } }, { totals: { ryo: 900 } }, { character: undefined },
    ]) {
        reply = { ...gift, ...patch };
        assert.equal((await ask()).ok, false, JSON.stringify(patch));
    }
    const merchant = { ...gift, action: "merchant", offer: { cost: 405, boneCharms: 2 } };
    reply = merchant;
    assert.equal((await ask("merchant")).ok, true);
    assert.equal(sent.mock.calls.at(-1)?.arguments[0], api + "service");
    reply = { ...merchant, offer: { cost: -5 } };
    assert.equal((await ask("merchant")).ok, false);
    const medic = { ...gift, action: "medic", offer: { cost: 465 }, totals: { ryo: 900, hp: 700, chakra: 220, stamina: 215 } };
    reply = medic;
    assert.equal((await ask("medic")).ok, true);
    reply = { ...medic, totals: { ...medic.totals, chakra: 2 } };
    assert.equal((await ask("medic")).ok, false);
    reply = { ok: false, reason: "daily-cap" };
    assert.deepEqual(await ask(), reply);
});

test("courier and tracker replies cannot retire or replace a different job", async t => {
    const favor = { id: "parcel", originSector: 3, targetSector: 9, giver: "Lori", expiresAt: 600_000 };
    const trail = { id: "trail-road-001", requestId: "track-Reed-11", originSector: 3, sectors: [8, 9], step: 1, giver: "Lin", expiresAt: 800_000 };
    const character = { name: actor.name, ryo: 200, boneCharms: 15 };
    const paid = {
        ok: true, action: "favor-claim", favorId: favor.id, _saveVersion: 51, character,
        totals: { ryo: 200, boneCharms: 15 }, reward: { ryo: 40, boneCharms: 2 },
    };
    let reply: unknown = paid;
    t.mock.method(globalThis, "fetch", async () => Response.json(reply));
    const ask = (action: string) => postWandererService({
        action, playerName: actor.name, ...(action === "favor-claim" ? { favorId: favor.id } : { trailId: trail.id }),
    });
    assert.deepEqual(await ask("favor-claim"), paid);
    for (const patch of [
        { favorId: "previous" }, { reward: null }, { character: { ...character, activeWandererFavor: favor } },
        { ok: false, reason: "none", _saveVersion: undefined },
    ]) {
        reply = { ...paid, ...patch };
        const out = await ask("favor-claim");
        assert.ok(out.error && !out.character);
    }
    const step = { ok: true, action: "tracker-trail-step", trailId: trail.id, _saveVersion: 52, character: { ...character, activeTrackerTrail: trail }, trail };
    reply = step;
    assert.deepEqual(await ask(step.action), step);
    for (const patch of [{ trailId: "other" }, { trail: { ...trail, step: 0 } }, { character }, { trail: { ...trail, sectors: [] } }]) {
        reply = { ...step, ...patch };
        assert.equal((await ask(step.action)).ok, false);
    }
    reply = { ...step, action: "tracker-trail-abandon", reason: "abandoned" };
    assert.equal((await ask("tracker-trail-abandon")).ok, false);
    reply = { ok: false, reason: "expired", action: step.action, trailId: trail.id, _saveVersion: 53, character };
    assert.deepEqual(await ask(step.action), reply);
});
