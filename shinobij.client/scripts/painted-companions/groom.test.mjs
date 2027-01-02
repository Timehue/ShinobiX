import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { coatMotion } from "./groom.mjs";
import { companionSculpt } from "./catalog.mjs";

test("undercoat fibres keep their anchors and adjacent joints through a weighted bend", () => {
    const joints = new Map([["chest", {}], ["neck", {}]]);
    const coat = coatMotion(joints);
    const parent = [["neck",.34],["chest",.66]];
    const skin = Array(7*4).fill(parent);
    const xyz = [];
    for (const [i,x] of [.3,.28,.73,.65].entries()) {
        const root = new Vector3(x,0,0);
        coat.lock(i < 2 ? "ruff" : i === 2 ? "skull" : "shell",root,.04,parent,7*i);
        for (let j=0;j<7;j++) xyz.push(x,j/6*.04,0);
    }
    coat.bind(xyz,skin);
    assert.equal(joints.size,3);
    const name = [...joints.keys()].at(-1);
    assert.equal(joints.get(name).parent,"chest");
    for (const [i,w] of skin.entries()) {
        if (i >= 14 || i % 7 < 4) assert.equal(w,parent);
        else {
            assert.deepEqual(w[0],parent[0]);
            assert.ok(Math.abs(w[1][1]+w[2][1]-.66)<1e-7);
            assert.equal(w[2][0],name);
        }
    }
    assert.ok(skin[6][2][1] > skin[4][2][1]);
});

test("the polar coat and porcupine quills flex in both meshes without bending the armour", () => {
    for (const low of [false,true]) for (const id of ["legendary-13","rare-48"]) {
        const {geometry:{sections,joints,ids,fractions}} = companionSculpt(id,low,true);
        const names = [...joints.keys()];
        const assignments = new Set();
        for (let j=0;j<ids.length;j++) if (fractions[j]) assignments.add(names[ids[j]]);
        assert.ok([...assignments].some(name=>name.startsWith("flow_coat_")));
        const quill = id === "rare-48";
        assert.equal([...assignments].some(name=>name.startsWith("flow_quill_")),quill);
        const chosen = sections.filter(s=>quill ? s.name === "quill" : s.name === "ice plate");
        assert.ok(chosen.length>3);
        for (const {first,count,stride} of chosen) {
            const end = first+(quill ? stride : count);
            for (let i=first*4;i<end*4;i++) {
                if (fractions[i]) assert.ok(!names[ids[i]].startsWith("flow_"));
            }
        }
    }
});
