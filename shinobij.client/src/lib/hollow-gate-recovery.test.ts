import { afterEach, describe, it } from "node:test";
import { strict as assert } from "node:assert";
import type { Character, HollowGateShrineRun, HollowGateTile } from "../types/character";
import { enterHollowGateShrineFlow, recoverHollowGateRunOnBoot } from "./hollow-gate-entry";
import { generateHollowGateShrineRun } from "./hollow-gate-dungeon";
import {
    fetchHollowGateResume,
    hollowGateBoardManifest,
    hollowGateBoardMatchesManifest,
    hollowGateResolvedTileIndex,
    hollowGateResumeVariant,
    rebuildHollowGateRun,
    recoverHollowGateRun,
    type HollowGateResumeState,
    type HollowGateSealedManifest,
} from "./hollow-gate-recovery";
import { computeHollowGateVisible } from "./hollow-gate-visibility";
import { markHollowGateSeen } from "./hollow-gate-path";

/*
 * A reload mid-run drops the drawn board, because the save holds only the
 * server's projection. These pin the rebuild from the server's sealed run: the
 * same floor from the run's seed, every cleared tile, the path walked, the map
 * memory, the chosen augment and the open fight.
 */

const SEED = "recovery-seed-7f3a";
const OFFERS = [
    { id: "keen-edge", label: "Keen Edge", description: "", rarity: "common" as const },
    { id: "greedy-pact", label: "Greedy Pact", description: "", rarity: "rare" as const, riskLabel: "Enemies +30% power" },
];

function sealed(run: HollowGateShrineRun, floor: number): HollowGateSealedManifest {
    return { floor, width: run.width, height: run.height, spawn: { x: run.playerX, y: run.playerY }, ...hollowGateBoardManifest(run.tiles) };
}
const indexOfKind = (run: HollowGateShrineRun, kind: string, skip = 0) =>
    run.tiles.map((tile, index) => (tile.kind === kind ? index : -1)).filter((index) => index >= 0)[skip];
const walkableEmpty = (run: HollowGateShrineRun) =>
    run.tiles.map((tile, index) => (tile.kind === "empty" && tile.terrain !== "wall" && index !== run.playerY * run.width + run.playerX ? index : -1))
        .filter((index) => index >= 0);
function mask(size: number, indices: number[]): string {
    const bits = Array.from({ length: size }, () => "0");
    for (const index of indices) bits[index] = "1";
    return bits.join("");
}
function state(overrides: Partial<HollowGateResumeState> = {}): HollowGateResumeState {
    return {
        token: "token-live", seed: SEED, floorDepth: 5, floor: 3,
        chosenAugmentId: "greedy-pact", augmentOffers: OFFERS,
        position: null, keys: 2, torch: 6, threat: 28, wardSteps: 1, divinerUsed: false, secondWindArmed: true,
        resolvedEncounterIds: [], resolvedEventIds: [], visited: null, manifest: null,
        activeCombat: null, pendingAmbush: null, entryCurrencies: { ryo: 500 },
        ...overrides,
    };
}

it("a guardian defeated in an ambush stays cleared after reloading that floor only", () => {
    const floor = 5;
    const generated = generateHollowGateShrineRun(floor, undefined, SEED);
    const boss = indexOfKind(generated, "boss");
    assert.ok(boss >= 0);
    const rebuild = (id: string) => rebuildHollowGateRun(state({
        floor, resolvedEncounterIds: [id], manifest: sealed(generated, floor),
    }), generated);
    assert.equal(rebuild("5:boss:floor:5:ambush:threat-v12").tiles[boss].resolved, true);
    assert.equal(rebuild("5:ambush:floor:5:ambush:threat-v12").tiles[boss].resolved, false);
    assert.equal(rebuild("1:boss:floor:1:ambush:threat-v12").tiles[boss].resolved, false);
    assert.equal(generated.tiles[boss].resolved, false);
});

