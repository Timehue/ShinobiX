import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyAnatomy, verifyRig, verifyStance } from "./rig-review.mjs";

const pair = key => [key + ".L", key + ".R"];
const base = ["root", "head"];

test("painted companions keep four weight-bearing legs, even with two wings", () => {
    const paws = [...base,...["hind_upper","hind_lower","hind_paw","front_upper","front_lower","front_paw"].flatMap(pair)];
    for (const id of ["standard-24","rare-2","legendary-4","legendary-12","rare-21","standard-4"]) {
        assert.equal(verifyAnatomy(id,paws),true);
        assert.throws(() => verifyAnatomy(id,paws.slice(0,-2)), /missing front_paw/);
        assert.throws(() => verifyAnatomy(id,[...paws,...pair("hand")]), /unexpected/);
    }
    assert.throws(() => verifyAnatomy("mythic-15",paws), /missing wing_tip/);
    assert.equal(verifyAnatomy("mythic-15",[...paws,...pair("wing_tip")]),true);
    const point = key => [0,Number(key.includes("upper")),Number(key.includes("front"))];
    verifyStance("rare-2",point);
    assert.throws(() => verifyStance("rare-2",key => key==="front_paw.R"?[0,.7,1]:point(key)), /ground plane/);
});

test("fish and snakes keep fins or flexible spines without walking feet", () => {
    const tail = [...base, "tail_1", "tail_3"];
    const eel = [...tail, "fluke"];
    verifyAnatomy("standard-34", eel);
    verifyAnatomy("standard-32", [...eel, ...pair("front_lower")]);
    assert.throws(() => verifyAnatomy("standard-32", [...eel, ...pair("front_lower"), ...pair("front_paw")]), /unexpected/);
    const snake = [...tail, "tail_flex_9"];
    verifyAnatomy("rare-6", snake);
    assert.throws(() => verifyAnatomy("rare-6", [...snake, ...pair("hind_lower")]), /unexpected/);
});

test("the kraken needs eight articulated arms and a bat needs two wings with digits", () => {
    const arms = Array.from({length:24}, (_, i) => pair("curl_" + Math.floor(i / 6) + "_" + i % 6)).flat();
    verifyAnatomy("legendary-20", [...base, ...arms]);
    assert.throws(() => verifyAnatomy("legendary-20", [...base, ...arms.slice(2)]), /arm count/);
    const wings = ["ankle", "bat_wing_upper", "bat_wing_mid", "bat_wing_tip", "digit_0", "digit_1", "digit_2", "digit_3"].flatMap(pair);
    verifyAnatomy("rare-18", [...base, ...wings]);
    assert.throws(() => verifyAnatomy("rare-18", [...base, ...wings.slice(0, -1)]), /missing digit/);
    assert.throws(() => verifyAnatomy("rare-18", [...base, ...wings, ...pair("front_upper")]), /unexpected/);
});

test("a secondary joint must move, stay normalized and return to its first rotation", () => {
    const clip = {
        name: "trail_walk",
        samplers: [{input:0, output:1}],
        channels: [{target:{node:2,path:"rotation"},sampler:0}],
    };
    const json = {
        nodes: [...base, "flow_tail"].map(name => ({name})), skins:[{joints:[0,1,2]}],
        animations: [clip], bufferViews: [{byteOffset:4,byteStride:12}],
        accessors: [{count:3}, {count:3,bufferView:0,byteOffset:4,componentType:5122,normalized:true,type:"VEC4"}],
    };
    const bin = Buffer.alloc(40);
    for (const offset of [14, 26, 38]) bin.writeInt16LE(32767, offset);
    const check = () => verifyRig({json,bin}, "sample");
    assert.throws(check, /still secondary/);
    bin.writeInt16LE(0,26);
    assert.throws(check, /invalid rotation/);
    bin.writeInt16LE(32767,20);
    assert.deepEqual(check(), base);
    bin.writeInt16LE(1,32);
    assert.throws(check, /open loop/);
    clip.channels.pop();
    assert.throws(check, /missing secondary track/);
});
