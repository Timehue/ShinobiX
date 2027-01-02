import assert from "node:assert/strict";
import { test } from "node:test";
import type { Character, HollowGateEventConfig, HollowGateShrineRun } from "../types/character";
import { resolveHollowGateServerEvent } from "./hollow-gate-event-api";
import { hollowGateRunSummary } from "./hollow-gate-summary";
import { resolveHollowGateTile, type HollowGateEventModal } from "./hollow-gate-tile";

const params = { token: "gaterun001", playerName: "Sleet", action: "chest", nodeId: "floor:2:tile:0" } as const;
const counters = { keys: 1, torch: 10, threat: 12, secondWindArmed: false };
const hero = { name: "Sleet", hp: 21, maxHp: 100, hollowGateRun: { runToken: params.token } };
const chest = {
    ok: true, character: hero, _saveVersion: 6, action: params.action, nodeId: params.nodeId, runToken: params.token,
    reward: { currencies: { ryo: 25 } }, runState: counters,
};

test("an event needs the right character, version, action, node and run before the tile resolves", async t => {
    let reply: unknown = chest;
    t.mock.method(globalThis, "fetch", async () => Response.json(reply));
    assert.deepEqual(await resolveHollowGateServerEvent(params), chest);
    // Earlier replies carried the binding in the character instead of the envelope.
    reply = { ok: true, character: hero, _saveVersion: 6, reward: chest.reward, runState: counters };
    assert.equal((await resolveHollowGateServerEvent(params)).ok, true);
    for (const patch of [
        { ok: "yes" }, { action: "trap" }, { nodeId: "floor:1:tile:0" }, { runToken: "another" },
        { character: { ...hero, name: "Rose" } }, { _saveVersion: -1 }, { _saveVersion: undefined },
        { character: { ...hero, hollowGateRun: { runToken: "another" } } },
        { runState: { ...counters, torch: 11 } }, { runState: { ...counters, keys: -1 } },
        { runState: { ...counters, threat: 1.5 } }, { runState: { ...counters, secondWindArmed: "false" } },
        { ended: true }, { revived: true }, { reward: { currencies: { ryo: -5 } } },
    ]) {
        reply = { ...chest, ...patch };
        assert.equal((await resolveHollowGateServerEvent(params)).ok, false, JSON.stringify(patch));
    }
});

async function step(kind: "trap" | "chest" | "locked" | "exit", reply: unknown, torch = 9, variant?: HollowGateShrineRun["variant"]) {
    const tile = { kind, revealed: true, resolved: false };
    const character = hero as Character;
    const original = {
        floor: 2, width: 2, height: 1, playerX: 0, playerY: 0, keys: 1, torch, threat: 12, variant,
        runToken: params.token, tiles: [tile, { kind: "trap", revealed: true, resolved: true }], completed: false,
    } as HollowGateShrineRun;
    let run: HollowGateShrineRun | null = original;
    let modal: HollowGateEventModal = null;
    const log: string[] = [], commits: number[] = [], exits: boolean[] = [];
    const fetch = globalThis.fetch;
    globalThis.fetch = async () => Response.json(reply);
    try {
        await resolveHollowGateTile(tile, 0, 0, {
            character, hollowGateRun: run,
            setHollowGateRun: change => { run = typeof change === "function" ? change(run) : change; },
            setHollowGateEvent: change => { modal = typeof change === "function" ? change(modal) : change; },
            onVersionedCharacter: (_character, version) => { commits.push(Number(version)); return true; },
            pushHollowGateLog: line => log.push(line),
            buildHollowGateRunSummary: () => hollowGateRunSummary(character, original),
            setHollowGateHiddenChamber: () => {}, startHollowGateBattle: () => {},
            leaveHollowGateShrine: opts => exits.push(!!opts?.death),
        });
    } finally { globalThis.fetch = fetch; }
    return { run, modal: modal as HollowGateEventModal, log: log.join("\n"), commits, exits };
}

const fatal = { ...chest, action: "trap", reward: {}, damage: 33, ended: true, revived: false,
    character: { name: hero.name, hp: 0, maxHp: 100, hospitalized: true } };

