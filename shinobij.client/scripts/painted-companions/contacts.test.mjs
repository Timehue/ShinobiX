import assert from "node:assert/strict";
import test from "node:test";
import { paintedStudies, studyById } from "./catalog.mjs";
import { trackContacts } from "./contacts.mjs";
import { amble } from "./stride.mjs";
import { fledge } from "./fledge.mjs";

// A low quill can silently become the contact point, lifting the talons
// off a card's shadow or leaving them above the track in a side view.
for (const preview of [false, true]) test(`folded wings and their elemental edges stay above the talons (preview=${preview})`, () => {
    const birds = paintedStudies.filter(id => studyById(id).moves === fledge);
    assert.equal(birds.length, 37);
    const strikes = [];
    for (const id of birds) for (const low of [false, true]) {
        const { frames } = trackContacts(id, low, true, preview);
        const worst = frames.reduce((a, b) =>
            a.feet - Math.min(a.body, a.tail) > b.feet - Math.min(b.body, b.tail) ? a : b);
        const gap = Math.min(worst.body, worst.tail) - worst.feet;
        if (!(gap > 0)) {
            const { name, t, lowest } = worst;
            strikes.push({ id, low, name, t, gap, lowest });
        }
    }
    assert.deepEqual(strikes, []);
});

test("tortoise weight transfers keep a supporting paw on the ground", () => {
    const turtles = paintedStudies.filter(id => studyById(id).moves === amble);
    assert.equal(turtles.length, 6);
    for (const id of turtles) for (const low of [false, true]) {
        const { frames } = trackContacts(id, low, true, true);
        for (const { feet, name, t } of frames) {
            assert.ok(Math.abs(feet) < 1e-6, [id, low, name, t, feet].join(" "));
        }
    }
});
