import assert from "node:assert/strict";
import test from "node:test";
import { companionSculpt } from "./catalog.mjs";
import { costumes } from "./companion-builds.mjs";
import { castSockets } from "./cast-sockets.mjs";

test("the mask covers the muzzle through to the nape and leaves the eyes above the rim", () => {
    const masked = Object.keys(costumes).filter(id => costumes[id].mask);
    assert.equal(masked.length, 6);
    for (const id of masked) for (const low of [false, true]) {
        const sculpture = companionSculpt(id, low);
        const { sections, joints, position } = sculpture.geometry;
        const mask = sections.find(part => part.name === "face wrap");
        assert(mask, id);
        const { first, stride, rings, n } = mask;
        const head = joints.get("head").point;
        const eye = head.y + (joints.get("ear.L").point.y - head.y) * 7 / 34;
        const [, mouth] = castSockets(id, low, sculpture);
        assert(mouth > first && mouth < first + stride * rings, id + " covered mouth");
        const at = (i, j, axis) => position[3 * (first + i * stride + j) + axis];
        for (let j = 0; j < n; j++) {
            if (Math.cos(j * 2 * Math.PI / n) > .4) {
                assert(at(0, j, 1) < eye, id + " eye line");
            }
        }
        const back = n / 2;
        const width = at(0, back, 1) - at(rings, back, 1);
        assert(width > .04 && width < .13, id + " nape width " + width);
        assert(at(0, back, 2) < head.z && at(rings, back, 2) < head.z, id + " return fold");
    }
});

test("the clothed upper legs and bare legs share each cuff vertex through any pose", () => {
    const outfits = Object.keys(costumes).filter(id => costumes[id].vest);
    assert.equal(outfits.length, 5);
    for (const id of outfits) for (const low of [false, true]) {
        const { geometry: { sections, position, ids, fractions } } = companionSculpt(id, low);
        const limbs = sections.filter(s => /^(?:front|hind)_upper\.[LR]$/.test(s.name));
        const sleeves = sections.filter(s => s.name === "sleeve");
        assert.equal(limbs.length, 4, id);
        assert.equal(sleeves.length, 4, id);
        for (const { first, stride, rings, n } of sleeves) {
            const cuff = first + stride * rings;
            const leg = limbs.find(({ first: i }) => [0, 1, 2].every(a =>
                position[i * 3 + a] === position[cuff * 3 + a]));
            assert(leg && leg.n === n, id + " unmatched sleeve");
            for (const data of [position, ids, fractions]) {
                const size = data === position ? 3 : 4;
                const ring = i => data.subarray(size * i, size * (i + n));
                assert.deepEqual(ring(cuff), ring(leg.first), id + " " + leg.name);
            }
            limbs.splice(limbs.indexOf(leg), 1);
        }
    }
});

test("a bandana wraps behind the neck and drapes over the brisket", () => {
    const wrapped = Object.keys(costumes).filter(id => {
        const look = costumes[id];
        return look.scarf && (look.band || look.blind) && !look.plates;
    });
    assert(wrapped.length >= 28);
    for (const id of wrapped) for (const low of [false, true]) {
        const { geometry: { sections, position, joints } } = companionSculpt(id, low);
        const { first, rings, stride, n } = sections.find(part => part.name === "scarf");
        const point = (row, around) => {
            const i = first + Math.round(rings * row) * stride + Math.round(n * around);
            return position.subarray(3 * i, 3 * i + 3);
        };
        const width = row => point(row, .25)[0] - point(row, .75)[0];
        const scale = width(.4);
        const chest = joints.get("chest").point;
        const [, high, back] = point(.31, .5);
        const [, lowTip, front] = point(.84, 0);
        assert(back < chest.z - .055 * scale && high > chest.y + .29 * scale, id + " nape");
        assert(high - lowTip > .55 * scale, id + " fold");
        assert(front - chest.z > .37 * scale && front - chest.z < 1.11 * scale, id + " tip");
        assert(width(.65) > .94 * scale, id + " shoulders");
    }
});

