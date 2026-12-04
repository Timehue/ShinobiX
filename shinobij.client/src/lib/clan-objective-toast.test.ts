import assert from "node:assert/strict";
import { test } from "node:test";
import { clanObjectiveCreditLine } from "./clan-objective-toast";

test("the reward line names the objective and every bar it filled", () => {
    assert.equal(clanObjectiveCreditLine({
        objectiveId: "festival", objectiveName: "Clan Festival",
        bars: [{ key: "ingredients", label: "Ingredients", added: 6 }, { key: "peace", label: "Keep the peace", added: 6 }],
    }), "Clan Festival\n+6 Ingredients · +6 Keep the peace");
});

test("no line for a missing, empty or malformed credit", () => {
    assert.equal(clanObjectiveCreditLine(undefined), "");
    assert.equal(clanObjectiveCreditLine(null), "");
    assert.equal(clanObjectiveCreditLine({ objectiveName: "Clan Festival", bars: [] }), "");
    assert.equal(clanObjectiveCreditLine({ objectiveName: "Clan Festival", bars: [{ label: "Ingredients", added: 0 }] }), "");
    assert.equal(clanObjectiveCreditLine({ bars: [{ label: "Ingredients", added: 3 }] }), "");
});
