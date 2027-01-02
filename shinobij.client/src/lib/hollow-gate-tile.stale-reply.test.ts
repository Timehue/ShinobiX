import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { HollowGateShrineRun } from "../types/character";
import { resolveHollowGateTile, type HollowGateEventModal } from "./hollow-gate-tile";

// A player's writes are stored in order, but their replies can land in any
// order. When a later write's save version is adopted first, an earlier reply's
// commit is refused as stale and returns false, yet the server has already
// resolved the event (lib/player-save-coordinator reads the stored save back).
// The Hollow Gate run lives in the screen, not in that save, so the screen must
// still record what the server did.

async function resolveChest(commitAccepted: boolean) {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({
        ok: true, reward: { currencies: { ryo: 5 } }, character: { name: "shinobi" }, _saveVersion: 4,
        runState: { keys: 0, torch: 5, threat: 0, secondWindArmed: false },
    }), { status: 200 })) as typeof fetch;
    try {
        const tile = { kind: "chest", terrain: "room_floor" } as HollowGateShrineRun["tiles"][number];
        // A later tile event already set these counters before this reply landed.
        let run = { floor: 1, width: 15, height: 11, playerX: 2, playerY: 1,
            runToken: "token", keys: 1, torch: 3, tiles: Array.from({ length: 165 }, () => tile),
        } as HollowGateShrineRun;
        let modal: HollowGateEventModal = null;
        const commits: number[] = [];
        await resolveHollowGateTile(tile, 2, 1, {
            character: { name: "shinobi" } as never,
            hollowGateRun: run,
            setHollowGateRun: (value) => { run = typeof value === "function" ? value(run)! : value!; },
            setHollowGateEvent: (value) => { modal = typeof value === "function" ? value(modal) : value; },
            setHollowGateHiddenChamber: () => undefined,
            onVersionedCharacter: (_character, version) => { commits.push(Number(version)); return commitAccepted; },
            pushHollowGateLog: () => undefined,
            buildHollowGateRunSummary: () => "",
            startHollowGateBattle: () => undefined,
            leaveHollowGateShrine: () => undefined,
        });
        return { run, modal: modal as HollowGateEventModal, commits };
    } finally {
        globalThis.fetch = originalFetch;
    }
}

test("a tile event whose reply is refused as stale is still resolved and still opens", async () => {
    const { run, modal, commits } = await resolveChest(false);
    assert.deepEqual(commits, [4]);
    assert.equal(run.tiles[1 * 15 + 2].resolved, true, "the tile must not stay live to fire again");
    assert.equal(modal?.title, "Shrine Offering Chest");
    // The refused reply's counters are older than the ones already shown.
    assert.equal(run.keys, 1);
    assert.equal(run.torch, 3);
});

test("an accepted tile event reply sets the server's run counters", async () => {
    const { run, modal } = await resolveChest(true);
    assert.equal(run.tiles[1 * 15 + 2].resolved, true);
    assert.equal(modal?.title, "Shrine Offering Chest");
    assert.equal(run.keys, 0);
    assert.equal(run.torch, 5);
});

