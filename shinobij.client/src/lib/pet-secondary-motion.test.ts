import assert from "node:assert/strict";
import { test } from "node:test";
import { Bone, Group, Quaternion } from "three";
import { createPetSecondaryMotion } from "./pet-secondary-motion";

function study(element = "Wind") {
    const surface = new Group();
    const wrist = new Bone(), shaft = new Bone(), tip = new Bone();
    wrist.name = "wing_tipL";
    shaft.name = "flow_vane_L_2_3_0";
    tip.name = "flow_vane_L_2_3_1";
    surface.add(wrist);
    wrist.add(shaft);
    shaft.add(tip);
    const outline = surface.clone();
    const rig = createPetSecondaryMotion(surface, outline, element);
    const idle = { delta: 1/60, drive: 0, charge: 0, recoil: 0, resting: false, fallen: false, travelClip: false };
    function tick(time: number, inputs: Partial<typeof idle> = {}) {
        rig.restore();
        rig.apply({ time, ...idle, ...inputs });
        assert.ok(shaft.quaternion.equals(outline.getObjectByName(shaft.name)!.quaternion));
        assert.ok(tip.quaternion.equals(outline.getObjectByName(tip.name)!.quaternion));
    }
    return { rig, wrist, shaft, tip, tick };
}

test("the lower jaw opens in one plane on release and settles after recoil", () => {
    const head = new Bone(), jaw = new Bone();
    jaw.name = "flow_jaw_C_0_0_0";
    head.add(jaw);
    const outline = head.clone();
    const rig = createPetSecondaryMotion(head, outline, "Fire", "legendary-4");
    function step(drive: number, recoil: number, travelClip = false) {
        for (let i=0; i<30; i++) {
            rig.restore();
            head.rotation.y += .04;
            rig.apply({ time:i/60, delta:1/60, drive, charge:0, recoil, resting:false, fallen:false, travelClip });
            assert.equal(jaw.quaternion.y, 0);
            assert.equal(jaw.quaternion.z, 0);
            assert.ok(jaw.quaternion.equals(outline.children[0].quaternion));
        }
        return jaw.rotation.x;
    }
    assert.ok(step(1,0) > .14);
    assert.ok(step(0,1) < -.03);
    assert.ok(Math.abs(step(1,0,true)) < .002);
    rig.reset();
    assert.ok(jaw.quaternion.equals(new Quaternion()));
});

test("flight feather tips lag, share ink and hold the battle clock during a hit", () => {
    const { wrist, shaft, tip, tick, rig } = study();
    tick(0);
    for (let i = 1; i <= 8; i++) tick(i/60, { drive: 1 });
    assert.ok(shaft.quaternion.angleTo(tip.quaternion) > .02);
    const a = shaft.quaternion.clone(), b = tip.quaternion.clone();
    for (let i = 0; i < 36; i++) tick(8/60, { delta: 0, recoil: 1 });
    assert.ok(shaft.quaternion.equals(a) && tip.quaternion.equals(b));
    rig.reset();
    assert.ok(shaft.quaternion.equals(new Quaternion()) && tip.quaternion.equals(new Quaternion()));
    assert.ok(wrist.quaternion.equals(new Quaternion()));
});

test("a turn pushes the free end back and does not accumulate into unkeyed takes", () => {
    const moving = study(), control = study();
    for (let i = 0; i < 18; i++) {
        moving.wrist.rotation.y = i * .052;
        moving.tick(i/60);
        control.tick(i/60);
    }
    assert.ok(moving.shaft.rotation.y < control.shaft.rotation.y - .03);
    moving.rig.restore();
    assert.ok(moving.shaft.quaternion.equals(new Quaternion()));
    assert.ok(Math.abs(moving.wrist.rotation.y - 17 * .052) < 1e-6);
});

test("an authored base pose survives an impact and a settled KO at low frame rates", () => {
    const { shaft, tick, rig } = study("Fire");
    shaft.rotation.x = .18;
    const authored = shaft.quaternion.clone();
    for (let i = 0; i < 8; i++) tick(i*.1, { delta: .1, recoil: 2 });
    assert.ok(shaft.quaternion.angleTo(authored) > .02);
    for (let i = 8; i < 38; i++) tick(i*.1, { delta: .1, fallen: true });
    assert.ok(shaft.quaternion.angleTo(authored) < .0001);
    rig.restore();
    assert.ok(shaft.quaternion.equals(authored));
});

test("element timing and 30/60 fps response remain distinct and stable", () => {
    const sample = (element: string, fps: number) => {
        const body = study(element);
        for (let i = 0; i < fps; i++) body.tick(i/fps, { delta: 1/fps, charge: 1 });
        return body.shaft.quaternion;
    };
    const air = sample("Wind", 60);
    assert.ok(air.angleTo(sample("Water", 60)) > .04);
    assert.ok(air.angleTo(sample("Wind", 30)) < .027);
});

test("lifted arms ripple along their links and leave grounded sockets planted", () => {
    const body = new Group();
    for (const name of ["curl_0_0L", "curl_0_1L", "curl_0_2L", "curl_2_2.R", "curl_2_5.R", "bank_upper_armR"]) {
        const joint = new Bone();
        joint.name = name;
        body.add(joint);
    }
    const ink = body.clone();
    const rig = createPetSecondaryMotion(body, ink, "Water");
    for (let i = 0; i < 42; i++) {
        rig.restore();
        rig.apply({ time:i/60, delta:1/60, drive:1, recoil:0, charge:.2, resting:false, fallen:false, travelClip:false });
    }
    const joints = body.children.map(o => o.quaternion);
    for (const i of [0,1,5]) assert.ok(joints[i].equals(new Quaternion()));
    assert.ok(joints[3].angleTo(joints[4]) > .07);
    for (const i of [2,3,4]) assert.ok(ink.children[i].quaternion.equals(joints[i]));
    rig.restore();
    assert.ok(joints.every(q => q.equals(new Quaternion())));
});

