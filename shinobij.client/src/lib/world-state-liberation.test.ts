import assert from "node:assert/strict";
import { test } from "node:test";
import type { Character } from "../types/character";
import { loadVillageState, unlockVillageKageSystem } from "./world-state";

const village = "Moonshadow Village";
const player = "Aster";
const response = {
    kageSystemUnlocked: true,
    seatedKage: "CurrentChampion",
    firstLiberator: "FirstChampion",
    character: { name: player, serverTitles: ["Moon Unmasked"] },
    _saveVersion: 12,
};

test("an interrupted village confirmation keeps the previous seat and personal save until the reply is verified", async t => {
    const before = loadVillageState(village);
    const calls: unknown[] = [];
    const adopt = (character: Character, version: unknown) => { calls.push({ character, version }); return true; };
    const replies = [
        new Response(null, { status: 503 }),
        Response.json({ kageSystemUnlocked: true, liberatorRewardPending: true }),
        Response.json({ ...response, character: { name: "Other" } }),
        Response.json({ ...response, _saveVersion: null }),
        Response.json({ ...response, kageSystemUnlocked: false }),
        Response.json(response),
    ];
    const requests: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        requests.push([url, JSON.parse(String(init.body))]);
        return replies.shift();
    });
    while (replies.length > 1) {
        await assert.rejects(unlockVillageKageSystem(village, player, adopt));
        assert.deepEqual(loadVillageState(village), before);
        assert.deepEqual(calls, []);
    }
    await unlockVillageKageSystem(village, player, adopt);
    assert.deepEqual(calls, [{ character: response.character, version: 12 }]);
    assert.equal(loadVillageState(village).firstLiberator, "FirstChampion");
    assert.equal(loadVillageState(village).seatedKage, "CurrentChampion");
    assert.deepEqual(requests, Array(6).fill(["/api/village/kage", { village, playerName: player, action: "unlock" }]));
});

test("a late reply after leaving the fight cannot install the title or overwrite the village cache", async t => {
    const before = loadVillageState(village);
    const scope = new AbortController();
    let adopted = false;
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        assert.equal(init.signal, scope.signal);
        scope.abort();
        return Response.json({ ...response, seatedKage: "StaleChampion" });
    });
    await assert.rejects(unlockVillageKageSystem(village, player, () => { adopted = true; return true; }, scope.signal),
        { name: "AbortError" });
    assert.equal(adopted, false);
    assert.deepEqual(loadVillageState(village), before);
});