test("the shrine relic bar, befriend, dungeon and rift-card settles finish on a stale refusal", () => {
    const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
    const bar = read("../components/HollowGateShardBar.tsx");
    const confirmation = read("./hollow-gate-consumable-confirmation.ts");
    // A stale character receipt still displays a paid relic on its original
    // floor, while a newer floor/run must retain its current projection.
    assert.match(bar, /activateHollowGateConsumable\(id,/);
    assert.match(confirmation, /confirm\.onVersionedCharacter\(\{ \.\.\.result\.character, hollowGateRun: nextRun \}, result\._saveVersion\);\s*if \(!sameFloor\) return;/);
    assert.doesNotMatch(confirmation, /if\s*\([^\n]*confirm\.onVersionedCharacter/);
    assert.match(confirmation, /const latest = current\.run;/);
    assert.match(confirmation, /latest\.runToken === run\.runToken && latest\.floor === run\.floor/);
    assert.match(confirmation, /confirm\.setRun\(nextRun\);/);
    const tile = read("./hollow-gate-tile.ts");
    assert.match(tile, /onVersionedCharacter\(befriended\.character, befriended\.saveVersion\);\s*pushHollowGateLog\(/);
    assert.doesNotMatch(tile, /if \(!adoptServerEvent\(/);
    const dungeon = read("../screens/Dungeon.tsx");
    assert.doesNotMatch(dungeon, /no-longer-active save session/);
    assert.match(dungeon, /onVersionedCharacter\(result\.character as Character, result\._saveVersion\)\) return null;/);
    assert.match(dungeon, /submitShowdownTurn\(character\.name, sessionId, commands, expectedRound\)/);
    const app = read("../App.tsx");
    const dungeonActions = read("./dungeon-actions.ts");
    assert.match(app, /useDungeonActions\(\{/);
    assert.match(app, /enter: \(event, token, returnScreen\) => \{\s*setActiveDungeonRunToken\(token\)/);
    assert.match(dungeonActions, /await mutateDungeonRunServer\(character\.name, "start", '', ELEMENTAL_DUNGEONS\[element\]\.id, relayCode\);\s*if \(!request\.owns\(\)\) return;/);
    assert.match(dungeonActions, /const applied = commitVersionedCharacter\(result\.character, result\._saveVersion\);\s*if \(!request\.here\(result\.token\) \|\| \(!applied && current\(\)\.run !== result\.token\)\) return;\s*enter\(dungeonEventForRun\(/);
    assert.match(app, /finishHollowGateCardAmbushFlow\(\{ character, binding: hollowGateCardAmbush,/);
    assert.match(app, /commitCharacter: commitVersionedCharacter, setRun: setHollowGateRun,/);
    const cardReturn = read('./hollow-gate-card-return.ts');
    assert.match(cardReturn, /if \(!settled\.ok \|\| !settled\.character\) throw new Error\(/);
    assert.match(cardReturn, /params\.commitCharacter\(settled\.character, settled\._saveVersion\);\s*params\.closeMatch\(\);/);
});

test("Berserker's Gamble seals early exits but releases the exit after a guardian victory", async () => {
    const exit = { kind: "exit", terrain: "room_floor" } as HollowGateShrineRun["tiles"][number];
    async function leave(floor: number, cleared = false, depthCap?: number, variant?: HollowGateShrineRun["variant"]) {
        let modal: HollowGateEventModal = null;
        const run = {
            floor, depthCap, variant, runToken: "token", width: 2, height: 1,
            chosenAugment: { id: "berserkers-gamble", label: "Berserker's Gamble", rarity: "rare", description: "" },
            tiles: [exit, { kind: "boss", resolved: cleared }],
        } as HollowGateShrineRun;
        await resolveHollowGateTile(exit, 0, 0, {
            character: { name: "shinobi" } as never, hollowGateRun: run,
            setHollowGateRun: () => undefined,
            setHollowGateEvent: value => { modal = typeof value === "function" ? value(modal) : value; },
            setHollowGateHiddenChamber: () => undefined,
            onVersionedCharacter: () => true,
            pushHollowGateLog: () => undefined, buildHollowGateRunSummary: () => "",
            startHollowGateBattle: () => undefined, leaveHollowGateShrine: () => undefined,
        });
        return modal as HollowGateEventModal;
    }
    async function options(floor: number, cleared = false, depthCap?: number) {
        return (await leave(floor, cleared, depthCap))?.choices.map(choice => choice.label);
    }
    assert.match((await leave(5, true))!.body, /need another Hollow Gate Key/);
    const event = await leave(1, true, undefined, { id: "event-festival" });
    assert.match(event!.body, /current entry cost/);
    assert.doesNotMatch(event!.body, /need another Hollow Gate Key/);
    assert.match((await leave(1, true, undefined, { id: "rift-legacy-echo" }))!.body, /uses no Hollow Gate Key/);
    assert.deepEqual(await options(1), ["Press on"]);
    assert.deepEqual(await options(5), ["Press on"]);
    assert.deepEqual(await options(5, true), ["Leave shrine", "Step back"]);
    assert.deepEqual(await options(6, false, 10), ["Leave shrine", "Step back"]);
});

async function lockedDoor() {
    const tile = { kind: "locked", terrain: "room_floor" } as HollowGateShrineRun["tiles"][number];
    const commits: number[] = [];
    let active = true;
    let event: HollowGateEventModal = null;
    const log: string[] = [];
    const run = { runToken: "gate-tide", tiles: [tile], floor: 1, keys: 1, width: 1, height: 1 } as HollowGateShrineRun;
    await resolveHollowGateTile(tile, 0, 0, {
        character: { name: "Sleet", pets: [] } as never, hollowGateRun: run,
        setHollowGateRun: () => undefined, setHollowGateHiddenChamber: () => undefined,
        setHollowGateEvent: change => { event = typeof change === "function" ? change(event) : change; },
        onVersionedCharacter: (_, version) => { commits.push(Number(version)); return true; },
        isCurrentRun: () => active, pushHollowGateLog: line => log.push(line),
        buildHollowGateRunSummary: () => "", startHollowGateBattle: () => undefined, leaveHollowGateShrine: () => undefined,
    });
    commits.length = 0;
    return { commits, log, modal: () => event, leave: () => { active = false; },
        next: (room: HollowGateEventModal) => { event = room; } };
}

const petFound = { id: "reed", name: "Reed", rarity: "rare", level: 1, hp: 40, attack: 10, defense: 8, speed: 11 };
const doorReply = { ok: true, character: { name: "Sleet" }, _saveVersion: 6,
    runState: { keys: 0, torch: 4, threat: 1, secondWindArmed: false }, lockedResult: { outcome: "pet", pet: petFound, petToken: "sealed-companion" } };
const recruited = { ok: true, character: { name: "Sleet", pets: [] }, _saveVersion: 7,
    destination: "sanctuary", pet: petFound, replayed: false };

test("a sealed companion accepts one click and a late reply cannot close a different room", async t => {
    let requests = 0;
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    t.mock.method(globalThis, 'fetch', async (url: string) => {
        if (url.endsWith('/event')) return Response.json(doorReply);
        requests++;
        await wait;
        return Response.json(recruited);
    });
    const room = await lockedDoor();
    const [bind, leave] = room.modal()!.choices;
    const pending = bind.onSelect();
    bind.onSelect();
    leave.onSelect();
    const busy = room.modal()?.pending;
    const next = { kind: "chest", title: "New room", body: "", choices: [] } as const;
    room.next({ ...next, choices: [] });
    release();
    await pending;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests, 1);
    assert.equal(busy, true);
    assert.deepEqual(room.commits, [7]);
    assert.equal(room.modal()?.title, next.title);
    assert.match(room.log.at(-1)!, /Sanctuary/);
});

test("a damaged recruitment keeps the same offer open and a departed run ignores the reply", async t => {
    let reply: unknown = { ...recruited, _saveVersion: undefined };
    const tokens: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
        if (url.endsWith('/event')) return Response.json(doorReply);
        tokens.push(JSON.parse(String(options.body)).token);
        return Response.json(reply);
    });
    const room = await lockedDoor();
    await room.modal()!.choices[0].onSelect();
    assert.match(room.modal()?.error ?? "", /confirm/i);
    assert.equal(room.modal()?.pending, false);
    assert.deepEqual(room.commits, []);
    reply = recruited;
    await room.modal()!.choices[0].onSelect();
    assert.equal(room.modal(), null);
    assert.deepEqual(room.commits, [7]);
    assert.deepEqual(tokens, ["sealed-companion", "sealed-companion"]);

    const gone = await lockedDoor();
    const pending = gone.modal()!.choices[0].onSelect();
    gone.leave();
    await pending;
    assert.deepEqual(gone.commits, []);
    assert.equal(gone.log.some(line => line.includes('joined you')), false);
});

test("a replay of a historical door offers Continue without sending a recruitment request", async t => {
    const calls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
        calls.push(url);
        return Response.json({ ...doorReply, alreadyReported: true });
    });
    const room = await lockedDoor();
    assert.deepEqual(room.modal()!.choices.map(c => c.label), ["Continue"]);
    room.modal()!.choices[0].onSelect();
    assert.equal(room.modal(), null);
    assert.deepEqual(calls, ["/api/hollow-gate/event"]);
});