test("a fatal trap reports zero HP and the earlier trap survived on this floor", async () => {
    const { modal, exits, commits } = await step("trap", fatal);
    assert.match(modal!.body, /HP remaining: 0 \/ 100/);
    assert.match(modal!.body, /Traps survived: 1/);
    assert.match(modal!.body, /FLOOR SUMMARY/);
    assert.deepEqual(commits, [6]);
    modal!.choices[0].onSelect();
    assert.deepEqual(exits, [true]);
});

test("a fatal locked door shows the same result and Second Wind keeps the run open", async () => {
    const door = await step("locked", { ...fatal, action: "locked-door", lockedResult: { outcome: "trap" } });
    assert.match(door.modal!.body, /HP remaining: 0 \/ 100/);
    door.modal!.choices[0].onSelect();
    assert.deepEqual(door.exits, [true]);
    const saved = await step("trap", { ...fatal, ended: false, revived: true, character: { ...hero, hp: 50 } });
    assert.equal(saved.modal?.title, "Second Wind");
    saved.modal!.choices[0].onSelect();
    assert.deepEqual(saved.exits, []);
    assert.ok(saved.run.tiles[0].resolved);
});

test("unconfirmed traps, doors and chests never resolve, count loot or claim a key was spent", async () => {
    for (const [kind, reply] of [
        ["chest", { ok: true }], ["locked", { ...chest, action: "locked-door", lockedResult: { outcome: "bogus" } }],
        ["trap", { ...fatal, revived: true }], ["trap", { ...fatal, damage: "bad" }],
        ["trap", { ...fatal, character: hero }], ["chest", { ...chest, reward: { currencies: {} } }],
    ] as const) {
        const result = await step(kind, reply);
        assert.equal(result.modal, null);
        assert.equal(result.run.tiles[0].resolved, false);
        assert.deepEqual(result.commits, []);
        assert.doesNotMatch(result.log, /You spend a Shrine Key|Chest opened/);
    }
});

test("chest messages honor remaining torch capacity and do not announce a second credit", async () => {
    assert.match((await step("chest", chest, 8)).log, /\+2 Torch/);
    assert.match((await step("chest", chest)).log, /\+1 Torch/);
    assert.doesNotMatch((await step("chest", chest, 10)).log, /\+\d+ Torch/);
    const prior = await step("chest", { ...chest, alreadyReported: true }, 8);
    assert.match(prior.log, /already|previous/i);
    assert.doesNotMatch(prior.log, /\+\d+ Torch/);
});

test("returning to a resolved trap never invents another hit and a recent death still reports zero", async () => {
    const prior = await step("trap", { ...fatal, character: hero, ended: false, damage: undefined, alreadyReported: true });
    assert.match(prior.modal!.body, /already been triggered/);
    assert.doesNotMatch(prior.modal!.body, /0 HP damage|undefined/);
    const again = await step("trap", { ...fatal, runState: undefined, alreadyReported: true });
    assert.match(again.modal!.body, /HP remaining: 0 \/ 100/);
    assert.deepEqual(again.commits, [6]);
});

test("the exit shows the recorded reentry terms and does not guess the price for an older event", async () => {
    const exit = (variant?: HollowGateEventConfig) => step("exit", null, 5, variant);
    assert.match((await exit()).modal!.body, /need another Hollow Gate Key/);
    assert.match((await exit({ id: "gate-festival", keyCost: 0 })).modal!.body, /event uses no Hollow Gate Key/);
    assert.match((await exit({ id: "gate-festival", keyCost: 1 })).modal!.body, /need another Hollow Gate Key/);
    assert.doesNotMatch((await exit({ id: "gate-festival" })).modal!.body, /another Hollow Gate Key/);
    assert.doesNotMatch((await exit({ id: "gate-festival", keyCost: -1 })).modal!.body, /another Hollow Gate Key|event uses no/);
    for (const keyCost of [0, 1, undefined]) {
        const result = await exit({ id: "gate-festival", keyCost });
        assert.match(result.modal!.body, /Check the event listing/);
        assert.deepEqual(result.commits, []);
    }
});
