import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultWarfrontLadderPlan, WARFRONT_LADDER_RULES } from "../../../shared/warfront-ladder-plan";
import { readPetLadderMode, rememberPetLadderMode } from "./pet-ladder-mode";
import {
    challengeLadder, clearLadderNotify, fetchLadder, getLadderOffer, setLadderDefense,
    toClientPet, toClientWarfrontSlot, type LadderPet,
} from "./pet-ladder-client";

test('ladder replay preserves sealed progression metadata and its speed reference', () => {
    const pet: LadderPet = {
        id: 'owned', name: 'Companion', rarity: 'rare', level: 30, hp: 550, attack: 70,
        defense: 50, speed: 80, element: 'Wind', jutsus: [], speciesBalanceVersion: 1,
        growthVersion: 2, growthBaseStats: { hp: 300, attack: 40, defense: 30, speed: 50 },
        growthAllocation: { vitality: 10, power: 20, guard: 0, agility: 30 },
    };
    const original = structuredClone(pet);
    for (const projected of [toClientPet(pet), toClientWarfrontSlot({ pet, role: 'assassin' }).pet]) {
        for (const key of ['speciesBalanceVersion', 'growthVersion', 'growthBaseStats', 'growthAllocation'] as const) {
            assert.deepEqual(projected[key], pet[key], key);
        }
        assert.notEqual(projected.growthBaseStats, pet.growthBaseStats);
    }
    assert.deepEqual(pet, original);
    const legacy = { ...pet };
    delete legacy.speciesBalanceVersion;
    delete legacy.growthVersion;
    delete legacy.growthBaseStats;
    delete legacy.growthAllocation;
    const replay = toClientPet(legacy);
    for (const key of ['speciesBalanceVersion', 'growthVersion', 'growthBaseStats', 'growthAllocation']) {
        assert.equal(Object.hasOwn(replay, key), false, key);
    }
});

test("ladder standings require an intact team and the requested mode, but allow an unranked player", async t => {
    const pet = { name: "Pebble", element: "Earth", rarity: "standard", level: 12 };
    const you = { rank: null, hasDefense: false, defense: null, defensePetIds: null, challengesLeft: 10, band: 10 };
    const view = { mode: "tactical", total: 0, ladder: [], you, notifications: [] };
    let data: unknown = view;
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        assert.ok(init.signal);
        return Response.json(data);
    });
    const load = () => fetchLadder("Moss", "tactical");
    assert.deepEqual(await load(), view);
    const sealed = { ...you, hasDefense: true, defense: Array(4).fill(pet), defensePetIds: ["a", "b", "c", "d"] };
    data = { ...view, you: sealed };
    assert.deepEqual((await load()).you, sealed);
    for (data of [null, {}, { ...view, mode: "coliseum" }, { ...view, notifications: [null] },
        { ...view, total: 1, ladder: [null] }, { ...view, you: { ...sealed, defensePetIds: ["a", "b", "b", "d"] } },
        { ...view, you: { ...sealed, warfrontPlan: {} } }, { ...view, you: { ...you, challengesLeft: -1 } }]) {
        await assert.rejects(load(), /Pet Ladder/);
    }
});

test("an uncertain challenge is never repeated and a damaged replay never discards a confirmed result", async t => {
    const won = { mode: "tactical", won: true, rank: 1, challengesLeft: 8, targetId: "ai:2" };
    let data: unknown;
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        calls++;
        assert.ok(init.signal);
        assert.equal(JSON.parse(String(init.body)).warfrontRules, WARFRONT_LADDER_RULES);
        if (data === undefined) throw new Error("Disconnected");
        if (data === null) return new Response("not JSON");
        return Response.json(data);
    });
    const send = () => challengeLadder("Moss", "tactical", "ai:2");
    for (data of [undefined, null, {}, { ...won, targetId: "ai:4" }, { ...won, challengesLeft: undefined }]) {
        await assert.rejects(send(), /Reload the ladder/);
    }
    assert.equal(calls, 5);
    for (const replay of [undefined, { kind: "warfront", seed: 1 }, { kind: "tactical", seed: -12 }]) {
        data = { ...won, replay };
        assert.deepEqual(await send(), { ...won, replay: { kind: "unavailable" } });
    }
    data = { ...won, replay: { kind: "tactical", seed: 14 } };
    assert.deepEqual(await send(), data);
    assert.equal(calls, 9);
});

test("an incomplete offer, save, or notification reply stays recoverable", async t => {
    const plan = defaultWarfrontLadderPlan();
    const pet = { name: "Pebble", element: "Earth", rarity: "standard", level: 12 };
    const foe = { id: "ai:1", kind: "ai", name: "Mist", rank: null, summary: Array(4).fill(pet) };
    let data: unknown = {};
    t.mock.method(globalThis, "fetch", async () => Response.json(data));
    const save = () => setLadderDefense("Moss", "tactical", ["a", "b", "c", "d"], { warfrontPlan: plan });
    const opponents = () => getLadderOffer("Moss", "tactical");
    await assert.rejects(clearLadderNotify("Moss"));
    await assert.rejects(save());
    for (data of [{}, { offer: [] }, { offer: [foe, foe] }, { offer: [{ ...foe, summary: [null] }] }]) {
        await assert.rejects(opponents());
    }
    data = { offer: [foe] };
    assert.deepEqual(await opponents(), data);
    data = { ok: true, defense: foe.summary, warfrontPlan: plan };
    assert.deepEqual(await save(), data);
    data = { ok: true };
    assert.deepEqual(await clearLadderNotify("Moss"), data);
});

test("ranked navigation follows the selected tab even when session storage rejects writes", () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    const storage = new Map<string, string>();
    const enable = () => Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true, value: { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) },
    });
    try {
        enable();
        assert.equal(readPetLadderMode(), "coliseum");
        rememberPetLadderMode("tactical");
        assert.equal(storage.get("petLadder.mode"), "tactical");
        Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new Error("blocked"); } });
        assert.equal(readPetLadderMode(), "coliseum");
        rememberPetLadderMode("tactical");
        assert.equal(readPetLadderMode(), "tactical");
        rememberPetLadderMode("coliseum");
        assert.equal(readPetLadderMode(), "coliseum");
    } finally {
        enable();
        rememberPetLadderMode("coliseum");
        if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
        else Reflect.deleteProperty(globalThis, "sessionStorage");
    }
});
