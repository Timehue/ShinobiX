import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { companionSculpt, studyById } from "./catalog.mjs";
import { poseJoints } from "./performance.mjs";

const lions = ["legendary-15", "mythic-15"];
const paws = [...lions, "legendary-23", "legendary-26", "mythic-0"];

test("a load-bearing paw and its shin have one closed edge on the same planted joint", () => {
    for (const id of paws) for (const low of [false,true]) {
        const {geometry:g} = companionSculpt(id,low);
        const find = name=>g.sections.find(s=>s.name===name);
        const names = [...g.joints.keys()];
        const check = (a,b,key,size) => {
            const data=g[key];
            assert.deepEqual(data.subarray(a*size,(a+1)*size),data.subarray(b*size,(b+1)*size),
                id+" "+(low?"battle":"source")+" "+key);
        };
        const pair = (a,b) => {
            check(a,b,"position",3);
            check(a,b,"normal",3);
            check(a,b,"ids",4);
            check(a,b,"fractions",4);
            check(a,b,"uv",2);
        };
        const body=find("torso");
        const hips=new Set();
        for(const end of ["front","hind"])for(const side of ["L","R"]){
            const leg=find(end+"_upper."+side),foot=find(end+"_paw."+side);
            assert.equal(leg.n,foot.n,id);
            const last=leg.rings*leg.stride;
            for(let j=0;j<leg.n;j++){
                const a=leg.first+last+j, b=foot.first+j;
                assert.equal(leg.seam.get(last+j),b,id+" heel");
                pair(a,b);
                assert.equal(names[g.ids[4*a]],foot.name,id+" support joint");
                assert.equal(g.fractions[4*a],255,id+" planted rim");
                if(leg.unroll&&j===0)pair(a+leg.n,b+foot.n);
                if(end==="hind"){
                    const k=leg.seam.get(j);
                    assert(k>=body.first && k<body.first+body.count && !hips.has(k),id+" hip");
                    hips.add(k);
                    for (const [field,size] of [["position",3],["normal",3],["ids",4],["fractions",4]])
                        check(leg.first+j,k,field,size);
                    if(lions.includes(id))check(leg.first+j,k,"uv",2);
                }
            }
        }
    }
});

// Following just the pivot misses a heel that folds through the back of
// the shin. Check both triangles on every face that bends into the paw.
test("the heel stays rounded during every stride and lifted paw greeting", () => {
    for(const id of paws)for(const low of [false,true]){
        const { pet, geometry:g }=companionSculpt(id,low);
        const keys=[...g.joints.keys()];
        const feet=g.sections.filter(s=>s.joinedPad).map(pad=>{
            const leg=g.sections.find(s=>s.name===pad.name.replace("_paw","_upper"));
            const start=Math.floor(leg.rings-leg.steps*2.65);
            const rows=Array.from({ length:leg.rings-start+1+pad.steps },(_,i)=>{
                const row=start+i;
                const at=row<=leg.rings?leg.first+row*leg.stride:pad.first+(row-leg.rings)*pad.stride;
                return Array.from({length:leg.n},(_,j)=>at+j);
            });
            return { rows, name:pad.name };
        });
        assert.equal(feet.length,4,id);
        const tmp=new Vector3(), u=new Vector3(), v=new Vector3(), radius=new Vector3();
        const outward=(a,b,c,center)=>u.subVectors(b,a).cross(v.subVectors(c,a)).dot(radius.subVectors(a,center))<0;
        for(const { name, frames } of studyById(id).moves(pet,g)){
            for(const [i,frame] of frames.entries()){
                const pose=poseJoints(g.joints);
                for(const [joint,{rotation,translation}] of frame)pose.set(joint,rotation,translation);
                const skin=index=>{
                    const point=new Vector3();
                    for(let k=4*index;k<4*index+4;k++){
                        if(!g.fractions[k])continue;
                        const key=keys[g.ids[k]], {p,q}=pose.world(key);
                        tmp.fromArray(g.position,index*3).sub(g.joints.get(key).point).applyQuaternion(q).add(p);
                        point.addScaledVector(tmp,g.fractions[k]/255);
                    }
                    return point;
                };
                for(const foot of feet){
                    const points=foot.rows.map(row=>row.map(skin));
                    const center=points.map(row=>row.reduce((a,b)=>a.add(b),new Vector3()).divideScalar(row.length));
                    for(let r=0;r+1<points.length;r++){
                        const a=points[r], b=points[r+1];
                        for(let j=0;j<a.length;j++){
                            const k=(j+1)%a.length;
                            if(!outward(a[j],a[k],b[k],center[r])||!outward(b[k],b[j],a[j],center[r+1]))
                                assert.fail([id,low,name,i,foot.name,r,j].join(" "));
                        }
                    }
                }
            }
        }
    }
});