describe("Diviner's Eye map memory", () => {
    function corridor() {
        const run = generateHollowGateShrineRun(1, undefined, SEED);
        const width = 31, height = 21;
        const tiles: HollowGateTile[] = Array.from({ length: width * height }, (_, i) => ({
            kind: Math.floor(i / width) === 10 ? "empty" : "wall",
            terrain: Math.floor(i / width) === 10 ? "corridor_floor" : "wall",
            roomId: null, revealed: false, resolved: false,
        }));
        // The Eye must expose this distant trap, including after a reload.
        tiles[6 * width + 14] = { kind: "trap", terrain: "room_floor", roomId: 1, revealed: false, resolved: false };
        return { ...run, width, height, tiles, playerX: 2, playerY: 10 };
    }

    it("retains the full-floor reveal after walking 12 tiles out and back and reloading", () => {
        const generated = corridor();
        let walked = markHollowGateSeen({ ...generated, diviner: true });
        const eyeSteps = [2];
        for (const x of [...Array.from({ length: 12 }, (_, i) => i + 3), ...Array.from({ length: 12 }, (_, i) => 13 - i)]) {
            walked = markHollowGateSeen({ ...walked, playerX: x });
            eyeSteps.push(x);
        }
        const sensed = 6 * generated.width + 14;
        assert.equal(walked.tiles[sensed].seen, true);
        const resumed = rebuildHollowGateRun(state({
            floor: 1, divinerUsed: true, manifest: sealed(generated, 1), position: { x: 2, y: 10 },
            visited: mask(generated.tiles.length, [...eyeSteps, 26].map(x => 10 * generated.width + x)),
            divinerVisited: mask(generated.tiles.length, eyeSteps.map(x => 10 * generated.width + x)),
        }), generated);
        assert.equal(resumed.tiles[sensed].seen, true, "the sensed tile survives returning and reloading");
        assert.equal(resumed.tiles[sensed].revealed, true, "the trap remains exposed");
        assert.equal(resumed.tiles[sensed].resolved, false, "revealing a trap does not resolve it");
        assert.ok(resumed.tiles.every(tile => tile.seen && tile.revealed), "the entire floor stays mapped");
    });

    it("restores the whole floor without relying on legacy Eye path memory, but ignores inactive Eye memory", () => {
        const generated = corridor();
        for (const divinerVisited of [undefined, null, "1", "x".repeat(generated.tiles.length)]) {
            const resumed = rebuildHollowGateRun(state({ floor: 1, divinerUsed: true, divinerVisited }), generated);
            assert.equal(resumed.tiles[6 * generated.width + 2].seen, true);
            assert.ok(resumed.tiles.every(tile => tile.seen && tile.revealed));
        }
        const inactive = rebuildHollowGateRun(state({ floor: 1, divinerUsed: false,
            divinerVisited: "1".repeat(generated.tiles.length) }), generated);
        assert.equal(Boolean(inactive.tiles[6 * generated.width + 14].seen), false);
        assert.equal(inactive.tiles[6 * generated.width + 14].revealed, false);
    });
});

