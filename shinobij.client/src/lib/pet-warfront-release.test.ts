import test from "node:test";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { Mesh, Object3D, Texture, Vector3 } from "three";
import { PET_ATLAS_PIVOTS } from "../generated/pet-atlas-pivots";
import assert from "node:assert/strict";
import { PET_CAST_SOCKETS } from "../generated/pet-cast-sockets";
import { PET_RUSH_OUTLINE, PET_WINDUP_BOUNDS } from "../generated/pet-windup-bounds";
import { petCombatModel } from "./pet-3d-models";
import { RITE_ACTOR_SCALE, riteAtlasScale, riteBillboardHeight, riteRigHeight } from "./pet-warfront-rite-presentation";
import { WARFRONT_CAST_UV, WARFRONT_PART_UV } from "../generated/pet-warfront-cast";
import { petCastVertex } from "./pet-cast-sockets";
import { createWarfrontCanvasReleases, placeBattleAtlas, warfrontAtlasPivot, warfrontAtlasSocket, warfrontCanvasSocket } from "./pet-warfront-release";

const body = { visualId: "mythic-15", atlasFrame: 15, facing: 1, x: 77, footY: 108, baseSize: 104, scaleX: 1, scaleY: 1, roll: 0 };
const ranged = { moveName: "Flame Breath", moveKind: "damage", delivery: "ranged" };
const physical = { moveName: "Claw", moveKind: "damage", delivery: "melee" };

test("the measured floor stays fixed through steps, impact and wing beats", () => {
    assert.deepEqual(Object.keys(PET_ATLAS_PIVOTS), Object.keys(WARFRONT_CAST_UV));
    assert.deepEqual(warfrontAtlasPivot("mythic-15"), [71 / 128, 116 / 128]);
    assert.deepEqual(warfrontAtlasPivot("legendary-15"), [48 / 128, 118 / 128]);
    assert.deepEqual(warfrontAtlasPivot("starter-water-r"), [63 / 128, 91 / 128]);
    for (const id of [undefined, "unknown", "constructor"]) assert.deepEqual(warfrontAtlasPivot(id), [.5, .82]);
});

test("the projected cell and its live socket share a pivot after mirroring and tilting the camera", () => {
    const plane = new Mesh(), socket = new Object3D(), map = new Texture();
    plane.add(socket);
    plane.scale.set(1.52, 1.83, 1);
    plane.rotation.set(-.72, .33, -.15);
    for (const [id, [x, y]] of Object.entries(PET_ATLAS_PIVOTS)) {
        for (let i = 0; i < 16; i++) for (const sign of [-1, 1]) {
            for (const move of [ranged, physical]) {
                placeBattleAtlas(plane, map, socket, id, i, sign, move);
                const uv = warfrontAtlasSocket(id, i, move)!;
                const sole = new Vector3((x - .5) * sign, .5 - y, 0);
                assert.ok(plane.localToWorld(sole).length() < 1e-10, id);
                const tip = socket.getWorldPosition(new Vector3()).applyQuaternion(plane.quaternion.clone().invert());
                const point = warfrontCanvasSocket({
                    ...body, visualId: id, atlasFrame: i, x: 0, footY: 0, baseSize: 1,
                    facing: -sign, scaleX: plane.scale.x, scaleY: plane.scale.y,
                }, move);
                assert.ok(Math.hypot(point.x - tip.x, point.y + tip.y, tip.z) < 1e-9, id);
                assert.equal(map.repeat.x, sign / 4);
                assert.equal(map.repeat.y, .25);
                const u = (socket.position.x + .5) * map.repeat.x + map.offset.x;
                const v = (socket.position.y + .5) * map.repeat.y + map.offset.y;
                assert.ok(Math.abs(4 * u - i % 4 - (uv & 255) / 255) < 1e-10, id);
                assert.ok(Math.abs(4 * v - 3 + (i >> 2) - (uv >>> 8) / 255) < 1e-10, id);
            }
        }
    }
});

