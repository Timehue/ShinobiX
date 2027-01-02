import assert from "node:assert/strict";
import test from "node:test";
import { companionSculpt } from "./catalog.mjs";
import { costumes } from "./companion-builds.mjs";

test("a furred hip has one closed loop with matching normals and bone weights on both sides", () => {
    const joined=[];
    for (const [id,look] of Object.entries(costumes)) {
        const open=look.hoof||!look.vest&&["cub","runner","alpha","brook","burrow","scurry"].includes(look.frame??"cub");
        if(open)joined.push(id);
        for(const low of [false,true]){
            const g=companionSculpt(id,low).geometry;
            const body=g.sections.find(s=>s.name==="torso");
            const {first,stride,rings}=body;
            for(let i=1;i<rings;i++){
                const at=(first+i*stride)*3;
                assert(g.position[at+2]>=g.position[at+2-3*stride],id+" waist ring "+i);
            }
            assert(g.normal[(first+Math.round(rings/2)*stride)*3+1]>0,id+" outward back");
            if(!open)continue;
            const links=new Set();
            const comparison=(a,b,field,width)=>{
                const array=g[field];
                assert.deepEqual(array.subarray(a*width,(a+1)*width),array.subarray(b*width,(b+1)*width),id+" "+field);
            };
            for(const side of ["L","R"]){
                for (const [limb,bone] of [["fore","front"],["hind","hind"]]) {
                    if(look.hoof&&limb==="fore")continue;
                    const section=g.sections.find(s=>s.name===bone+"_upper."+side);
                    const {stride,first,n,rings}=section;
                    const chart=g.charts[limb];
                    assert.equal(stride,n+1,id);
                    assert.equal(chart.data.length,(chart.cols+1)*(chart.rows+1),id);
                    for (let i=first;i<=first+stride*rings;i+=stride) {
                        comparison(i,i+n,"position",3);
                        comparison(i,i+n,"normal",3);
                        comparison(i,i+n,"ids",4);
                        comparison(i,i+n,"fractions",4);
                    }
                    if (id==="mythic-4" && limb==="hind") {
                        assert.equal(chart.stencil(.57/2,.323),1);
                        assert.equal(chart.stencil(1-.57/2,.323),0);
                        assert(chart.tone(.25,.34)>chart.tone(.75,.34));
                    }
                }
                const leg=g.sections.find(s=>s.name==="hind_upper."+side);
                for(let i=0;i<leg.n;i++){
                    const j=leg.seam.get(i);
                    assert(j>=body.first && j<body.first+body.count && !links.has(j),id+" "+side);
                    links.add(j);
                    comparison(leg.first+i,j,"position",3);
                    comparison(leg.first+i,j,"normal",3);
                    comparison(leg.first+i,j,"ids",4);
                    comparison(leg.first+i,j,"fractions",4);
                }
            }
        }
    }
    for (const id of ["starter-lightning-l","rare-12","rare-28","rare-45","rare-42","standard-47","mythic-12","mythic-3","rare-9"])assert(joined.includes(id),id);
});

test("a dragon's leg meets the open flank at every vertex on both meshes", () => {
    for(const id of ["legendary-11","legendary-19","legendary-25","mythic-1","mythic-6"]) {
        for(const low of [false,true]){
            const { geometry:g }=companionSculpt(id,low);
            const body=g.sections.find(s=>s.name==="torso");
            const paired=new Set();
            for(const end of ["front","hind"])for(const side of ["L","R"]){
                const name=end+"_upper."+side;
                const leg=g.sections.find(s=>s.name===name);
                if((id==="legendary-25"||id==="legendary-19") && end==="front"){
                    assert.equal(leg,undefined,id+" stands on its hind legs");
                    continue;
                }
                assert(leg,id+" missing "+name);
                for(let j=0;j<leg.n;j++){
                    const edge=leg.seam.get(j);
                    assert(edge>=body.first && edge<body.first+body.count && !paired.has(edge),id+" "+name);
                    paired.add(edge);
                    const v=leg.first+j;
                    for(const [key,n] of [["position",3],["normal",3],["ids",4],["fractions",4]]){
                        assert.deepEqual(g[key].subarray(v*n,v*n+n),g[key].subarray(edge*n,edge*n+n),id+" "+name+" "+key);
                    }
                }
            }
        }
    }
});