describe("hollow gate recovery — the board is the one the run sealed", () => {
    it('preserves a sealed event title and recovers legacy labels only from the matching variant', () => {
        const live = state({ variantId: 'rift-mirror-shard', variantLabel: 'Mirror-Shard Warden Rift', bossName: 'Mirror-Shard Warden' });
        assert.equal(hollowGateResumeVariant(live)?.label, 'Mirror-Shard Warden Rift');
        delete live.variantLabel;
        assert.equal(hollowGateResumeVariant(live)?.label, 'Mirror-Shard Warden Rift', 'legacy boardless Rift has its sealed boss identity');
        assert.equal(hollowGateResumeVariant(live, { id: live.variantId!, label: 'Original Trial', maxFloor: 3 })?.label, 'Original Trial');
        assert.equal(hollowGateResumeVariant(live, { id: 'other', label: 'Unrelated Trial', maxFloor: 3 })?.label, 'Mirror-Shard Warden Rift');
    });
    it("the seeded generator redraws the same floor, which is what recovery rests on", () => {
        const a = generateHollowGateShrineRun(3, undefined, SEED);
        const b = generateHollowGateShrineRun(3, undefined, SEED);
        assert.deepEqual(sealed(a, 3), sealed(b, 3));
        assert.equal(hollowGateBoardMatchesManifest(b, sealed(a, 3)), true);
        const other = generateHollowGateShrineRun(3, undefined, "a-different-seed");
        assert.equal(hollowGateBoardMatchesManifest(other, sealed(a, 3)), false);
    });

    it("parses resolved encounter and event ids to their tile on this floor only", () => {
        assert.equal(hollowGateResolvedTileIndex("3:battle:floor:3:tile:57", 3), 57);
        assert.equal(hollowGateResolvedTileIndex("3:beast:floor:3:tile:8", 3), 8);
        assert.equal(hollowGateResolvedTileIndex("event:3:shard-vein:floor:3:tile:91", 3), 91);
        assert.equal(hollowGateResolvedTileIndex("event:3:keeper:floor:3:tile:4", 3), 4);
        assert.equal(hollowGateResolvedTileIndex("2:battle:floor:2:tile:57", 3), -1, "another floor");
        assert.equal(hollowGateResolvedTileIndex("3:ambush:floor:3:ambush:threat-v9", 3), -1, "an ambush has no tile");
        assert.equal(hollowGateResolvedTileIndex("3:card:floor:3:ambush:threat-v2", 3), -1);
    });

    it("rebuilds cleared tiles, the walked path, map memory, position, augment and the open fight", () => {
        const generated = generateHollowGateShrineRun(3, undefined, SEED);
        const manifest = sealed(generated, 3);
        const battle = indexOfKind(generated, "battle");
        const withdrawn = indexOfKind(generated, "battle", 1);
        const chest = indexOfKind(generated, "chest");
        const spawn = generated.playerY * generated.width + generated.playerX;
        const here = walkableEmpty(generated)[0];
        const pet = { runId: "hgcombat-live", nodeId: `floor:3:tile:${withdrawn}`, floor: 3, kind: "battle" as const, mode: "pet" as const };
        const run = rebuildHollowGateRun(state({
            manifest,
            position: { x: here % generated.width, y: Math.floor(here / generated.width) },
            visited: mask(generated.tiles.length, [spawn, battle, here]),
            resolvedEncounterIds: [`3:battle:floor:3:tile:${battle}`, `2:battle:floor:2:tile:${chest}`, "3:ambush:floor:3:ambush:threat-v9"],
            resolvedEventIds: [`event:3:chest:floor:3:tile:${chest}`],
            activeCombat: pet,
        }), generated);

        assert.equal(run.floor, 3);
        assert.equal(run.width, generated.width);
        assert.deepEqual(run.tiles.map((tile) => [tile.kind, tile.terrain]), generated.tiles.map((tile) => [tile.kind, tile.terrain]), "the generated board, not a fallback");
        assert.equal(run.tiles[battle].resolved, true);
        assert.equal(run.tiles[chest].resolved, true);
        assert.equal(run.tiles[withdrawn].resolved, false, "a fight left alive stays open");
        assert.deepEqual([run.playerX, run.playerY], [here % generated.width, Math.floor(here / generated.width)]);
        for (const index of [spawn, battle, here]) assert.equal(run.tiles[index].revealed, true, `stepped on ${index}`);
        for (const index of [...computeHollowGateVisible({ ...generated, playerX: generated.playerX, playerY: generated.playerY })]) {
            assert.equal(run.tiles[index].seen, true, `the spawn's room is remembered (${index})`);
        }
        assert.equal(run.tiles.filter((tile) => tile.revealed).length >= 3, true);
        assert.deepEqual([run.keys, run.torch, run.threat, run.wardSteps, run.secondWindArmed], [2, 6, 28, 1, true]);
        assert.equal(run.chosenAugment?.id, "greedy-pact");
        assert.deepEqual(run.augmentOffers, OFFERS);
        assert.deepEqual(run.activeCombat, pet, "the duel keeps its mode");
        assert.equal(run.runToken, "token-live");
        assert.equal(run.serverSeed, SEED);
        assert.deepEqual(run.entryCurrencies, { ryo: 500 });
        assert.equal(run.completed, false);
        assert.equal(run.diviner, undefined);
    });

    it("a floor the generator no longer reproduces is rebuilt from the sealed manifest", () => {
        const generated = generateHollowGateShrineRun(2, undefined, SEED);
        const manifest = sealed(generated, 2);
        const battle = indexOfKind(generated, "battle");
        const tampered: HollowGateSealedManifest = { ...manifest, nodes: { ...manifest.nodes, [String(battle)]: "elite" } };
        const run = rebuildHollowGateRun(state({ floor: 2, manifest: tampered, position: tampered.spawn }), generated);
        assert.equal(run.tiles[battle].kind, "elite", "the sealed manifest wins");
        assert.equal(run.roomThemes, undefined);
        assert.deepEqual(hollowGateBoardManifest(run.tiles), { walkable: tampered.walkable, nodes: tampered.nodes }, "floor-seal will accept it unchanged");
        const wall = [...tampered.walkable].findIndex((bit) => bit === "0");
        assert.equal(run.tiles[wall].terrain, "wall");
        assert.equal(run.tiles.every((tile) => tile.terrain === "wall" || tile.terrain === "corridor_floor"), true);
        assert.deepEqual([run.playerX, run.playerY], [tampered.spawn.x, tampered.spawn.y]);
    });

    it("an unsealed floor (a reload right after a descend) stands at its spawn, ready to seal", () => {
        const generated = generateHollowGateShrineRun(4, undefined, SEED);
        const run = rebuildHollowGateRun(state({ floor: 4 }), generated);
        assert.deepEqual([run.playerX, run.playerY], [generated.playerX, generated.playerY]);
        assert.equal(run.tiles[generated.playerY * generated.width + generated.playerX].revealed, true);
        assert.equal(run.floor, 4);
    });

    it("a Diviner's Eye already used on this floor restores its full reveal", () => {
        const generated = generateHollowGateShrineRun(1, undefined, SEED);
        const run = rebuildHollowGateRun(state({ floor: 1, divinerUsed: true }), generated);
        assert.equal(run.diviner, true);
        assert.equal(run.tiles.every((tile) => tile.revealed || tile.secret), true, "encounters are unmasked without opening secret passages");
        assert.equal(run.tiles.every((tile) => tile.seen), true, "the far floor stays mapped");
        assert.equal(run.tiles[run.playerY * run.width + run.playerX + 1]?.seen, true, "the tile beside the player is sensed");
    });

    it("restores the Eye on legacy floor sizes, then keeps the next floor's fog", () => {
        for (const [width, height] of [[25, 17], [31, 21]]) {
            const variant = { id: "eye-recovery", label: "Shrine", maxFloor: 5, width, height };
            const generated = generateHollowGateShrineRun(1, variant, SEED);
            const manifest = sealed(generated, 1);
            const restored = rebuildHollowGateRun(state({ floor: 1, manifest, divinerUsed: true }), generated);
            assert.equal(restored.width, width);
            assert.equal(restored.height, height);
            assert.ok(restored.tiles.every(tile => tile.seen && (tile.revealed || tile.secret)));
            assert.deepEqual(restored.tiles.map(tile => tile.resolved), generated.tiles.map(tile => tile.resolved));
            const secret = generated.tiles.findIndex(tile => tile.secret && !tile.revealed);
            if (secret >= 0) assert.equal(restored.tiles[secret].revealed, false);
            const next = generateHollowGateShrineRun(2, variant, SEED);
            const descended = rebuildHollowGateRun(state({ floor: 2, divinerUsed: false, divinerVisited: "1".repeat(next.tiles.length) }), next);
            assert.equal(descended.diviner, undefined);
            assert.ok(descended.tiles.some(tile => !tile.seen && !tile.revealed), "the Eye never carries into the next floor");
        }
    });

    it("the detour a player already entered stays committed and the others stay sealed", () => {
        // 1×6 corridor: hub (0-1), trial wing 0 (2-3), treasure wing 1 (4), beast wing 2 (5).
        const tile = (wing?: number): HollowGateTile => ({ kind: "empty", terrain: "corridor_floor", roomId: null, revealed: false, resolved: false, ...(wing === undefined ? {} : { wing }) });
        const board: HollowGateShrineRun = {
            width: 6, height: 1, playerX: 0, playerY: 0, floor: 1, threat: 0, torch: 10, keys: 0, completed: false,
            tiles: [tile(), tile(), tile(0), tile(0), tile(1), tile(2)],
            wingThemes: { 0: "trial", 1: "treasure", 2: "beast" },
        };
        const entered = rebuildHollowGateRun(state({ floor: 1, visited: "110010", position: { x: 1, y: 0 } }), board);
        assert.equal(entered.committedDetour, 1);
        assert.deepEqual(entered.sealedWings, [2]);
        const trialOnly = rebuildHollowGateRun(state({ floor: 1, visited: "111100", position: { x: 3, y: 0 } }), board);
        assert.equal(trialOnly.committedDetour, null, "the trial wing never commits a detour");
        assert.deepEqual(trialOnly.sealedWings, []);
    });

    it("rebuilds an event gate on its own shape", () => {
        const live = state({ floor: 1, variantId: "event-festival", floorDepth: 2, floorWidth: 19, floorHeight: 13, bossName: "Lantern Oni" });
        const variant = hollowGateResumeVariant(live);
        assert.deepEqual(variant, { id: "event-festival", label: "Lantern Oni", maxFloor: 2, width: 19, height: 13, bossAiId: undefined, bossName: "Lantern Oni" });
        const run = rebuildHollowGateRun(live, generateHollowGateShrineRun(1, variant, SEED), variant);
        assert.equal(run.width, 19);
        assert.equal(run.variant?.bossName, "Lantern Oni");
        assert.equal(hollowGateResumeVariant(state()), undefined);
    });
});

