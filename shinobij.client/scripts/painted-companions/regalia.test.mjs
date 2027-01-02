import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { companionSculpt } from "./catalog.mjs";
import { costumes } from "./companion-builds.mjs";
import { affinitySlot } from "./affinity.mjs";
import { equipment } from "./regalia.mjs";

test("the crest stays with the skull, pins hold the silk and each plate moves with its own limb", () => {
    for (const [id,kit] of Object.entries(equipment)) for (const low of [false,true]) {
        const {geometry:{joints,ids,fractions,sections,position}}=companionSculpt(id,low);
        const names=[...joints.keys()];
        const parts=name=>sections.filter(part=>part.name===name);
        const bones=part=>{
            const attached=new Set();
            for(let i=part.first*4;i<(part.first+part.count)*4;i++){
                if (fractions[i])attached.add(names[ids[i]]);
            }
            return [...attached].sort();
        };
        const check=(name,count,expected)=>{
            const group=parts(name);
            assert.equal(group.length,count,id+" "+name);
            for (const part of group) {
                const side=position[3*part.first]>0?"L":"R";
                assert.deepEqual(bones(part),expected(side),id+" "+name+" "+side);
            }
        };
        check("brow plate",kit.brow||costumes[id]?.plate?1:0,()=>["head"]);
        check("enamel",kit.stamp?1:0,()=>["head"]);
        check("cuff star",kit.star?2:0,side=>["front_lower."+side]);
        check("sunburst",kit.diadem?5:0,()=>["head"]);
        check("sunstone",kit.diadem?1:0,()=>["head"]);
        check("pendant",kit.jewel?1:0,()=>["chest"]);
        const shin=parts("greave");
        assert.equal(shin.length,kit.greave?4:0,id);
        if(kit.greave) for(const part of shin){
            const side=position[3*part.first]>0?"L":"R";
            const attached=bones(part);
            assert(attached.includes("front_lower."+side)||attached.includes("hock."+side),id);
            assert(attached.every(bone=>bone.endsWith("."+side)),id);
        }
        check("clasp",kit.pin?1:0,()=>["scarf"]);
        check("forearm guard",kit.sleeve?(kit.single?1:2):0,side=>["front_lower."+side]);
        check(kit.stone?"mineral":"lamellar guard",2*(kit.plates?.length??0),side=>["chest","front_upper."+side]);
    }
});

test("energy follows the current tail, the nine plumes and the three venom spines in both meshes", () => {
    for(const low of [true,false]) {
        for(const [id,count] of [["legendary-24",2],["mythic-4",2],["mythic-0",18],["legendary-26",3]]) {
            const {geometry:g}=companionSculpt(id,low);
            const names=[...g.joints.keys()];
            const hosts=new Set();
            let trails=0;
            for(let i=0;i<g.affinity.length;i+=4) {
                if (g.affinity[i+3]!==19+affinitySlot(id)) continue;
                if(!g.affinity[i]&&!g.affinity[i+1])trails++;
                for(let j=i;j<i+4;j++) if(g.fractions[j]) {
                    let bone=names[g.ids[j]];
                    while(bone.startsWith("flow_"))bone=g.joints.get(bone).parent;
                    assert.match(bone,/^(?:tail_|fan_)/,id);
                    hosts.add(bone);
                }
            }
            assert.equal(trails,count,id);
            assert(hosts.has("tail_3"),id);
            if (id==="mythic-0") assert.equal([...hosts].filter(k=>k.startsWith("fan_")).length,8);
        }
    }
});

test("Kirin tassels thread through a chain link and the mane carries its blossoms", () => {
    for(const id of ["mythic-12","mythic-13"])for(const low of [false,true]){
        const {geometry:g}=companionSculpt(id,low);
        const names=[...g.joints.keys()];
        const point=i=>new Vector3().fromArray(g.position,i*3);
        function center({first,n,stride},row=0){
            const sum=new Vector3();
            for(let i=0;i<n;i++)sum.add(point(first+row*stride+i));
            return sum.divideScalar(n);
        }
        const links=g.sections.filter(s=>s.name==="chain");
        const tassels=g.sections.filter(s=>s.name==="silk");
        assert.equal(links.length,2);
        assert.equal(tassels.length,6);
        for(const strand of tassels){
            const root=center(strand);
            assert(links.some(link=>{
                const hub=center(link,13*link.steps);
                const radius=hub.distanceTo(point(link.first+13*link.steps*link.stride));
                return root.distanceTo(hub)<radius;
            }),id+" loose strand");
        }
        if(id==="mythic-12")continue;
        const pinned=g.sections.filter(s=>s.pin!==undefined);
        const anchors=new Set(pinned.map(s=>s.pin));
        assert(anchors.size>=2);
        for(const pin of anchors){
            const parts=pinned.filter(s=>s.pin===pin);
            assert.equal(parts.filter(s=>s.name==="petal").length,5);
            assert.equal(parts.filter(s=>s.name==="calyx").length,1);
            const skin=i=>[0,1,2,3].filter(k=>g.fractions[4*i+k])
                .map(k=>[names[g.ids[4*i+k]],g.fractions[4*i+k]]);
            const joint=skin(pin);
            assert(joint.some(([name])=>name.startsWith("flow_crown_")));
            for(const {first,count} of parts)for(let i=first;i<first+count;i++){
                assert.deepEqual(skin(i),joint,id+" loose flower");
            }
        }
    }
});
