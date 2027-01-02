import test from "node:test";
import assert from "node:assert/strict";
import { companionSculpt, paintedStudies, studyById } from "./catalog.mjs";
import { trackContacts } from "./contacts.mjs";
import { fourPaws, limbs, poseJoints } from "./performance.mjs";

// The minimum height across a whole pet is not a contact test for individual
// limbs. A pet can be standing on three feet with the fourth paw cycling.
test("standing holds every paw still, and only the greeting paw lifts", () => {
    const models = paintedStudies.filter(id => studyById(id).moves === fourPaws);
    assert(models.includes("starter-lightning-r"));
    assert(models.includes("legendary-12"));
    assert(models.includes("mythic-6"));
    assert(models.includes("legendary-17"));
    assert(models.includes("legendary-28"));
    assert(models.includes("mythic-8"));
    assert.equal(models.length, 78);
    for (const id of models) {
        const { pet, geometry } = companionSculpt(id);
        const feet = limbs(geometry.joints).map(c => c.paw ?? c.foot);
        assert.equal(feet.length, 4, id);
        const takes = studyById(id).moves(pet, geometry);
        const standing = new Map();
        let raised = false;
        for (const { name, frames } of takes) {
            if (!["trail_idle", "greeting"].includes(name)) continue;
            for (const [i, frame] of frames.entries()) {
                const pose = poseJoints(geometry.joints);
                for (const [key, { rotation, translation }] of frame) pose.set(key, rotation, translation);
                for (const key of feet) {
                    const { p, q } = pose.world(key);
                    if (name === "trail_idle" && !i) standing.set(key, { p, q });
                    const rest = standing.get(key);
                    const phase = id + " " + name + " " + i + " " + key;
                    if (name === "greeting" && key === "front_paw.L" && i > 0 && i < frames.length - 1) {
                        if (p.y > rest.p.y + .01) raised = true;
                        assert(p.y >= rest.p.y - 1e-6, phase);
                    } else {
                        assert(p.distanceTo(rest.p) < 1e-6, phase);
                        assert(q.angleTo(rest.q) < 1e-6, phase);
                    }
                }
            }
        }
        assert(raised, id + " must visibly greet");
    }
});

test("a wrapped paw clears the floor before the wrist rolls forward", () => {
    // The short stride, the long toe and the projecting digging claw
    // each set a different limit on the safe rotation after toe-off.
    for (const id of ["rare-45", "standard-40", "standard-47"]) {
        for (const low of [false, true]) {
            const { limits: [, feet] } = trackContacts(id, low);
            assert(Number.isFinite(feet) && feet >= -.0001, id + " below ground " + feet);
        }
    }
});

test("the tapir plants four forefoot nails and three hindfoot nails on each side", () => {
    for (const low of [false, true]) {
        const { geometry: g } = companionSculpt("rare-46", low);
        const bones = [...g.joints.keys()];
        const count = new Map();
        const nails = g.sections.filter(s => s.name === "nail");
        assert.equal(nails.length, 14);
        for (const { first, count: size } of nails) {
            const key = bones[g.ids[4 * first]];
            count.set(key, 1 + (count.get(key) ?? 0));
            const bottom = [];
            for (let i = first; i < first + size; i++) {
                assert.equal(g.fractions[4 * i], 255);
                assert.equal(bones[g.ids[4 * i]], key);
                if (Math.abs(g.position[3 * i + 1]) < 1e-6) bottom.push(i);
            }
            assert(bottom.length >= 8, key + " needs a flat base");
        }
        for (const side of ["L", "R"]) {
            assert.equal(count.get("front_paw." + side), 4);
            assert.equal(count.get("hind_paw." + side), 3);
        }
    }
});

test("paws clear their cuffs on a returning stride and a two-paw greeting", () => {
    for (const id of ["rare-1", "rare-45", "standard-40", "standard-15", "starter-lightning-l"]) {
        const { pet, geometry } = companionSculpt(id);
        const forelegs = limbs(geometry.joints).filter(c => c.front);
        assert.equal(forelegs.length, 2);
        assert(geometry.sections.filter(s => s.name === "wrap").length >= 4, id);
        for (const { name, frames } of studyById(id).moves(pet, geometry)) {
            for (const [i, frame] of frames.entries()) {
                const pose = poseJoints(geometry.joints);
                for (const [key, { rotation, translation }] of frame) pose.set(key, rotation, translation);
                for (const { upper, foot, length } of forelegs) {
                    const reach = pose.world(upper).p.distanceTo(pose.world(foot).p) / length;
                    const label = id + " " + name + " " + i + " " + foot;
                    assert(reach >= .68, label + " elbow closes over the cuff");
                }
            }
        }
    }
});

