import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import test from "node:test";
import { battleMotionArt } from "./battlefield-motion-art";
import { battleSpritePath, indexBattleImports } from "./battlefield-imports";
import { aimCast, castBeatMs, castFlight, castPoint, cueBattlefieldActor, fitCast, pvpCastSource, watchBattlefieldActor, type BattleCue } from "./battlefield-cues";
import { canStartStride, dashEnd, dashRelease, meleeApproach, poseAt, poseTrack } from "./battlefield-poses";
import { impactInk, strikeInk } from "./battlefield-strikes";
import { ARENA_ACTION_BEAT_MS, ARENA_BATCH_MAX_MS, ARENA_IMPACT_LAG_MS, ARENA_MOVE_STEP_MS, arenaBeatSchedule, healthBeforeContact, hitLabelX } from "./combat-presentation";
import { towerHexDistance } from "./tower-grid";
import pages from "../data/combat-motion.json" with { type: "json" };
import painted from "../data/painted-npcs.json" with { type: "json" };
import { deepFigures, deepArt } from "../../../shared/deep-shrine";
import { riftCast } from "../../../shared/rift-guardians";
import { COAST_BEASTS, COAST_UNMOORED_PATROLS } from "../../../api/coast/_patrols";
import { COAST_CAST } from "../../../shared/coast-cast";
import { BOSS_FORM_AURAS } from "../../../shared/boss-transformations";

const base = new URL("../../", import.meta.url);
const files = (directory: string) => readdirSync(fileURLToPath(new URL(directory, base)), { recursive: true })
    .map(path => path.replaceAll("\\", "/")).filter(name => name.endsWith(".webp"));

test("health changes only on contact, including stacked shots and a heal", () => {
    const queued = [
        { target: "enemy", kind: "damage", amount: 20 },
        { target: "player", kind: "damage", amount: 10 },
        { target: "enemy", kind: "shield", amount: 15 },
        { target: "enemy", kind: "heal", amount: 30 },
        { target: "enemy", kind: "damage", amount: 35 },
    ] as const;
    assert.equal(healthBeforeContact("player", 190, 200, queued), 200);
    assert.equal(healthBeforeContact("enemy", 65, 100, queued), 90);
    assert.equal(healthBeforeContact("enemy", 65, 100, queued.slice(1)), 70);
    assert.equal(healthBeforeContact("enemy", 65, 100, queued.slice(-1)), 100);
    assert.equal(healthBeforeContact("enemy", 65, 100, []), 65);
    assert.equal(healthBeforeContact("enemy", 0, 10, queued.slice(-1)), 10);
    assert.equal(healthBeforeContact("enemy", 25, 100, queued.slice(3, 4)), 0);
});

test("hit numbers clear the faces in melee and stay inside the grid at range", () => {
    for (const size of [52, 68]) {
        assert.ok(hitLabelX(260, 314, 666, size) < 260 - size * 0.7);
        assert.ok(hitLabelX(314, 260, 666, size) > 314 + size * 0.7);
        assert.ok(hitLabelX(365, 581, 666, size) > 365 + size * 0.7);
        assert.ok(hitLabelX(581, 365, 666, size) < 581 - size * 0.7);
        for (const x of [26, 36, 333, 630, 640]) for (const other of [26, 333, 640]) {
            const label = hitLabelX(x, other, 666, size);
            assert.ok(label >= size / 2 && label <= 666 - size / 2);
        }
    }
});

test("every shipped battle body and transformed phase has a matching combat sheet", () => {
    const paths = [
        ...files("public/combat-actors/").filter(f => !f.startsWith("pets/") && !f.includes("-summon")).map(f => "/combat-actors/" + f),
        ...files("public/coast/bosses/").filter(f => f.endsWith("-idle.webp")).map(f => "/coast/bosses/" + f),
        ...files("public/underground/").filter(f => f.endsWith("-idle.webp")).map(f => "/underground/" + f),
        ...[...deepFigures, ...Object.values(riftCast)].map(([id]) => deepArt(id)),
        ...["escaped-spirit", "ferryman"].map(deepArt),
        ...files("public/world-boss/").filter(f => f.includes("-battle-")).map(f => "/world-boss/" + f),
        "/hollow-gate/hollow-hound-idle.webp",
    ];
    const ids = new Set<string>();
    for (const path of paths) {
        const art = battleMotionArt(path + "?v=3");
        assert.ok(art, path);
        ids.add(art.id);
    }
    for (const [i, path] of files("src/assets/combat-actors/").entries()) {
        const dev = battleMotionArt("/src/assets/combat-actors/" + path);
        assert.ok(dev, path);
        const prod = "/assets/i-AAb_0c-" + i + ".webp";
        const imports = indexBattleImports({ ["../assets/combat-actors/" + path]: prod });
        assert.equal(battleSpritePath(prod + "?v=1", imports), "/src/assets/combat-actors/" + path);
        assert.deepEqual(battleMotionArt(prod + "?v=1", undefined, imports), dev, path);
        ids.add(dev.id);
    }
    for (const id of Object.keys(painted)) ids.add(id);
    assert.deepEqual([...ids].sort(), Object.keys(pages).sort());
    assert.equal(ids.size, 290);
});

