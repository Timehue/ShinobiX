import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { doCoastWork, loadCoastWorld, loadQuestLines, questLineAction, questRefusal, type QuestLine, type QuestLinesList } from "./quest-lines-api";
import { questStepHere } from "./use-quest-lines";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

function sources(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) sources(path, out);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(path);
    }
    return out;
}

test("the client never bundles the coast's map or the quest catalogue", () => {
    // Both are the server's (api/coast/world.ts, api/quests/_catalog.ts). A static
    // import of either would add its whole weight to the bundle and a second copy to drift.
    // Type-only imports are erased by the build, and shared/coast-world-rules holds
    // types and small pure rules with no map data, so neither counts.
    const data = /^import\s+(?!type\b)[^;]*?from\s+["'][^"']*(shared\/coast-world(\.json)?|shared\/quest-sites|api\/quests\/[^"']*)["']/m;
    const offenders = sources(SRC).filter(path => data.test(readFileSync(path, "utf8")));
    assert.deepEqual(offenders.map(path => path.slice(SRC.length + 1)), []);
});

test("a refused quest action is told to the player as a sentence", () => {
    // The server words every refusal (api/quests/_refusals.ts, tested there); the client shows what it is sent.
    assert.equal(questRefusal({ ok: false, reason: "wrong-place", error: "You are not there yet." }), "You are not there yet.");
    assert.match(questRefusal({ ok: false, reason: "something-new" }), /could not be done/, "a reply with no words still says something");
});

test("a sector has a quest step when a quest can be advanced, remade or taken there", () => {
    const line = (patch: Partial<QuestLine>): QuestLine => ({
        id: "q", series: "s", title: "Q", world: "coast", marks: 1, stages: 6, state: "active",
        needLevel: 50, needMarks: 0, giver: "keeper", giverName: "Keeper", ...patch,
    });
    const list = (...lines: QuestLine[]): QuestLinesList => ({ ok: true, marks: 0, lines, sites: [], coast: { level: 50, boat: true, region: 1 } });
    const at = (sector: number) => ({ sector, sectorName: `Sector ${sector}` });
    const step = { index: 3, kind: "gather" as const, text: "Harvest.", place: at(102) };

    assert.equal(questStepHere(list(line({ stage: step })), 102), true);
    assert.equal(questStepHere(list(line({ stage: step })), 105), false);
    assert.equal(questStepHere(list(line({ stage: { ...step, place: at(107) }, remake: { stageKey: "order", place: at(105), inputs: [], output: { itemId: "x", name: "X", count: 1 } } })), 105), true);
    assert.equal(questStepHere(list(line({ state: "open", offerAt: at(101) })), 101), true);
    assert.equal(questStepHere(list(line({ state: "done", stage: step })), 102), false);
    assert.equal(questStepHere(list(line({ stage: step })), null), false, "a town is no sector");
    assert.equal(questStepHere(null, 102), false);
});

test("the coast's map is fetched once, and a failed fetch is tried again", async () => {
    const original = globalThis.fetch;
    let calls = 0, fail = true;
    globalThis.fetch = (async () => {
        calls += 1;
        if (fail) throw new Error("offline");
        return new Response(JSON.stringify({
            version: "v", space: { layoutVersion: "v", chunks: [{ sector: 101, x: 0, y: 0, size: 12 }], roads: [] },
            atlas: { width: 1, height: 1, image: "a.webp" }, regions: [], points: [], roads: [], sectors: { 101: { name: "Saltstair Slip" } },
        }), { status: 200 });
    }) as typeof fetch;
    try {
        assert.equal(await loadCoastWorld(), null);
        fail = false;
        const world = await loadCoastWorld();
        assert.equal(world?.version, "v", "the failure was not remembered");
        assert.equal(world?.space.chunks[0]?.name, "Saltstair Slip");
        assert.equal(await loadCoastWorld(), world);
        assert.equal(calls, 2, "a good answer is kept for the session");
    } finally {
        globalThis.fetch = original;
    }
});

test("an incomplete journal stays retryable until the list and the Coast agree", async t => {
    const coast = { level: 80, region: 1, boat: true };
    const valid = { ok: true, marks: 0, lines: [], sites: [], coast };
    let reply: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(reply));
    for (reply of [
        { ...valid, ok: "yes" }, { ...valid, coast: null }, { ...valid, sites: undefined },
        { ...valid, lines: [null] }, { ...valid, sites: [null] },
        { ...valid, coast: { ...coast, places: {} } },
        { ...valid, coast: { ...coast, places: [{ sector: 102, questIds: {} }] } },
        { ...valid, lines: [{ id: "errand", state: "active", title: "Errand", talk: {} }] },
    ]) assert.equal(await loadQuestLines("Vale"), null);
    reply = valid;
    assert.deepEqual(await loadQuestLines("Vale"), valid);
});