test("charging lifts the undercoat and quills, lunging tucks them, and plates follow only the chest", () => {
    const chest = new Bone();
    for (const name of ["flow_coat_L_2_0_0","flow_coat_R_2_1_0","flow_quill_R_0_2_0","ice_plate"]) {
        const b = new Bone();
        b.name = name;
        chest.add(b);
    }
    const ink = chest.clone(), dynamics = createPetSecondaryMotion(chest, ink, "Earth");
    const frame = (charge: number, drive: number) => {
        for (let step = 0; step < 24; step++) {
            dynamics.restore();
            dynamics.apply({ time: step/30, delta: 1/30, charge, drive, recoil: 0, resting:false, fallen:false, travelClip:false });
            for (const [i,node] of chest.children.entries()) {
                assert.ok(node.quaternion.equals(ink.children[i].quaternion));
                assert.ok(node.quaternion.angleTo(new Quaternion()) < .4);
            }
        }
    };
    const [left,right,quill,plate] = chest.children;
    frame(1,0);
    assert.ok(left.rotation.z > .06 && right.rotation.z < -.06 && quill.rotation.x > .09);
    frame(0,1);
    assert.ok(left.rotation.y > .06 && right.rotation.y < -.06 && quill.rotation.x < -.012);
    assert.ok(plate.quaternion.equals(new Quaternion()) && chest.quaternion.equals(new Quaternion()));
    dynamics.reset();
    assert.ok(chest.children.every(node => node.quaternion.equals(new Quaternion())));
});

test("the wing web keeps breathing between flight cycles and holds on contact", () => {
    const body = new Group();
    for (const name of ["bat_wing_upperL","bat_wing_midL","bat_wing_tipL","digit_0L","digit_3L","bat_wing_upperR"]) {
        const joint = new Bone();
        joint.name = name;
        body.add(joint);
    }
    const rig = createPetSecondaryMotion(body,null,"Wind");
    const joints = body.children.map(o => o.quaternion);
    function frame(time: number, travelClip: boolean, delta=1/60) {
        rig.restore();
        rig.apply({time,delta,drive:0,recoil:0,charge:0,resting:false,fallen:false,travelClip});
    }
    frame(0,true);
    assert.ok(joints.every(q=>q.equals(new Quaternion())));
    for(let i=0;i<36;i++) frame(i/60,false);
    assert.ok(joints[0].angleTo(joints[5])>.16);
    assert.ok(joints[3].angleTo(joints[4])>.014);
    const held=joints.map(q=>q.clone());
    frame(9,false,0);
    assert.ok(joints.every((q,i)=>q.equals(held[i])));
    rig.reset();
    assert.ok(joints.every(q=>q.equals(new Quaternion())));
});

test("combat tails follow the hip, settle from the tip and respect floor and hit holds", () => {
    function make(id: string, coil = false) {
        const hip = new Bone();
        hip.name = "pelvis";
        const joints: Bone[] = [];
        for (let i=1;i<=(coil ? 9 : 3);i++) {
            const node = new Bone();
            node.name = !coil ? "tail_"+i : i%3===1 ? "tail_"+((i+2)/3) : "tail_flex_"+i;
            (joints.at(-1) ?? hip).add(node);
            joints.push(node);
        }
        const ink = hip.clone();
        const dynamics = createPetSecondaryMotion(hip, ink, "Water", id);
        const beat = (n: number, travelClip=false, delta=1/60) => {
            dynamics.restore();
            hip.rotation.y += delta * (n>20 && n<30 ? 2.4 : 0);
            dynamics.apply({time:n/60,delta,drive:n>20 ? 1 : 0,charge:0,recoil:0,resting:false,fallen:false,travelClip});
            for(const b of joints) {
                assert.ok(b.quaternion.equals(ink.getObjectByName(b.name)!.quaternion));
                assert.ok(b.quaternion.angleTo(new Quaternion()) < .23);
            }
        };
        return {joints,dynamics,beat};
    }
    const lion = make("mythic-15"), pup = make("starter-lightning"), coil = make("standard-11",true);
    for (const rig of [lion,pup,coil]) {
        rig.beat(0, true);
        assert.ok(rig.joints.every(b=>b.quaternion.equals(new Quaternion())));
        for(let i=1;i<40;i++) rig.beat(i);
        const tip = rig.joints.at(-1)!;
        const held = tip.quaternion.clone();
        assert.ok(held.angleTo(rig.joints[0].quaternion)>.015);
        for(let i=0;i<60;i++) rig.beat(40,false,0);
        assert.ok(held.equals(tip.quaternion));
    }
    assert.ok(lion.joints[2].quaternion.angleTo(pup.joints[2].quaternion) > .035);
    assert.ok(coil.joints.slice(0,6).every(b=>b.quaternion.equals(new Quaternion())));
    assert.ok(coil.joints.slice(6).every(b=>b.rotation.x===0 && b.rotation.z===0));
    for (const rig of [lion,pup,coil]) {
        rig.dynamics.reset();
        assert.ok(rig.joints.every(b=>b.quaternion.equals(new Quaternion())));
    }
});