test("both effects tiers contain all 28 four-frame sequences", () => {
    for (const [file, step] of [["combat-strokes", 128], ["combat-strokes-lite", 64]] as const) {
        const bytes = readFileSync(new URL("src/assets/" + file + ".webp", base));
        assert.equal(bytes.toString("ascii", 12, 16), "VP8X");
        assert.equal(bytes[20] & 16, 16);
        assert.equal(bytes.readUIntLE(24, 3) + 1, step * 4);
        assert.equal(bytes.readUIntLE(27, 3) + 1, step * 28);
    }
});

test("movement sheets are versioned per body and include both starter and resident strides", () => {
    const filesOnDisk = files("public/combat-motion/").sort();
    let total = 0;
    assert.deepEqual(filesOnDisk, Object.keys(pages).map(id => id + ".webp").sort());
    for (const [id, hash] of Object.entries(pages)) {
        const bytes = readFileSync(new URL("public/combat-motion/" + id + ".webp", base));
        assert.equal(createHash("sha256").update(bytes).digest("hex").slice(0, 16), hash, id);
        // The encoder emits extended WebP with an alpha channel.
        assert.equal(bytes.toString("ascii", 12, 16), "VP8X", id);
        assert.equal(bytes[20] & 16, 16, id);
        const size = [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
        total += size[0] * size[1] / (160 * 160);
        assert.deepEqual(size, id.startsWith("starter-") ? [1280, 800] : Object.hasOwn(painted, id) ? [800, 640] : [640, 480], id);
    }
    assert.equal(total, 4464);
});

test("honor the sealed road identity without painting over a custom or transformed body", () => {
    const fallback = "/src/assets/combat-actors/ai-rival-fallback-idle.webp";
    for (const member of Object.values(COAST_CAST)) {
        assert.equal(battleMotionArt(fallback, "world-coast-cast-" + member.id)?.id, member.model);
    }
    for (const patrol of [...COAST_UNMOORED_PATROLS, ...COAST_BEASTS]) {
        assert.equal(battleMotionArt(fallback, "world-coast-patrol-" + patrol.id)?.id, patrol.model);
    }
    for (const [index, id] of ["world-bandit", "ambush-bandit-2", "ambush-bandit-3", "bandit-warlord"].entries()) {
        assert.equal(battleMotionArt(fallback, "world-ambush-wave-" + index)?.id, id);
    }
    assert.equal(battleMotionArt(fallback, "world-questbook-121-raiju-storm-hound")?.id, "raiju-storm-hound");
    assert.equal(battleMotionArt("/src/assets/combat-actors/kagero-idle.webp", "world-wanderer-nemesis")?.id, "nemesis");
    for (const [slot, id] of ["world-bandit", "world-bandit", "nightblade", "rival-miner", "riftspawn"].entries()) {
        assert.equal(battleMotionArt(fallback, "world-wanderer-w-18-21011-" + slot)?.id, id);
    }
    assert.equal(battleMotionArt("/combat-actors/beasts/eclipse-wolf-rage-idle.webp", "world-patrol-7")?.id, "eclipse-wolf-rage");
    for (const url of ["blob:local", "/api/img?id=ai:123:body", "/unknown.webp",
        "https://example.invalid/combat-actors/starters/starter-one-idle.webp", "data:image/webp;base64,AAAA"]) {
        assert.equal(battleMotionArt(url, "world-patrol-42"), undefined);
    }
});

test("attacks make contact on the damage beat, recover in place, and hold the final KO pose", () => {
    const cue: BattleCue = { kind: "lunge", at: 0 };
    for (const size of [12, 20, 40] as const) {
        const painted = new Set<number>();
        for (let n = 0; n < 3; n++) {
            const track = poseTrack(size, cue, n);
            for (const [, cell] of track) painted.add(cell);
            const hits = size === 12 ? [2, 7, 2] : [2, 2, 2];
            assert.equal(poseAt(track, ARENA_IMPACT_LAG_MS).cell, hits[n]);
        }
        if (size === 40) {
            for (const [key, cell] of [["weapon", 18], ["namedWeapon", 18], ["slash", 18],
                ["pierce", 22], ["throwable", 26], ["fire60", 30], ["lightning60", 30]] as const) {
                const track = poseTrack(size, { kind: key.endsWith("60") ? "cast" : "lunge", at: 0, key }, 0);
                assert.equal(poseAt(track, ARENA_IMPACT_LAG_MS).cell, cell, key);
                assert.equal(poseAt(track, 350).cell, 0, key);
                for (const [at, frame] of track) {
                    painted.add(frame);
                    assert.equal(poseAt(track, at).cell, frame);
                }
            }
        }
        const heavy = poseTrack(size, { ...cue, key: "heavy" }, 0);
        assert.equal(poseAt(heavy, ARENA_IMPACT_LAG_MS).cell, size === 40 ? 2 : 7);
        for (const [, frame] of heavy) painted.add(frame);
        for (const kind of ["guard", "cast", "heal", "hit", "heavy", "lunge", "move", "ko", "transform"] as const) {
            const track = poseTrack(size, { ...cue, kind, point: { x: 70, y: 40 } }, 0);
            for (const [at, frame, lift = 0] of track) {
                painted.add(frame);
                assert.ok(frame >= 0 && frame < size);
                assert.ok(lift <= 17);
                assert.equal(poseAt(track, at).cell, frame);
            }
            const last = poseAt(track, 1500);
            assert.equal(last.cell, kind === "ko" ? (size === 40 ? 11 : 5) : 0);
            assert.equal(last.next, undefined);
            if (kind === "move") {
                const steps = size === 12 ? 4 : 8;
                assert.equal(new Set(track.map(([, cell]) => cell)).size, steps + 1);
                assert.ok(track.slice(0, -1).every(([, cell]) => cell >= size - steps));
                assert.equal(poseAt(track, ARENA_MOVE_STEP_MS).cell, 0);
            }
        }
        // Residents' legacy leg attacks are unused. Starters now have a full healing row.
        const enabled = Array.from({ length: size }, (_, n) => n).filter(n => size !== 20 || (n !== 8 && n !== 9));
        assert.deepEqual([...painted].sort((a, b) => a - b), enabled);
    }
});

test("a shove keeps the hit frame and the next tile starts a stride for both fighters", () => {
    for (const kind of ["hit", "heavy", "guard", "heal"] as const) {
        const reaction = { kind, at: ARENA_IMPACT_LAG_MS };
        assert.equal(canStartStride(reaction, reaction.at + 16), false, kind);
        assert.equal(canStartStride(reaction, ARENA_ACTION_BEAT_MS), true, kind);
    }
    for (const kind of ["lunge", "cast"] as const) {
        assert.equal(canStartStride({ kind, at: 0 }, ARENA_IMPACT_LAG_MS + 40), false);
        assert.equal(canStartStride({ kind, at: 0 }, ARENA_ACTION_BEAT_MS), true);
    }
    assert.equal(canStartStride({ kind: "move", at: 0 }, 85), true);
    assert.equal(canStartStride({ kind: "ko", at: 0 }, ARENA_ACTION_BEAT_MS * 2), false);
});

test("four hexes give both starters, residents and bosses time to gather and release", () => {
    const grid = {
        from: 54, capacity: 120, center: (tile: number) => ({ x: tile % 12, y: Math.floor(tile / 12) }),
        distance: (a: number, b: number) => towerHexDistance(a, b, 12),
    };
    const { flight } = aimCast({ ...grid, to: 58, key: "water" });
    assert.deepEqual(flight, { range: 4, release: 240, impact: 464 });
    assert.ok(flight);
    assert.deepEqual(aimCast({ ...grid, from: 58, to: 54 }).flight, flight);
    assert.deepEqual(aimCast({ ...grid, to: 102 }).flight, flight);
    const area = aimCast({ ...grid, ground: [-1, 57, 58, 59, 120, 0], limit: 3 });
    assert.deepEqual(area, { point: { x: 10, y: 4 }, flight });
    assert.equal(aimCast({ ...grid, ground: [120] }).flight, undefined);
    assert.equal(aimCast({ ...grid, to: 55, key: "impact" }).flight, undefined);
    assert.equal(aimCast({ ...grid, to: 54, key: "fire" }).flight, undefined);
    assert.equal(castFlight(4, "guard"), undefined);
    assert.equal(castFlight(4, "heal"), undefined);
    const cast: BattleCue = { kind: "cast", at: 0, key: "water", flight };
    for (const count of [40, 20, 12] as const) {
        const track = poseTrack(count, cast, 0);
        const palm = count === 40 ? 30 : 3;
        assert.notEqual(poseAt(track, flight.release - 1).cell, palm);
        assert.equal(poseAt(track, flight.release).cell, palm);
        assert.notEqual(poseAt(track, flight.impact - 1).cell, 0);
        assert.equal(poseAt(track, castBeatMs(flight)).cell, 0);
    }
    const hero = poseTrack(40, cast, 0);
    assert.deepEqual(hero.slice(0, 4).map(key => key[1]), [5, 28, 29, 30]);
    assert.equal(canStartStride(cast, flight.release - 1), false);
    const knife = castFlight(4, "throwable")!;
    assert.equal(poseAt(poseTrack(40, { ...cast, kind: "lunge", key: "throwable", flight: knife }, 0), knife.release).cell, 26);
    const target = {} as Element;
    const shot = { cue: { ...cast, target }, ink: "tide" } as const;
    assert.equal(impactInk({ kind: "ko", at: flight.impact }, target, [shot]), "tide");
    assert.equal(impactInk({ kind: "hit", at: flight.impact + 180 }, target, [shot]), "gold");
});

test("charged attacks, replies and steps share a bounded timeline", () => {
    const flight = castFlight(4)!;
    assert.ok(castFlight(2)!.impact < flight.impact && flight.impact < castFlight(6)!.impact);
    const actionMs = () => castBeatMs(flight);
    const pair = [{ seq: 1 }, { seq: 2 }];
    const ordinary = arenaBeatSchedule(pair, { actionMs });
    assert.equal(ordinary.beats[1].at, castBeatMs(flight));
    assert.equal(ordinary.total, 2 * castBeatMs(flight));
    assert.deepEqual(fitCast(flight, ordinary.beats[1].at), flight);
    // Adding a single step puts this exchange just over the replay limit.
    const stepped = arenaBeatSchedule([...pair, { seq: 3, movement: true }], { actionMs });
    const stepStart = stepped.beats[2].at;
    const reply = stepped.beats[1].at;
    assert.equal(stepped.total, ARENA_BATCH_MAX_MS);
    assert.equal(stepStart, Math.round(ordinary.total * stepped.total / (ordinary.total + ARENA_MOVE_STEP_MS)));
    assert.ok(reply + fitCast(flight, stepStart - reply).impact < stepStart);
    const chain = arenaBeatSchedule(Array.from({ length: 8 }, (_, seq) => ({ seq })), { actionMs });
    assert.equal(chain.total, ARENA_BATCH_MAX_MS);
    for (const [i, { at }] of chain.beats.entries()) {
        const next = chain.beats[i + 1]?.at ?? chain.total;
        const short = fitCast(flight, next - at);
        assert.ok(0 < short.release && short.release < short.impact && at + short.impact < next);
    }
    const reduced = arenaBeatSchedule(pair, { instant: true, actionMs });
    assert.equal(reduced.total, 0);
    assert.ok(reduced.beats.every(entry => entry.at === 0));
});

test("short PvP hops keep the opposite stride instead of restarting on the same foot", () => {
    const cue: BattleCue = { kind: "move", at: 0 };
    for (const size of [12, 20, 40] as const) {
        const first = poseTrack(size, cue, 0);
        const next = poseTrack(size, cue, 0, 130);
        assert.equal(next[0][1], poseAt(first, ARENA_MOVE_STEP_MS / 2).cell);
        assert.notEqual(next[0][1], first[0][1]);
        assert.equal(poseAt(next, ARENA_MOVE_STEP_MS).cell, 0);
    }
});

test("transformations open the seal in the new form's aura on the release pose", () => {
    for (const key of BOSS_FORM_AURAS) {
        const cue: BattleCue = { kind: "transform", key, at: 0 };
        assert.notEqual(strikeInk(cue), "gold", key);
        const poses = poseTrack(12, cue, 0);
        assert.deepEqual(poses.map(([, frame]) => frame), [1, 6, 3, 6, 0]);
        assert.equal(poseAt(poses, 300).cell, 3);
        assert.equal(poseAt(poses, 720).cell, 0);
    }
});

test("casts aim at the visible footprint even when there is no target body", () => {
    assert.equal(pvpCastSource("tile", "p1", "p1"), "p1");
    assert.equal(pvpCastSource("area", "p1", "p2"), "p2");
    assert.equal(pvpCastSource("caster", "p2", "p1"), "p2");
    assert.equal(pvpCastSource("target", "p1", "p1"), "p2");
    const point = (n: number) => ({ x: n % 10, y: Math.floor(n / 10) });
    assert.equal(castPoint([100, -1, NaN], 100, point), undefined);
    assert.deepEqual(castPoint([-1, 10, 22, 48], 100, point, 2), { x: 1, y: 1.5 });
    const cue: BattleCue = { kind: "cast", key: "water", point: point(31), at: 0 };
    assert.equal(poseAt(poseTrack(40, cue, 0), ARENA_IMPACT_LAG_MS).cell, 7);
});

test("a short melee step reaches its mark before damage and never crosses a distant board", () => {
    assert.ok(dashEnd < ARENA_IMPACT_LAG_MS && dashRelease > ARENA_IMPACT_LAG_MS);
    assert.equal(meleeApproach(46, 50, 50), 0);
    assert.equal(meleeApproach(0, 0, 0), 0);
    assert.equal(meleeApproach(600, 50, 50), 0);
    assert.ok(meleeApproach(88, 50, 50) > 0);
    assert.ok(meleeApproach(88, 50, 50) > meleeApproach(88, 50, 74));
});

test("only the latest pending cue is replayed after an async mount and listeners release", () => {
    const anchor = {} as Element;
    const seen: string[] = [];
    cueBattlefieldActor(anchor, { kind: "move", at: 0 });
    cueBattlefieldActor(anchor, { kind: "ko", at: 1 });
    const off = watchBattlefieldActor(anchor, event => seen.push(event.kind));
    off();
    cueBattlefieldActor(anchor, { kind: "hit", at: 2 });
    assert.deepEqual(seen, ["ko"]);
    watchBattlefieldActor(anchor, event => seen.push(event.kind))();
    assert.deepEqual(seen, ["ko", "hit"]);
});

test("contact follows the matching caster across a board and ignores stale or unrelated attacks", () => {
    const target = {} as Element;
    const ice = { cue: { kind: "cast", at: 10, target }, ink: "frost" } as const;
    const fire = { cue: { kind: "cast", at: 16, target: {} as Element }, ink: "flame" } as const;
    const cue: BattleCue = { kind: "heavy", at: 10 + ARENA_IMPACT_LAG_MS };
    assert.equal(impactInk(cue, target, [ice, fire]), "frost");
    assert.equal(impactInk({ ...cue, key: "ko" }, target, [ice]), "frost");
    assert.equal(impactInk({ ...cue, key: "poison" }, target, [ice]), "venom");
    assert.equal(impactInk({ ...cue, at: 401 }, target, [ice]), "gold");
    assert.equal(impactInk({ ...cue, at: 0 }, target, [ice]), "gold");
    assert.equal(impactInk({ ...cue, key: "earth" }, target, []), "stone");
});

test("the cast element and actual defensive reactions take priority over boss colors", () => {
    const cue: BattleCue = { kind: "cast", at: 0 };
    assert.equal(strikeInk(cue, "rimehorn-ram-rage"), "frost");
    assert.equal(strikeInk({ ...cue, key: "fire60" }, "rimehorn-ram-rage"), "flame");
    assert.equal(strikeInk({ ...cue, key: "lightning60" }), "storm");
    assert.equal(strikeInk({ ...cue, key: "metal" }, "donkaku-battle-v1"), "steel");
    assert.equal(strikeInk({ ...cue, key: "throwable" }, "tower-caster"), "steel");
    assert.equal(strikeInk({ ...cue, kind: "guard", key: "fire" }), "ward");
    assert.equal(strikeInk({ ...cue, kind: "heal", key: "shield" }), "life");
});