test("a malformed quest reply cannot report a completed action or render an object as text", async t => {
    let reply: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(reply));
    for (reply of [{ ok: "yes" }, { ok: false, error: { message: "Interrupted" } }, {}]) {
        const result = await questLineAction("Vale", "advance", "errand");
        assert.equal(result.ok, false);
        assert.equal(typeof questRefusal(result), "string");
    }
});

test("a new quest payout needs the claimant's save, while a replay only refreshes progress", async t => {
    const paid = { ok: true, id: "errand", character: { name: "Vale" }, _saveVersion: 8 };
    let data: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(data));
    const claim = () => questLineAction("vale", "claim", "errand");
    for (data of [
        { ok: true }, { ...paid, _saveVersion: 0 }, { ...paid, _saveVersion: undefined },
        { ...paid, character: { name: "Birch" } }, { ...paid, id: "someone-else" },
    ]) {
        const result = await claim();
        assert.equal(result.ok, false);
        assert.equal(result.character, undefined);
    }
    data = paid;
    assert.deepEqual(await claim(), paid);
    data = { ok: true, id: "errand", replayed: true, marks: 2 };
    assert.deepEqual(await claim(), data);
});

test("a Coast reply confirms that worker's next step or a recorded replay", async t => {
    const valid = { ok: true, coastWork: { mender: 2 }, character: { name: "Vale" }, _saveVersion: 12 };
    let data: unknown = valid;
    const calls: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
        calls.push(JSON.parse(String(init.body)));
        return Response.json(data);
    });
    const work = () => doCoastWork("Vale", "mender", 1, "Lace the loop", 3);
    assert.deepEqual(await work(), valid);
    assert.deepEqual(calls, [{ playerName: "Vale", action: "work", questId: "mender", step: 1, choice: "Lace the loop" }]);
    for (data of [
        { ok: true }, { ...valid, coastWork: { courier: 3 } }, { ...valid, character: { name: "Moss" } },
        { ...valid, character: undefined }, { ...valid, _saveVersion: 0 },
        ...[0, 1, 2.5, 3, 4, "2"].map(mender => ({ ...valid, coastWork: { mender } })),
        { ok: true, coastWork: { mender: 4 } },
    ]) assert.equal((await work()).ok, false);
    data = { ok: true, coastWork: { mender: 3 } };
    assert.deepEqual(await work(), data);
    data = { ok: false, error: "Look at the loose loop." };
    assert.deepEqual(await work(), data);
});


test("quest steps confirm the current quest, step and player save before closing the card", async t => {
    let data: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(data));
    const receipt = { ok: true, id: "errand", advanced: true, stage: 2, character: { name: "Vale" }, _saveVersion: 12 };
    const advance = () => questLineAction("vale", "advance", "errand", { expectedStage: 1 });
    for (data of [{ ok: true }, { ...receipt, id: "other" }, { ...receipt, stage: 3 },
        { ...receipt, character: undefined }, { ...receipt, advanced: false }, { ...receipt, character: { name: "Cedar" } }]) {
        assert.equal((await advance()).ok, false);
    }
    data = receipt;
    assert.deepEqual(await advance(), receipt);
    data = { ...receipt, ok: false, error: "Try an earlier step." };
    assert.deepEqual((await advance()).character, receipt.character, "a wrong answer may move the player back");
});

test("an inspected clue must match the requested clue and return readable lines", async t => {
    let data: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(data));
    const inspect = () => questLineAction("vale", "examine", "errand", { expectedStage: 1, clueKey: "letter" });
    const answer = { ok: true, id: "errand", stage: 1, advanced: false, clue: "letter",
        talk: [{ speaker: "", text: "Return to the pier." }], character: { name: "Vale" }, _saveVersion: 4 };
    for (data of [{ ...answer, clue: "ledger" }, { ...answer, talk: [null] }, { ...answer, talk: [{ text: {} }] },
        { ...answer, character: undefined }, { ...answer, stage: 2 }]) {
        assert.equal((await inspect()).ok, false);
    }
    data = answer;
    assert.equal((await inspect()).ok, true);
    data = { ...answer, character: undefined, _saveVersion: undefined, again: true };
    assert.equal((await inspect()).ok, true);
});