test("a fitted tunic follows the spine and each rolled sleeve follows its own foreleg", () => {
    const dressed = Object.keys(costumes).filter(id => costumes[id].surcoat);
    assert.deepEqual(new Set(dressed), new Set([
        "standard-2", "standard-9", "standard-12", "standard-15", "standard-46", "standard-49",
        "rare-21", "rare-23", "rare-30", "rare-40", "rare-41", "rare-43", "rare-48", "rare-49",
        "legendary-4", "legendary-8",
    ]));
    for (const id of dressed) for (const low of [false, true]) {
        const { geometry } = companionSculpt(id, low);
        const { sections, position, ids, fractions, joints } = geometry;
        const names = [...joints.keys()];
        const attached = (start, count) => {
            const result = new Set();
            for (let i = 4 * start; i < 4 * (start + count); ++i) {
                if (fractions[i]) result.add(names[ids[i]]);
            }
            return [...result].sort();
        };
        const coat = sections.find(x => x.name === "surcoat");
        assert(coat, id);
        assert.deepEqual(attached(coat.first, coat.count), ["chest", "pelvis", "spine"], id);
        const sides = new Set();
        for (const sleeve of sections.filter(x => x.name === "sleeve")) {
            const { first, stride, rings } = sleeve;
            const cuff = first + stride * rings;
            const side = position[3 * cuff] > 0 ? "L" : "R";
            assert.deepEqual(attached(first, stride), ["chest"], id + " shoulder");
            assert.deepEqual(attached(cuff, stride), ["front_upper." + side], id + " cuff");
            sides.add(side);
        }
        assert.equal(sides.size, 2, id);
        const [sash] = sections.filter(x => x.name === "sash");
        assert(sash && attached(sash.first, sash.count).includes("spine"), id + " sash");
    }
});

test("a runner's scarf knot remains on the outer fold with both streamers attached", () => {
    const tied = Object.entries(costumes).filter(([, look]) => look.frame === "runner" && look.scarf && !look.band);
    assert(tied.length >= 6);
    for (const [id] of tied) for (const low of [false, true]) {
        const { geometry: { sections, position } } = companionSculpt(id, low);
        const parts = name => sections.filter(s => s.name === name);
        const [knot] = parts("silk knot"), [scarf] = parts("scarf"), ends = parts("silk");
        assert.equal(ends.length, 2, id);
        const span = ({ first, count }, axis) => {
            const coordinates = Array.from({ length: count }, (_, i) => position[(first + i) * 3 + axis]);
            return [Math.min(...coordinates), Math.max(...coordinates)];
        };
        const [outer, inner] = span(knot, 0);
        const [fold] = span(scarf, 0);
        assert(outer < fold && inner > fold, id + " side fastening");
        for (const end of ends) for (let axis = 0; axis < 3; axis++) {
            const [a, b] = span(knot, axis);
            const [lo, hi] = span({first: end.first, count: end.stride}, axis);
            assert(lo < b && hi > a, id + " streamer root " + axis);
        }
    }
});

test("the brow guard stays on the skull and only the free ends flutter", () => {
    const guards = Object.keys(costumes).filter(id => costumes[id].plate);
    assert(guards.length > 5);
    for (const id of guards) for (const low of [false, true]) {
        const { geometry: { sections, joints, ids, fractions } } = companionSculpt(id, low);
        const names = [...joints.keys()];
        const parts = name => sections.filter(section => section.name === name);
        const skin = vertex => Array.from(ids.subarray(vertex * 4, vertex * 4 + 4))
            .filter((_, i) => fractions[vertex * 4 + i] > 0)
            .map(n => names[n]);
        for (const name of ["brow plate", "brow backing", "headband"]) {
            const all = parts(name);
            assert.equal(all.length, 1, id + " " + name);
            const [{ first, count }] = all;
            for (let i = first; i < first + count; i++) {
                assert.deepEqual(skin(i), ["head"], id + " rigid " + name);
            }
        }
        const pins = parts("rivet").filter(p => skin(p.first).includes("head"));
        assert.equal(pins.length, 4, id + " studs");
        assert.equal(parts("ribbon").length, 2, id + " band ends");
        for (const { first, stride, rings } of parts("ribbon")) {
            assert.deepEqual(skin(first), ["head"], id + " loose root");
            assert(skin(first + stride * rings).some(b => /^flow_silk_.*_1$/.test(b)), id + " stiff tip");
        }
    }
});