test("each atlas pose contains every point its battle rig can use", () => {
    assert.equal(Object.keys(WARFRONT_CAST_UV).length, 161);
    for (const [id, [, skin]] of Object.entries(PET_CAST_SOCKETS)) {
        const [, mouth] = skin;
        const allowed = [...new Set(skin.slice(2, 7))].filter(i => i >= 0 && i !== mouth);
        assert.deepEqual(Object.keys(WARFRONT_PART_UV[id] ?? {}).map(Number).sort(), allowed.sort(), id);
        for (const row of [WARFRONT_CAST_UV[id], ...Object.values(WARFRONT_PART_UV[id] ?? {})]) {
            assert.equal(row.length, 16, id);
            for (const uv of row) {
                for (const byte of [uv & 255, uv >>> 8]) assert.ok(byte > 0 && byte < 255, id);
            }
        }
        for (let i = 0; i < 16; i++) {
            assert.equal(warfrontAtlasSocket(id, i, ranged), WARFRONT_CAST_UV[id][i]);
            for (const moveName of ["Claw", "Horn", "Wing", "Shell", "Tail Whip", "Thunderbreak"]) {
                const move = { ...physical, moveName };
                const part = petCastVertex(skin, move);
                const row = part === mouth ? WARFRONT_CAST_UV[id] : WARFRONT_PART_UV[id][part];
                assert.equal(warfrontAtlasSocket(id, i, move), row[i], id + " " + moveName);
            }
        }
    }
});

test("all five starter lines grow in the formation, including the painted fallback", async () => {
    const root = new URL("../../public/pet-models/warfront-impostors/", import.meta.url);
    const { entries } = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8"));
    const rarity = ["standard", "rare", "legendary"] as const;
    for (const element of ["fire", "water", "wind", "lightning", "earth"]) {
        let previous: number[] | undefined;
        for (const stage of [0, 1, 2] as const) {
            const config = petCombatModel({ id: "starter-" + element, evolutionStage: stage, rarity: rarity[stage] });
            assert.ok(config);
            const id = config.visualId;
            const scale = riteRigHeight(config) / config.targetHeight;
            const [height, radius] = PET_WINDUP_BOUNDS[id];
            const [, , , , crest, reach] = PET_RUSH_OUTLINE[id];
            assert.ok(riteRigHeight(config) <= 1.95 * RITE_ACTOR_SCALE, id);
            const { atlasUrl } = entries.find((row: { sourceUrl: string }) => row.sourceUrl.endsWith("/" + id + ".glb"));
            const atlas = readFileSync(new URL("../../public" + atlasUrl, import.meta.url));
            const alpha = await sharp(atlas).extractChannel("alpha").raw().toBuffer();
            // Average all four resting poses. Empty margins can vary wildly
            // when a long tail curls or a wing opens during the attack.
            let area = 0, stature = 0;
            for (let frame = 0; frame < 4; frame++) {
                let top = 128, bottom = -1;
                for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
                    if (alpha[y * 512 + frame * 128 + x] <= 64) continue;
                    top = Math.min(top, y);
                    bottom = Math.max(bottom, y);
                    area++;
                }
                assert.ok(bottom >= top, id);
                stature += bottom - top + 1;
            }
            const sheet = riteAtlasScale(id), plane = riteBillboardHeight(config);
            assert.ok(412 * .25 * RITE_ACTOR_SCALE * sheet >= 60, id + " phone contact");
            const dimensions = [height * scale, radius * scale, crest * scale, reach * scale,
                stature * sheet / 4, stature * plane / 4, area * sheet ** 2 / 4, area * plane ** 2 / 4];
            if (previous) {
                for (const [k, value] of previous.entries()) {
                    const metric = ["height", "radius", "crest", "reach", "sheet height", "plane height", "sheet area", "plane area"][k];
                    assert.ok(dimensions[k] >= value * (k >= 6 ? 1.1 : 1.05), id + " should grow in " + metric);
                }
            }
            previous = dimensions;
        }
    }
});

