import assert from "node:assert/strict";
import test from "node:test";
import { companionSculpt } from "./catalog.mjs";
import { lagoonDress } from "./lagoon-dress.mjs";

function fittings(id,low) {
    const {geometry:{sections,ids,fractions,joints}}=companionSculpt(id,low);
    const names=[...joints.keys()];
    const all=key=>sections.filter(part=>part.name===key);
    const skin=i=>Array.from({length:4},(_,j)=>i*4+j)
        .filter(k=>fractions[k]).map(k=>[names[ids[k]],fractions[k]]);
    function check(key,n,at) {
        const parts=all(key);
        assert.equal(parts.length,n,id+" "+key);
        for(const part of parts) {
            const expected=typeof at==="string"?[[at,255]]:at;
            for(let i=part.first;i<part.first+part.count;i++)assert.deepEqual(skin(i),expected,id+" "+key);
        }
    }
    return {all,skin,check};
}

test("lagoon buckles follow the fabric and the sword moves rigidly with its sling",()=>{
    for(const [id,look] of Object.entries(lagoonDress))for(const low of [false,true]) {
        const {all,skin,check}=fittings(id,low);
        check("brow plate",look.plate||look.brow?1:0,"head");
        check("enamel",look.stamp?1:0,"head");
        check("clasp",look.fastener||look.badge?1:0,look.badge?"chest":"scarf");
        assert.equal(all("cuff").length,look.wrap?2:0,id);
        assert.equal(all("scale guard").length,2*(look.scutes?.length??0),id);
        assert.equal(all("sling").length,look.blade?1:0,id);
        if(look.blade) {
            const mount=skin(all("scabbard")[0].first);
            assert(mount.some(([name])=>name==="spine"),id);
            check("scabbard",15,mount);
        }
    }
});

test("cloth ends flex away from the knot and the duck's armor travels with the correct wing",()=>{
    for(const low of [false,true]) {
        for(const id of [...Object.keys(lagoonDress),"mythic-7"]) {
            const {all,skin}=fittings(id,low);
            const ribbons=all("ribbon");
            assert.equal(ribbons.length,lagoonDress[id]?.bare?0:2,id);
            for(const {first,stride,rings} of ribbons) {
                assert.deepEqual(skin(first),[["head",255]],id);
                assert.match(skin(first+stride*rings)[0][0],/^flow_silk_.*_1$/,id);
            }
        }
        const {all,skin}=fittings("mythic-7",low);
        const badges=all("wing clasp").map(({first})=>skin(first)[0][0]).sort();
        assert.deepEqual(badges,["wing_upper.L","wing_upper.R"]);
        const guards=all("wing guard");
        assert.equal(guards.length,4);
        for(const {first,stride,rings} of guards){
            const side=skin(first)[0][0].slice(-1);
            for(const [bone] of skin(first+rings*stride))assert(bone.endsWith("."+side));
        }
    }
});