describe("hollow gate recovery — the flow never starts or spends anything", () => {
    const originalFetch = globalThis.fetch;
    afterEach(() => { globalThis.fetch = originalFetch; });
    const respond = (status: number, body: unknown) => {
        globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
    };
    function harness() {
        const calls: Record<string, unknown[]> = {};
        const record = (name: string) => (value: unknown) => { (calls[name] ??= []).push(value); };
        return {
            calls,
            params: {
                character: { name: "diver" } as never,
                currentRunToken: () => 'token-live',
                commitCharacter: (character: Character, version: unknown) => { record('commit')({ character, version }); return true; },
                setHollowGateRun: record("run") as never,
                setHollowGateLog: record("log") as never,
                setHollowGateEvent: record("event") as never,
                setHollowGateHiddenChamber: record("chamber") as never,
                setCharacter: record("character") as never,
                setCurrentBiome: record("biome") as never,
                setCurrentWeather: record("weather") as never,
                setScreen: record("screen") as never,
                pushHollowGateLog: record("push") as never,
            },
        };
    }

    it("reads live, gone and failed replies", async () => {
        respond(200, { ok: true, live: true, run: state() });
        assert.equal((await fetchHollowGateResume("diver")).kind, "live");
        respond(200, { ok: true, live: false });
        assert.equal((await fetchHollowGateResume("diver")).kind, "gone");
        respond(503, { error: "down" });
        assert.deepEqual(await fetchHollowGateResume("diver"), { kind: "error", error: "down" });
        globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
        assert.equal((await fetchHollowGateResume("diver")).kind, "error");
    });

    it('refuses to publish a paid start whose save was overtaken while the floor loaded', async () => {
        const { calls, params } = harness();
        const original = { name: 'diver', hp: 125, lastHollowGateStart: {
            token: 'token-live', requestId: 'paid-start-request', at: 1,
        } } as unknown as Character;
        const notices: string[] = [];
        const beforeAlert = globalThis.alert;
        const global = globalThis as { window?: unknown };
        global.window = globalThis;
        globalThis.alert = text => { notices.push(String(text)); };
        globalThis.fetch = async input => {
            const path = String(input);
            if (path.endsWith('/resume')) return Response.json({ ok: true, live: false });
            if (path.endsWith('/start')) return Response.json({ ok: true, token: 'token-live',
                seed: SEED, floorDepth: 5, character: original, _saveVersion: 3 });
            return Response.json({ ok: true, wanderers: [], floorFeatures: [] });
        };
        try {
            await enterHollowGateShrineFlow({ ...params, character: original,
                commitCharacter: (next, version) => { assert.equal(next.name, original.name); assert.equal(version, 3); return false; },
                setHollowGateIntroPage: () => assert.fail('a stale start cannot show the intro') });
        } finally { delete global.window; globalThis.alert = beforeAlert; }
        assert.deepEqual(Object.keys(calls), [], 'a rejected save must not be installed through the unversioned setter');
        assert.match(notices[0], /resume|recover/i);
    });

    it('reports the daily limit before recommending another key and respects Extra Dive', async () => {
        const { calls, params } = harness();
        const beforeAlert = globalThis.alert;
        const notices: string[] = [];
        const today = new Date().toISOString().slice(0, 10);
        globalThis.alert = text => { notices.push(String(text)); };
        const gate = { ...params, setHollowGateIntroPage: () => undefined, eventCfg: {
            id: 'test-key-gate', active: true, keyCost: 1, requiresUnlock: false, maxFloor: 2,
        } as never };
        globalThis.fetch = async () => { throw new Error('entry must remain blocked'); };
        try {
            for (const [day, used, extra] of [[today, 2, 0], [today, 2, 1], [today, 3, 1], ['2020-01-01', 3, 0]] as const) {
                await enterHollowGateShrineFlow({ ...gate, character: { name: 'diver', hp: 500,
                    village: 'Moonshadow Village', inventory: [], itemStacks: [], lastDailyReset: day,
                    dailyHollowGateRuns: used, hollowGateAttunement: { 'extra-dive': extra } } as never });
            }
        } finally { globalThis.alert = beforeAlert; }
        assert.match(notices[0], /2\/2.*UTC/);
        assert.match(notices[1], /Crafter/);
        assert.match(notices[2], /3\/3.*UTC/);
        assert.match(notices[3], /Crafter/);
        assert.deepEqual(calls, {});
    });

    it('publishes a recovered paid start once using its original request without incrementing counters or replaying the intro', async () => {
        const { calls, params } = harness();
        const original = { name: 'diver', hp: 8400, maxHp: 10000, dailyHollowGateRuns: 2, lastDailyReset: '2026-10-20',
            hollowGateIntroSeen: false, itemStacks: [], ryo: 123,
            lastHollowGateStart: { token: 'token-live', requestId: 'paid-start-request', at: 123 } } as unknown as Character;
        const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input), body = JSON.parse(String(init?.body ?? '{}'));
            requests.push({ url, body });
            if (url === '/api/hollow-gate/resume') return new Response(JSON.stringify({ ok: true, live: false }));
            if (url === '/api/hollow-gate/start') return new Response(JSON.stringify({ ok: true, token: 'token-live', seed: SEED,
                floorDepth: 5, chosenAugmentId: OFFERS[0].id, augmentOffers: OFFERS, character: original, _saveVersion: 7 }));
            if (url === '/api/hollow-gate/floor-seal') return new Response(JSON.stringify({ ok: true, wanderers: [], floorFeatures: [] }));
            throw new Error(`Unexpected entry request: ${url}`);
        }) as typeof fetch;
        const global = globalThis as { window?: unknown };
        global.window = globalThis;
        try {
            await enterHollowGateShrineFlow({ ...params, character: original,
                setHollowGateIntroPage: value => { (calls.intro ??= []).push(value); } });
        } finally { delete global.window; }

        assert.deepEqual(requests.map(request => request.url), ['/api/hollow-gate/resume', '/api/hollow-gate/start', '/api/hollow-gate/floor-seal']);
        assert.deepEqual(requests[1].body, { playerName: 'diver', floorDepth: 5, requestId: 'paid-start-request' }, 'replay the paid request; never generate a second entry id');
        assert.deepEqual(calls.commit, [{ character: original, version: 7 }]);
        assert.equal(requests[2].body.token, 'token-live');
        assert.equal(requests[2].body.floor, 1);
        assert.equal(calls.intro, undefined, 'recovery does not replay an intro even when the old local intro flag is false');
        const character = calls.character.reduce<Character | null>((previous, update) => typeof update === 'function' ? update(previous) : update as Character, original)!;
        assert.equal(character.hp, 8400);
        assert.equal(character.dailyHollowGateRuns, 2, 'an already capped paid run must recover without a third daily admission');
        assert.equal(character.lastDailyReset, '2026-10-20');
        assert.equal(character.hollowGateIntroSeen, false);
        assert.deepEqual(character.itemStacks, [], 'no second key or inventory mutation');
        assert.equal(character.hollowGateRun?.runToken, 'token-live');
        assert.equal(character.hollowGateRun?.chosenAugment?.id, OFFERS[0].id);
        assert.deepEqual(calls.screen, ['hollowGateShrine']);
        assert.deepEqual(calls.biome, ['shadow']);
        assert.equal(calls.log.length, 1);
        assert.match((calls.log[0] as string[])[0], /resume your interrupted descent.*without spending another key/);
        assert.deepEqual(calls.event, [null], 'the already selected augment is not offered again');
    });

    it("returns to the shrine with the rebuilt run, and offers an unchosen augment again", async () => {
        respond(200, { ok: true, live: true, run: state({ floor: 2, chosenAugmentId: null }) });
        const { calls, params } = harness();
        // The picker is browser-only (hollowGateServerEnabled checks for window).
        const global = globalThis as { window?: unknown };
        global.window = globalThis;
        try {
            assert.equal(await recoverHollowGateRun(params), "recovered");
        } finally {
            delete global.window;
        }
        assert.deepEqual(calls.screen, ["hollowGateShrine"]);
        const run = calls.run[0] as HollowGateShrineRun;
        assert.equal(run.floor, 2);
        assert.equal(run.runToken, "token-live");
        const picker = calls.event.find((event) => event && typeof event === "object") as { title?: string } | undefined;
        assert.equal(picker?.title, "Choose Your Hollow Gate Augment", "the still-open choice is offered again");
    });

    it("replaces a stale saved full board with sealed floor progress without changing HP", async () => {
        respond(200, { ok: true, live: true, run: state({ floor: 2 }) });
        const { calls, params } = harness();
        const old = { name: "diver", hp: 1587, hollowGateRun: { floor: 1, runToken: "token-live", tiles: [{ kind: "trap" }] } };
        params.character = old as never;
        const global = globalThis as { window?: unknown };
        global.window = globalThis;
        try { assert.equal(await recoverHollowGateRun(params), "recovered"); }
        finally { delete global.window; }
        const update = calls.character[0] as (previous: typeof old) => typeof old;
        const next = update(old);
        assert.equal(next.hp, 1587);
        assert.equal(next.hollowGateRun.floor, 2);
        assert.notDeepEqual(next.hollowGateRun.tiles, old.hollowGateRun.tiles);
        assert.equal(next.hollowGateRun.runToken, "token-live");
    });

    it("distinguishes an unreadable resume from a confirmed end", async () => {
        for (const reply of [
            { ok: true }, { ok: true, live: true }, { ok: true, live: false, run: state() },
            { ok: true, live: true, run: state({ floor: 6 }) },
            { ok: true, live: true, run: state({ torch: -1 }) },
        ]) {
            respond(200, reply);
            assert.equal((await fetchHollowGateResume("diver")).kind, "error");
        }
    });

    it("does not replace the selected run with a reply for a different token", async () => {
        const global = globalThis as { window?: unknown };
        global.window = globalThis;
        try {
            const { calls, params } = harness();
            respond(200, { ok: true, live: true, run: state({ token: "another-run" }) });
            assert.equal(await recoverHollowGateRun(params), "error");
            assert.deepEqual(calls, {});
            respond(200, { ok: true, live: true, run: state() });
            assert.equal(await recoverHollowGateRun(params), "recovered");
        } finally { delete global.window; }
    });

    it("does not publish a delayed recovery into a different session", async () => {
        respond(200, { ok: true, live: true, run: state({ floor: 2 }) });
        const { calls, params } = harness();
        assert.equal(await recoverHollowGateRun({ ...params, isCurrent: () => false }), "error");
        assert.deepEqual(calls, {});
    });

    for (const source of ['live', 'marker', 'zero-hp']) for (const interrupt of ['signal', 'combat'])
        it(`entry recovery from ${source} cannot publish over ${interrupt} interruption`, async () => {
            const savedAlert = globalThis.alert;
            const notices: string[] = [];
            globalThis.alert = message => { notices.push(String(message)); };
            try {
                for (const reply of [{ ok: true, live: true, run: state({ floor: 1 }) }, { ok: false, error: 'Unavailable' }]) {
                    let release!: (response: Response) => void, requested!: () => void;
                    const started = new Promise<void>(resolve => { requested = resolve; });
                    globalThis.fetch = (() => { requested(); return new Promise<Response>(resolve => { release = resolve; }); }) as typeof fetch;
                    const { calls, params } = harness();
                    const controller = new AbortController();
                    let allowed = true;
                    const character = { name: 'diver', hp: source === 'zero-hp' ? 0 : 100,
                        ...(source === 'marker' ? { lastHollowGateStart: { token: 'token-live', requestId: 'old-start-request' } }
                            : { hollowGateRun: { runToken: 'token-live' } }) } as never;
                    const pending = enterHollowGateShrineFlow({ ...params, character, isCurrent: () => true,
                        canEnter: () => allowed, signal: controller.signal, setHollowGateIntroPage: (() => undefined) as never });
                    await started;
                    if (interrupt === 'signal') controller.abort(); else allowed = false;
                    release(new Response(JSON.stringify(reply), { status: reply.ok ? 200 : 503 }));
                    await pending;
                    assert.deepEqual(calls, {}, 'the live board, character, routing and dialogs remain owned by the new scene');
                }
                assert.deepEqual(notices, [], 'an interrupted recovery cannot paint a failure notice over combat');
            } finally { globalThis.alert = savedAlert; }
        });

    it("recovers a legacy sealed floor through the real flow without replacing its rooms, fog or open encounter", async () => {
        for (const floor of [1, 2, 3, 4, 5]) {
            const old = generateHollowGateShrineRun(floor, undefined, SEED, true);
            const manifest = sealed(old, floor);
            const battle = indexOfKind(old, 'battle');
            const here = walkableEmpty(old)[0];
            const activeCombat = { runId: 'old-fight', floor, nodeId: `floor:${floor}:tile:${battle}`, kind: 'battle' as const, mode: 'pve' as const };
            respond(200, { ok: true, live: true, run: state({ floor, manifest, activeCombat,
                position: { x: here % old.width, y: Math.floor(here / old.width) }, visited: mask(old.tiles.length, [here]),
                resolvedEncounterIds: [] }) });
            const { calls, params } = harness();
            const global = globalThis as { window?: unknown };
            global.window = globalThis;
            try { assert.equal(await recoverHollowGateRun(params), 'recovered'); }
            finally { delete global.window; }
            const recovered = calls.run[0] as HollowGateShrineRun;
            assert.deepEqual(hollowGateBoardManifest(recovered.tiles), hollowGateBoardManifest(old.tiles));
            assert.deepEqual(recovered.roomThemes, old.roomThemes, 'old rooms survive instead of manifest fallback geometry');
            assert.deepEqual(recovered.tiles.map(t => [t.kind, t.terrain, t.roomId]), old.tiles.map(t => [t.kind, t.terrain, t.roomId]));
            assert.deepEqual([recovered.playerX, recovered.playerY], [here % old.width, Math.floor(here / old.width)]);
            assert.equal(recovered.tiles[here].revealed, true);
            assert.equal(recovered.tiles[battle].resolved, false);
            assert.deepEqual(recovered.activeCombat, activeCombat);
        }
    });

    it("does not offer the picker again once the augment is chosen", async () => {
        respond(200, { ok: true, live: true, run: state({ floor: 2 }) });
        const { calls, params } = harness();
        const global = globalThis as { window?: unknown };
        global.window = globalThis;
        try {
            assert.equal(await recoverHollowGateRun(params), "recovered");
        } finally {
            delete global.window;
        }
        assert.deepEqual(calls.event, [null]);
    });

    it("leaves the player where they are when the run has ended or cannot be read", async () => {
        for (const reply of [[200, { ok: true, live: false }], [500, { error: "boom" }]] as const) {
            respond(reply[0], reply[1]);
            const { calls, params } = harness();
            const outcome = await recoverHollowGateRun(params);
            assert.equal(outcome, reply[0] === 200 ? "gone" : "error");
            assert.equal(calls.screen, undefined);
            assert.equal(calls.run, undefined);
        }
    });

    it("routes an actual zero-HP legacy run to hospital when resume retires it", async () => {
        respond(200, { ok: true, live: false });
        const { calls, params } = harness();
        assert.equal(await recoverHollowGateRun({ ...params, character: { name: 'diver', hp: 0 } as never }), 'gone');
        assert.deepEqual(calls.screen, ['hospital']);
        assert.deepEqual(calls.run, [null], 'the ended board is cleared rather than regenerated');
    });

    const terminalCharacter = { name: 'diver', hp: 0, hospitalized: true, hollowGateRun: null };
    const terminalReply = { ok: true, live: false, ended: true, token: 'token-live', character: terminalCharacter, _saveVersion: 2 };
    const staleCharacter = { name: 'diver', hp: 100, hollowGateRun: { runToken: 'token-live' } };

    for (const hp of [100, 0]) it(`adopts authoritative terminal resume with local HP ${hp}`, async () => {
        respond(200, terminalReply);
        const { calls, params } = harness();
        assert.equal(await recoverHollowGateRun({ ...params, character: { ...staleCharacter, hp } as never }), 'ended');
        assert.deepEqual(calls.commit, [{ character: terminalCharacter, version: 2 }]);
        assert.deepEqual(calls.run, [null]);
        assert.deepEqual(calls.screen, ['hospital']);
        assert.equal(calls.character, undefined, 'the authoritative save goes through the versioned commit');
    });

    it('does not publish terminal recovery after account or run changes while awaiting resume', async () => {
        for (const scope of ['account', 'run']) {
            let release!: (response: Response) => void;
            globalThis.fetch = (() => new Promise<Response>(resolve => { release = resolve; })) as typeof fetch;
            const { calls, params } = harness();
            let current = true;
            const pending = recoverHollowGateRun({ ...params, character: staleCharacter as never,
                isCurrent: () => scope !== 'account' || current,
                currentRunToken: () => scope === 'run' && !current ? 'newer-run' : 'token-live' });
            current = false;
            release(new Response(JSON.stringify(terminalReply), { status: 200 }));
            assert.equal(await pending, 'error');
            assert.deepEqual(calls, {});
        }
    });

    for (const entry of [false, true]) it(`a delayed generic gone response cannot clear a newer run (${entry ? 'entry' : 'recovery'})`, async () => {
        let release!: (response: Response) => void;
        let requested!: () => void;
        const started = new Promise<void>(resolve => { requested = resolve; });
        globalThis.fetch = (() => { requested(); return new Promise<Response>(resolve => { release = resolve; }); }) as typeof fetch;
        const { calls, params } = harness();
        let token = 'token-live';
        const scoped = { ...params, character: { ...staleCharacter, hp: 0 } as never, currentRunToken: () => token };
        const pending = entry ? enterHollowGateShrineFlow({ ...scoped, setHollowGateIntroPage: (() => undefined) as never }) : recoverHollowGateRun(scoped);
        await started;
        token = 'newer-run';
        release(new Response(JSON.stringify({ ok: true, live: false }), { status: 200 }));
        await pending;
        assert.deepEqual(calls, {});
    });

    it('allows boot refs to hydrate to the requested run while resume is pending', async () => {
        let release!: (response: Response) => void;
        globalThis.fetch = (() => new Promise<Response>(resolve => { release = resolve; })) as typeof fetch;
        const { calls, params } = harness();
        const live = { token: undefined as string | undefined };
        const pending = recoverHollowGateRun({ ...params, character: staleCharacter as never, currentRunToken: () => live.token });
        live.token = 'token-live';
        release(new Response(JSON.stringify(terminalReply), { status: 200 }));
        assert.equal(await pending, 'ended');
        assert.deepEqual(calls.screen, ['hospital']);
    });

    it('refuses malformed, foreign-token and stale-version terminal snapshots', async () => {
        for (const reply of [terminalReply, { ...terminalReply, character: undefined }, { ...terminalReply, token: 'other-run' },
            { ...terminalReply, character: { ...terminalCharacter, name: 'other-player' } }]) {
            respond(200, reply);
            const { calls, params } = harness();
            assert.equal(await recoverHollowGateRun({ ...params, character: staleCharacter as never,
                commitCharacter: () => false }), 'error');
            assert.deepEqual(calls, {});
        }
    });

    it('boot preserves the authoritative hospital destination over stale positive HP', async () => {
        respond(200, terminalReply);
        const { calls, params } = harness();
        await recoverHollowGateRunOnBoot({ ...params, character: staleCharacter as never });
        assert.deepEqual(calls.screen, ['hollowGateShrine', 'hospital']);
        assert.deepEqual(calls.commit, [{ character: terminalCharacter, version: 2 }]);
    });

    for (const markerOnly of [true, false]) it(`entry stops after terminal recovery (${markerOnly ? 'start marker' : 'saved run'})`, async () => {
        const requests: string[] = [];
        globalThis.fetch = (async (input: RequestInfo | URL) => {
            requests.push(String(input));
            return new Response(JSON.stringify(terminalReply), { status: 200 });
        }) as typeof fetch;
        const { calls, params } = harness();
        await enterHollowGateShrineFlow({ ...params, setHollowGateIntroPage: (() => undefined) as never,
            character: (markerOnly ? { name: 'diver', hp: 100, lastHollowGateStart: { token: 'token-live', requestId: 'original-start' } } : staleCharacter) as never });
        assert.deepEqual(requests, ['/api/hollow-gate/resume'], 'no start replay or new key request after an ended response');
        assert.deepEqual(calls.screen, ['hospital']);
    });
});
