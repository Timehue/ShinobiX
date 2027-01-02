import assert from "node:assert/strict";
import test from "node:test";
import { Ray, Vector3 } from "three";
import { companionSculpt } from "./catalog.mjs";
import { birdDress, fittings } from "./bird-dress.mjs";

test("the short wing guards fold at the shoulder and each cloth fastener follows its own joint", () => {
    const birds=Object.keys(birdDress);
    assert.deepEqual(Object.keys(fittings).sort(),birds.sort());
    for (const id of birds) for (const low of [false,true]) {
        const kit=fittings[id];
        const { geometry: { sections,joints,ids,fractions,position } }=companionSculpt(id,low);
        const names=[...joints.keys()];
        const joint=(vertex)=>{
            assert.equal(fractions[vertex*4],255,id);
            return names[ids[vertex*4]];
        };
        const all=name=>sections.filter(part=>part.name===name);
        const guards=all("wing guard");
        const count=kit.leaves?.length??0;
        assert.equal(guards.length,count*2,id);
        for (const { first,stride,rings } of guards) {
            const edge=first+rings*stride;
            assert.equal(joint(first),"chest",id);
            assert.equal(joint(edge),"wing_upper."+(position[edge*3]>0?"L":"R"),id);
            assert(Math.abs(position[edge*3])>Math.abs(position[first*3]),id+" outward tip");
        }
        const clips=all("clasp").map(({first})=>joint(first));
        assert.equal(clips.filter(name=>name==="scarf").length,kit.pin?1:0,id);
        if (kit.boss)for (const side of ["L","R"]) assert(clips.includes("wing_upper."+side),id);
        for(const {first} of all("brow plate"))assert.equal(joint(first),"head",id);
        if (birdDress[id].ruff) {
            const vanes=all("breast vane");
            assert.equal(vanes.length,7,id);
            for(const {first,stride,rings} of vanes){
                assert.equal(joint(first),"neck",id);
                assert.equal(joint(first+stride*rings),"chest",id);
            }
        }
        const anklets=all("jess");
        assert.equal(anklets.length,kit.band?(kit.single?1:2):0,id);
        for(const {first} of anklets)assert.match(joint(first),/^hind_lower\.[LR]$/,id);
    }
});

// A feather can overlap its neighbours while missing the wrist beneath
// it. Trace from each quill through the arm alone, ignoring all plumage.
test("every flight feather starts inside its own folded wing", () => {
    const ray=new Ray(new Vector3(),new Vector3(.932,.245,.051).normalize());
    const a=new Vector3(), b=new Vector3(), c=new Vector3(), point=new Vector3();
    for(const id of Object.keys(birdDress))for(const low of [false,true]){
        const {geometry:{sections,index,position}}=companionSculpt(id,low);
        const quills=sections.filter(s=>s.name==="primary");
        assert.equal(quills.length,42,id);
        const coord=(i,p)=>p.fromArray(position,3*i);
        for(const part of sections.filter(s=>s.name==="upper"||s.name==="forearm")){
            const triangles=[];
            for(let i=0;i<index.length;i+=3){
                if(index[i]>=part.first && index[i]<part.first+part.count)triangles.push(i);
            }
            const wing=Math.sign(position[3*part.first]);
            for(const [i,{first,n}] of quills.entries()){
                if((i%21<7)!==(part.name==="forearm") || Math.sign(position[3*first])!==wing)continue;
                ray.origin.setScalar(0);
                for(let j=first;j<first+n;j++)ray.origin.add(coord(j,point));
                ray.origin.divideScalar(n);
                let crossings=0;
                for(const t of triangles)if(ray.intersectTriangle(coord(index[t],a),
                    coord(index[t+1],b),coord(index[t+2],c),false,point))crossings++;
                assert.equal(crossings%2,1,id+" "+(low?"battle":"source")+" quill "+i);
            }
        }
    }
});
