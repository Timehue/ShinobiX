import { test } from "node:test";
import assert from "node:assert/strict";
import { showdownMatchup, showdownMatchupElement } from "./showdown-hud";

test("neutral Tackle never inherits its Fire user's resisted matchup", () => {
    assert.equal(showdownMatchupElement({ element: "None", kind: "damage", power: 34 }, "Fire"), undefined);
});

test("coverage and damaging control techniques use their own element", () => {
    assert.equal(showdownMatchupElement({ element: "Water", kind: "damage", power: 80 }, "Fire"), "Water");
    assert.equal(showdownMatchupElement({ element: "Fire", kind: "burn", power: 40 }, "Fire"), "Fire");
});

test("support, non-damaging control and non-move selections clear the wheel cue", () => {
    for (const kind of ["heal", "cleanse", "move", "haste", "shield", "barrier", "protect", "weather", "buff", "taunt", "absorb"]) {
        assert.equal(showdownMatchupElement({ element: "Fire", kind, power: 80 }, "Fire"), undefined, kind);
    }
    assert.equal(showdownMatchupElement({ element: "Fire", kind: "mark", power: 0 }, "Fire"), undefined);
    assert.equal(showdownMatchupElement(null, "Fire"), undefined);
});

test("target buttons and opponent plates follow each elemental counter in both directions", () => {
    const wheel = ["Fire", "Wind", "Lightning", "Earth", "Water"];
    for (const [i, element] of wheel.entries()) {
        const prey = wheel[(i + 1) % wheel.length];
        assert.deepEqual(showdownMatchup(element, prey), {
            label: "STRONG", tone: "up", crest: element, title: `${element} beats ${prey}`,
        });
        assert.deepEqual(showdownMatchup(prey, element), {
            label: "RESISTED", tone: "down", crest: element, title: `${element} resists ${prey}`,
        });
        assert.equal(showdownMatchup(element, element), null);
        assert.equal(showdownMatchup(element, wheel[(i + 2) % wheel.length]), null);
        assert.equal(showdownMatchup(element, "None"), null);
    }
});

test("changing the inspected technique updates both possible targets and clears stale cues", () => {
    const cues = (element: string, kind = "damage") => {
        const attack = showdownMatchupElement({ element, kind, power: 40 }, "Earth");
        return ["Wind", "Water"].map(target => showdownMatchup(attack, target)?.label);
    };
    assert.deepEqual(cues("Fire"), ["STRONG", "RESISTED"]);
    assert.deepEqual(cues("Earth"), [undefined, "STRONG"]);
    assert.deepEqual(cues("Fire", "heal"), [undefined, undefined]);
    assert.deepEqual(cues("None"), [undefined, undefined]);
});
