import {stripTechniqueTakes} from './lib/pet-animation-authoring.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {repairStormLionDuplicateTail,selectStormLionDuplicateTail} from './lib/pet-storm-lion-single-tail.mjs';
import {loadPetDeformationProbeBytes} from './lib/pet-deformation-probe.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const original=await readFile(new URL('./fixtures/pet-storm-lion-single-tail-20261210/original.glb',import.meta.url));
const production=await readFile(new URL('../public/pet-models/roster/legendary-8.glb',import.meta.url));
const result=await repairStormLionDuplicateTail(original);

test('Storm Lion repair reproduces the shipped single-tail model byte for byte',()=>{
    assert.equal(result.report.candidateSha256,'4bc5db6505a2b0c369cfb84c5c265d27b1e4975cca270d390957659e455a4b0e');
    assert.equal(sha(stripTechniqueTakes(production)),result.report.candidateSha256);
    assert.equal(result.report.removedTriangles,2182);
    assert.equal(result.report.capTriangles,18);
    assert.deepEqual(result.report.cutLoopLengths,[20]);
    assert.equal(result.report.newCutEdgesClosed,true);
});

test('only the drooping tail is removed: body, legs, reviewed tail and every clip are preserved',async()=>{
    const a=await loadPetDeformationProbeBytes(original),b=await loadPetDeformationProbeBytes(result.bytes);
    const removed=selectStormLionDuplicateTail(a.meshes[0]);
    assert.ok(removed.size>1000&&removed.size<2000);
    // Everything in front of the cut keeps its exact position, UV and skin, and
    // the result adds no surface except cap copies of cut-boundary vertices.
    const rows=(model,keep)=>{const attrs=model.meshes[0].geometry.attributes,p=attrs.position,out=new Map();
        for(let i=0;i<p.count;i++){if(!keep(p,i))continue;out.set(['position','uv','skinIndex','skinWeight'].flatMap(name=>Array.from({length:attrs[name].itemSize},(_,k)=>attrs[name].getComponent(i,k))).join(','),[p.getX(i),p.getY(i),p.getZ(i)].join(','));}
        return out;};
    const front=(p,i)=>p.getZ(i)>-0.4;
    const after=rows(b,()=>true),before=rows(a,()=>true),beforePositions=new Set(before.values());
    for(const row of rows(a,front).keys())assert.ok(after.has(row),'a vertex in front of the cut changed');
    for(const [row,position] of after)assert.ok(before.has(row)||beforePositions.has(position),'repair introduced a new surface point');
    // The reviewed tail (tail_1/tail_2) is untouched; the tail_3-owned droop is gone.
    const owned=(model,bone)=>{const m=model.meshes[0],g=m.geometry,si=g.attributes.skinIndex,sw=g.attributes.skinWeight,index=m.skeleton.bones.findIndex(x=>x.name===bone);let n=0;
        for(let v=0;v<g.attributes.position.count;v++){let best=0,w=-1;for(let k=0;k<4;k++)if(sw.getComponent(v,k)>w){w=sw.getComponent(v,k);best=si.getComponent(v,k);}if(best===index&&g.attributes.position.getZ(v)<-0.42)n++;}return n;};
    assert.ok(owned(a,'tail_3')>500);
    assert.ok(owned(b,'tail_3')<20,'drooping tail surface remains');
    assert.ok(owned(b,'tail_1')+owned(b,'tail_2')>=owned(a,'tail_1')+owned(a,'tail_2')-120,'reviewed tail lost surface');
    const motion=clips=>clips.map(c=>{const {uuid,...data}=c.toJSON();return data;});
    assert.deepEqual(motion(b.animations),motion(a.animations));
    await assert.rejects(repairStormLionDuplicateTail(Buffer.from('wrong source')),/AssertionError/);
});
