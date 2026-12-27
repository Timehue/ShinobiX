import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {journeyArea,journeyAreas} from '../../../../shared/first-pact-journey-world';
import {frontierPlates,paintedSigns,platePropLive,roadPlates} from './journey-room-paint';

const towns=['floodbell-town','lanternwood-town','reedglass-town','embervault-town','saltwake-town','skyweir-town','tournament','home-bank'];
const sides=['cedar-house','ropewalk','salt-pans','tile-yard','letter-steps','shepherd-steps'];

test('every older town and repainted side place is one painting at two sizes',()=>{
    assert.deepEqual(Object.keys(roadPlates).sort(),[...towns,...sides].sort());
    for(const id of [...towns,...sides])for(const file of [roadPlates[id]!.art,roadPlates[id]!.small])
        assert.ok(existsSync(new URL('../../../public'+file,import.meta.url)),file);
});

test('a town or side painting covers its whole map and keeps the houses and stalls live',()=>{
    for(const id of [...towns,...sides]){
        const area=journeyArea(id)!,plate=roadPlates[id]!;
        assert.ok(plate.left<=0&&plate.top<=0&&plate.left+plate.width>=area.width&&plate.top+plate.height>=area.height,id);
        for(const art of ['home','healer','shrine','workshop','ferry-boat','lamp'])assert.ok(platePropLive(plate,art,0),id+' '+art);
    }
});

test('each main road is one painting past both ends, with its boards in the picture',()=>{
    for(const area of journeyAreas()){
        if(area.kind!=='road')continue;
        const plate=frontierPlates[area.id]!;
        assert.equal(roadPlates[area.id],undefined,area.id);
        assert.equal(plate.art,'/first-pact-plates/'+area.id+'.avif');
        assert.ok(plate.left<0&&plate.top<0&&plate.left+plate.width>area.width&&plate.top+plate.height>area.height,area.id);
        assert.ok(existsSync(new URL('../../../public'+plate.art,import.meta.url)),plate.art);
        const boards=area.sites.filter(site=>site.style==='find:kit:sign').map(site=>site.id);
        assert.ok(boards.length>=3,area.id);
        assert.deepEqual([...paintedSigns[area.id]!].sort(),boards.sort(),area.id);
    }
});