test("each Warfront release stays within one pixel of visible paint in its own pose", async () => {
    const root = new URL("../../public/pet-models/warfront-impostors/", import.meta.url);
    const { entries } = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8"));
    const seen = new Set<string>();
    for (const { atlasUrl, sourceUrl } of entries) {
        const id = sourceUrl.split("/").at(-1).slice(0, -4);
        seen.add(id);
        const atlas = readFileSync(new URL(atlasUrl.replace(/^\/pet-models\/warfront-impostors\//, ""), root));
        const image = await sharp(atlas).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        assert.deepEqual([image.info.width, image.info.height, image.info.channels], [512, 512, 4]);
        // Use the image itself as the reference. The two bats clear the
        // ground even with wings down. The minnow and eel ride above it.
        const soles = [];
        const centres = [];
        for (let col = 0; col < 4; col++) {
            let left = 128, right = 0, bottom = 0;
            for (let pixel = 0; pixel < 128 * 128; pixel++) {
                const x = pixel % 128, y = pixel >> 7;
                if (image.data[4 * (512 * y + 128 * col + x) + 3] <= 64) continue;
                left = Math.min(left, x);
                right = Math.max(right, x + 1);
                bottom = Math.max(bottom, y + 1);
            }
            centres.push((left + right) / 2);
            soles.push(bottom);
        }
        const [x, y] = warfrontAtlasPivot(id);
        const median = (samples: number[]) => {
            samples.sort((a, b) => a - b);
            return (samples[1] + samples[2]) / 2;
        };
        assert.ok(Math.abs(x * 128 - median(centres)) <= .5, id);
        if (id === "rare-18" || id === "standard-18") assert.equal(128 * y - Math.max(...soles), 8);
        else if (id === "standard-32" || id === "standard-34") assert.equal(128 * y - Math.max(...soles), 4);
        else assert.ok(Math.abs(y * 128 - median(soles)) <= .5, id);
        for (const [part, row] of Object.entries({ mouth: WARFRONT_CAST_UV[id], ...WARFRONT_PART_UV[id] })) {
            for (const [frame, uv] of row.entries()) {
                const x = (uv & 255) / 255 * 128;
                const y = (1 - (uv >>> 8) / 255) * 128;
                let opacity = 0;
                for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
                    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) {
                        if (j < 0 || j >= 128 || i < 0 || i >= 128) continue;
                        if (Math.hypot(x - i - .5, y - j - .5) >= 1) continue;
                        const pixel = (128 * Math.floor(frame / 4) + j) * 512 + 128 * (frame % 4) + i;
                        opacity = Math.max(opacity, image.data[pixel * 4 + 3]);
                    }
                }
                assert.ok(opacity >= 96, id + " release " + part + " in pose " + frame);
            }
        }
    }
    assert.deepEqual(seen, new Set(Object.keys(WARFRONT_CAST_UV)));
});

test("a mirrored, scaled and tilted card emits from the same painted pixel", () => {
    const uv = WARFRONT_CAST_UV[body.visualId][15];
    assert.notEqual(warfrontAtlasSocket(body.visualId, 15, physical), uv);
    for (const facing of [-1, 1]) {
        const point = warfrontCanvasSocket({ ...body, facing, scaleX: .6, scaleY: .75, roll: Math.PI / 2 }, ranged);
        const px = ((uv & 255) / 255 - 71 / 128) * body.baseSize * -facing * .6;
        const py = (1 - (uv >>> 8) / 255 - 116 / 128) * body.baseSize * .75;
        assert.ok(Math.abs(point.x - (body.x - py)) < 1e-9);
        assert.ok(Math.abs(point.y - (body.footY + px)) < 1e-9);
    }
});

test("shots detach on release, paws track until contact, and seeking back clears the latch", () => {
    const resolve = createWarfrontCanvasReleases();
    const shot = { technique: ranged, start: 8, contact: 14 };
    const swipe = { ...shot, technique: physical };
    const shifted = { ...body, x: 107, atlasFrame: 10 };
    assert.deepEqual(resolve(shifted, shot, 7, 390, 844), warfrontCanvasSocket(shifted, ranged));
    const origin = resolve(body, shot, 8, 390, 844);
    const paw = resolve(body, swipe, 8, 390, 844);
    assert.deepEqual(resolve(shifted, shot, 11, 390, 844), origin);
    assert.notDeepEqual(resolve(shifted, swipe, 11, 390, 844), paw);
    const hit = resolve(shifted, swipe, 14, 390, 844);
    assert.deepEqual(resolve(body, swipe, 15, 390, 844), hit);
    assert.notDeepEqual(resolve(shifted, shot, 8, 390, 844), origin);
    assert.deepEqual(resolve(body, shot, 9, 844, 390), origin);
});
