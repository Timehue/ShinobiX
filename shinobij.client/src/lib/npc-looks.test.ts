import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chooseNpcLooks, NpcLooks } from "./npc-looks";
import { glanceAt, postRhythm } from "./npc-rest";

const people = [
    { id: "crew", kind: "tracker", priority: 1 },
    { id: "guest-b", kind: "tracker", priority: 4 },
    { id: "guest-a", kind: "tracker", priority: 4 },
    { id: "hunter", kind: "bounty-hunter", priority: 3 },
    { id: "guard", kind: "ashenleaf-defender", priority: 1 },
    { id: "leader", kind: "cinderhold-roy", priority: 0 },
    { id: "sentry", kind: "coast-banner-sentry", priority: 2 },
    { id: "roamer", kind: "coast-banner-sentry", priority: 4 },
];

test("each actor has a distinct model and real fallback even with visitors, leaders and patrols in view", () => {
    const outfits = chooseNpcLooks(people);
    assert.equal(outfits.size, people.length);
    assert.equal(new Set(outfits.values()).size, people.length);
    assert.equal(outfits.get("crew"), "tracker");
    assert.equal(outfits.get("hunter"), "bounty-hunter");
    assert.equal(outfits.get("leader"), "cinderhold-roy");
    assert.equal(outfits.get("sentry"), "coast-banner-sentry");
    for (const kind of outfits.values()) assert.ok(existsSync(new URL("../../public/world-figures/v1/" + kind + ".webp", import.meta.url)), kind);
});

test("mount order and a departure do not change identities in the crowd", () => {
    const expected = chooseNpcLooks(people);
    for (let start = 0; start < people.length; start++) {
        const register = new NpcLooks();
        const order = [...people.slice(start), ...people.slice(0, start)];
        if (start % 2 === 0) order.reverse();
        const unmount = new Map(order.map(p => [p.id, register.mount(p)]));
        for (const actor of people) assert.equal(register.get(actor.id), expected.get(actor.id), actor.id);
        unmount.get("crew")!();
        assert.equal(register.get("crew"), undefined);
        register.mount({ id: "newcomer", kind: "courier", priority: 2 });
        assert.equal(register.get("guest-a"), expected.get("guest-a"));
        assert.equal(register.get("guest-b"), expected.get("guest-b"));
    }
});

test("an idle worker uses one neighboring facing at a time, turning both ways and returning to the post", () => {
    const ids = ["Scout Riku", "Pathfinder Aya", "Kanetsu", "Kakeya", "Tamer Tomoe", "Scribe Ihara"];
    const tempos = ids.map(postRhythm);
    assert.equal(new Set(tempos.map(t => t.offset)).size, ids.length);
    for (const rhythm of tempos) {
        assert.ok(rhythm.period >= 4000 && rhythm.period <= 8000);
        for (let facing = 0; facing < 8; facing++) {
            let now = 1_800_000_000_000;
            const views = new Set<number>();
            for (let i = 0; i < 6; i++) {
                const glance = glanceAt(rhythm, now, facing);
                assert.ok(glance.next > 0 && glance.next < 8000);
                views.add(glance.facing);
                now += glance.next;
            }
            assert.deepEqual(views, new Set([facing, (facing + 1) % 8, (facing + 7) % 8]));
        }
    }
});