test("a grasp has four curled fingers and a thumb that keeps its thickness across the fist", () => {
    for (const low of [false, true]) {
        const { geometry: g } = companionSculpt("rare-20", low);
        const bones = [...g.joints.keys()];
        for (const side of ["L", "R"]) {
            const hand = g.sections.filter(p => bones[g.ids[p.first * 4]] === "front_paw." + side);
            assert.equal(hand.filter(p => p.name === "digit").length, 4);
            const thumbs = hand.filter(p => p.name === "thumb");
            assert.equal(thumbs.length, 1);
            const { first, rings, n, stride } = thumbs[0];
            // A projected thumb used to collapse to a thin strip at the bend.
            // Check both diameters in 3D, even when the pad points sideways.
            for (let i = 1; i < rings; i++) {
                const diameters = [];
                for (let j = 0; j < n / 2; j++) {
                    const a = (first + i * stride + j) * 3;
                    const b = a + n * 1.5;
                    diameters.push(Math.hypot(...[0,1,2].map(k => g.position[a + k] - g.position[b + k])));
                }
                assert(Math.min(...diameters) > .78 * Math.max(...diameters), side + " flattened thumb");
            }
        }
    }
});

test("guardian limbs carry one continuous painting between their joints", () => {
    for(const id of ["legendary-27","legendary-29","mythic-2","mythic-9"]) for(const low of [false,true]){
        const {geometry:g}=companionSculpt(id,low);
        const keys=[...g.joints.keys()];
        const pieces=g.sections.filter(p=>p.name==="shoulder"||p.name==="haunch");
        assert.equal(pieces.length,4,id);
        for(const section of pieces){
            const {first,count,name,n,rings,seam}=section;
            const label=id+" "+name;
            // A UV split directly across the knee or elbow produces
            // the telltale line even without a break in the geometry.
            assert.equal(seam.size,0,label);
            assert.equal(count,(rings+1)*n,label);
            const arm=name==="shoulder";
            const limb=arm?"front_":"hind_";
            const side=g.position[3*(first+Math.trunc(rings/2)*n)]>0?".L":".R";
            const bones=new Set();
            for(let i=first;i<first+count;i++){
                for(let j=4*i;j<4*i+4;j++)if(g.fractions[j])bones.add(keys[g.ids[j]]);
                if(i===first||(i-first)%n)continue;
                const a=2*(i-n),b=2*i;
                assert(Math.hypot(g.uv[b]-g.uv[a],g.uv[b+1]-g.uv[a+1])<.026,label+" paint jump");
            }
            assert.deepEqual(bones,new Set([limb+"upper"+side,limb+"lower"+side]),label);
        }
    }
});

test("secondary nape feathers bend into the crest and ice locks stay rooted to the head", () => {
    const ids = ["legendary-6", "legendary-16", "mythic-5", "mythic-10", "mythic-2"];
    for (const id of ids) for (const low of [false, true]) {
        const { geometry: g } = companionSculpt(id, low);
        const bones = [...g.joints.keys()];
        const ice = id === "mythic-2";
        const fringe = g.sections.filter(s => s.name === (ice ? "rime fringe" : "nape vane"));
        assert(fringe.length >= (low ? 5 : 7), id);
        for (const { first, count, n } of fringe) {
            const attachments = index => {
                const joints = new Set();
                for (let j = index * 4; j < (index + n) * 4; j++) {
                    if (g.fractions[j] > 0) joints.add(bones[g.ids[j]]);
                }
                return [...joints];
            };
            assert.deepEqual(attachments(first), ["head"], id + " loose base");
            assert.deepEqual(attachments(first + count - n), [ice ? "head" : "crest"], id + " stiff tip");
        }
    }
});

test("the dragon hock clears the folded thigh on recovery", () => {
    for(const id of ["legendary-11","legendary-19","legendary-25","mythic-1","mythic-6"]){
        const {pet,geometry:g}=companionSculpt(id);
        const hind=limbs(g.joints).filter(c=>!c.front);
        assert.equal(hind.length,2,id);
        for(const {name,frames} of studyById(id).moves(pet,g)){
            for(const [i,frame] of frames.entries()){
                const pose=poseJoints(g.joints);
                for(const [key,{rotation,translation}] of frame)pose.set(key,rotation,translation);
                for(const {upper,lower,foot,length} of hind){
                    const hip=pose.world(upper).p, knee=pose.world(lower).p, heel=pose.world(foot).p;
                    const label=id+" "+name+" "+i+" "+upper;
                    assert(hip.y-heel.y>.36*length,label+" raised heel");
                    const angle=hip.clone().sub(knee).angleTo(heel.clone().sub(knee));
                    assert(angle>.84,label+" folded knee");
                }
            }
        }
    }
});
