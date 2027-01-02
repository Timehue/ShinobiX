import assert from "node:assert/strict";
import test from "node:test";
import {
    hydrateSharedGameState, loadPendingClanPetBattle, savePendingClanPetBattle, setSharedGameStateOwnerName,
} from "./world-state";

test("a public frame can only supply the current clan's pending pet battle", t => {
    const now = Date.UTC(2026, 10, 15);
    t.mock.timers.enable({ apis: ["Date"], now });
    t.after(() => setSharedGameStateOwnerName(""));
    const battle = { points: 5, opponentName: "Finch", createdAt: now };
    const slots = { hill: { ...battle, opponentName: "Heron" }, pinegrove: battle };
    setSharedGameStateOwnerName("Moss", "Pine Grove");
    hydrateSharedGameState({ clanPetBattles: slots });
    assert.deepEqual(loadPendingClanPetBattle(), { ...battle, clanName: "Pine Grove" });
    setSharedGameStateOwnerName("Moss", "Hill");
    assert.equal(loadPendingClanPetBattle(), null);
    hydrateSharedGameState({ clanPetBattles: slots });
    assert.equal(loadPendingClanPetBattle()?.opponentName, "Heron");
    setSharedGameStateOwnerName("Reed", "Hill");
    assert.equal(loadPendingClanPetBattle(), null);
    hydrateSharedGameState({ pendingClanPetBattle: battle });
    assert.equal(loadPendingClanPetBattle(), null);
    hydrateSharedGameState({ clanPetBattles: { hill: { ...battle, clanName: "Pine Grove" } } });
    assert.equal(loadPendingClanPetBattle(), null);
    hydrateSharedGameState({ pendingClanPetBattle: { ...battle, clanName: "Hill" } });
    assert.equal(loadPendingClanPetBattle()?.opponentName, "Finch");
    t.mock.timers.tick(86_400_000);
    assert.equal(loadPendingClanPetBattle(), null);
    setSharedGameStateOwnerName("");
    hydrateSharedGameState({ clanPetBattles: { hill: { ...battle, createdAt: Date.now() } } });
    assert.equal(loadPendingClanPetBattle(), null);
});

test("only an explicit change to the current clan slot sends a write with the clan name", t => {
    const sent: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        sent.push(JSON.parse(String(init.body)));
        return Response.json({ ok: true });
    });
    t.after(() => setSharedGameStateOwnerName(""));
    const battle = { points: 5, opponentName: "Finch", createdAt: Date.now() };
    setSharedGameStateOwnerName("Reed", "Pine Grove");
    savePendingClanPetBattle({ ...battle, clanName: "Hill" });
    savePendingClanPetBattle(null);
    assert.equal(sent.length, 0);
    savePendingClanPetBattle(battle);
    assert.equal(loadPendingClanPetBattle()?.opponentName, "Finch");
    savePendingClanPetBattle(null);
    assert.deepEqual(sent, [
        { kind: "pendingClanPetBattle", clanName: "Pine Grove", battle: { ...battle, clanName: "Pine Grove" } },
        { kind: "pendingClanPetBattle", clanName: "Pine Grove", battle: null },
    ]);
});
