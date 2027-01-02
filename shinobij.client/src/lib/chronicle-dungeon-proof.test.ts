import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { startChronicleAi } from "./chronicle-duel";
import { createMatch, projectMatchForViewer, CHRONICLE_FIXED_FALLBACK_DECK as cards } from "../../../shared/chronicle-duel";
import { hasPlayerSave } from "./save-version";

function response(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

test("Chronicle start nests the Dungeon token and preserves the proof-bearing response", { concurrency: false }, async () => {
    const realFetch = globalThis.fetch;
    const matchId = "a".repeat(64);
    const table = projectMatchForViewer(createMatch("Rill", cards, "Guardian", cards, () => 0.56, 100), "p1");
    const requests: Record<string, unknown>[] = [];
    globalThis.fetch = (async (_url, init) => {
        requests.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return response({
            ok: true,
            matchId,
            session: { ...table, matchId, status: "complete", winner: "p1", winnerResult: "player" },
            character: { name: "Rill", activeDungeonRun: { cardDefeated: true } },
            _saveVersion: 44,
        });
    }) as typeof fetch;
    try {
        const result = await startChronicleAi(
            "Rill",
            ["tc-01"],
            "hard",
            true,
            "dungeon_card_run_1",
        );
        assert.equal(result.ok, true);
        assert.equal(result.character?.name, "Rill");
        assert.equal(result._saveVersion, 44);
        assert.equal(result.session?.matchId, matchId);
        assert.equal(result.session?.status, "complete");
        assert.deepEqual(requests[0], {
            playerName: "Rill",
            deck: ["tc-01"],
            difficulty: "hard",
            externalStakes: true,
            dungeon: { token: "dungeon_card_run_1" },
        });
        assert.equal("dungeonRunToken" in requests[0]!, false);

        await startChronicleAi("Rill", ["tc-01"], "medium", true);
        assert.equal("dungeon" in requests[1]!, false,
            "ordinary external stakes must not acquire a Dungeon proof envelope");
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("Dungeon Card host waits for a versioned authoritative terminal before advancing", () => {
    const source = readFileSync(new URL("../screens/CardClashDuel.tsx", import.meta.url), "utf8");
    assert.match(source, /dungeonRunToken\?: string/);
    assert.match(source, /onVersionedCharacter\?: \(character: Character, saveVersion: number\)/);
    // Dungeon hosts still run external stakes; the Dungeon token rides the
    // nested envelope. Echoes and Keeper's Path use standard settlement, while
    // a Hollow Gate card match resumes its already sealed match id.
    assert.match(source, /startChronicleAi\([\s\S]{0,260}!echoes && !keeperRun,\s*dungeonRunToken/);
    assert.match(source, /result\.session\.status === "complete"[\s\S]{0,220}action: "state"/,
        "a completed deterministic start must reconcile a lost terminal response");
    assert.match(source, /!hasPlayerSave\(result, character\.name\) \|\| result\._saveVersion < 1/);
    assert.match(source, /onVersionedCharacter\?\.\(result\.character, result\._saveVersion\)/);
    const receipt = { character: { name: "Rill" }, _saveVersion: 44 };
    assert.equal(hasPlayerSave(receipt, "Rill"), true);
    assert.equal(hasPlayerSave(receipt, "Ash"), false);
    for (const version of [undefined, "44", -1, 1.2, NaN, Number.MAX_SAFE_INTEGER + 1]) {
        assert.equal(hasPlayerSave({ ...receipt, _saveVersion: version }, "Rill"), false);
    }
    assert.match(source, /\(dungeonRunToken \|\| echoes \|\| keeperRun \|\| hollowGateCardMatchId\) && !dungeonTerminalReady/);
    assert.match(source, /Your Dungeon card battle result has not been confirmed yet/);
});
