import { checkPanels } from "./check-panels.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { companionDelivery, contourStudies, paintedStudies } from "./catalog.mjs";
import { runtimePetModels } from "../lib/pet-runtime-audit.mjs";
import { Vector3 } from "three";
import { elementalTrim, trimProfiles } from "./elemental-trim.mjs";
import { client, fingerprint } from "./manifest.mjs";

test("the remaining elemental studies use existing body surfaces and preserve both move banks", async () => {
    const ids = paintedStudies.filter(id => !contourStudies.includes(id));
    assert.deepEqual(Object.keys(trimProfiles).sort(), ids.sort());
    const root = resolve(client, "public/pet-models");
    for (const id of ids) {
        const { model, path } = runtimePetModels.find(r => r.pet.id === id);
        const build = async low => {
            const source = readFileSync(low ? resolve(root, "warfront-lod", relative(root, path)) : path);
            const file = await companionDelivery(source, id, model.yawOffset, low, sculpture => {
                checkPanels(sculpture);
                const { geometry, pet } = sculpture;
                assert.equal(pet.trim, trimProfiles[id]);
                assert(geometry.position.every(Number.isFinite), id);
                assert(geometry.normal.every(Number.isFinite), id);
                assert(geometry.index.every(n => n < geometry.position.length / 3), id);
            }, true);
            return fingerprint(source, file, id);
        };
        const full = await build(false);
        const battle = await build(true);
        assert.equal(full.anatomySha256, battle.anatomySha256, id);
        assert(battle.triangles <= Math.min(15000, full.triangles * .4), id + " " + battle.triangles + "/" + full.triangles);
    }
});

test("each starter grows at least ten percent on both its card and field sheet", async () => {
    const { cardCamera } = await import("./card-light.mjs");
    const { fieldCapture, growthCamera } = await import("./field-camera.mjs");
    for (const element of ["lightning", "fire", "water", "wind", "earth"]) {
        const stages = ["", "-r", "-l"].map(s => "starter-" + element + s);
        for (const camera of [cardCamera, id => growthCamera(fieldCapture, id)]) {
            const views = stages.map(id => camera(id));
            for (const [i, view] of views.entries()) {
                const original = camera === cardCamera ? cardCamera(stages[i], false) : fieldCapture;
                assert.deepEqual({ ...view, coverage: original.coverage }, original);
                if (i) assert(view.coverage > views[i - 1].coverage * 1.1);
            }
        }
    }
});

test("Raijin Hound keeps an adult muzzle and paired temple locks at battle distance", async () => {
    const { companionSculpt } = await import("./catalog.mjs");
    for (const low of [false, true]) {
        const reach = ["starter-lightning", "starter-lightning-r", "starter-lightning-l"].map(id => {
            const { geometry } = companionSculpt(id, low, true);
            const { sections, position, joints } = geometry;
            const skull = sections.find(s => s.name === "skull");
            // Measure the skin from the eye plane. A pup's mask adds cloth
            // in front of its snout and the cub has a much larger head/body
            // ratio. Use local face units, recovered from the ear anchors.
            const head = joints.get("head").point;
            const unit = (joints.get("ear.L").point.y - head.y) / 34;
            assert(unit > 0);
            const eye = head.z + 46 * unit;
            const mask = sections.filter(s => s.name === "face wrap");
            assert.equal(mask.length, id.endsWith("-l") ? 0 : 1);
            assert.equal(sections.filter(s => s.name === "nose").length, 1 - mask.length);
            if (id.endsWith("-l")) {
                assert.equal(sections.filter(s => s.name === "brow lock").length, 4);
            }
            let tip = -Infinity;
            for (let i = skull.first; i < skull.first + skull.count; i++) {
                tip = Math.max(tip, position[i * 3 + 2]);
            }
            return (tip - eye) / unit;
        });
        assert(reach[1] > reach[0] * 1.2);
        assert(reach[2] > Math.max(reach[0], reach[1]) * 1.2);
    }
});

test("Bolt Mouse's lightning follows the tight turn of its tail on both meshes", async () => {
    const { companionSculpt } = await import("./catalog.mjs");
    for (const low of [false, true]) {
        const { pet, geometry } = companionSculpt("standard-41", low);
        const { position, sections, uv, ids, fractions } = geometry;
        const at = i => new Vector3().fromArray(position, i * 3);
        const weights = Array.from({ length: position.length / 3 }, (_, i) =>
            [0, 1, 2, 3].map(j => [ids[4 * i + j], fractions[4 * i + j] / 255]));
        const strands = [];
        elementalTrim(pet.trim, "Lightning", sections, at, weights, uv, knots => strands.push(knots), low);
        assert.equal(strands.length, 3);
        for (const knots of strands) {
            const spans = knots.slice(1).map(({p}, i) => p.distanceTo(knots[i].p));
            const length = spans.reduce((sum, n) => sum + n, 0);
            assert(length > .3);
            assert(Math.max(...spans) < length * .14, "a long chord cuts across the curl");
            assert(knots.every(k => k.r < .018), "the spark obscures the taper");
        }
    }
});
