import assert from 'node:assert/strict';
import {it} from 'node:test';
import {PET_CATALOG} from '../api/pet/_catalog';
import {GROVE_AREA,GROVE_CLEARING,rollGroveVisitor} from './first-pact-grove';
import {journeyArea, journeyWalkMask} from './first-pact-journey-world';
import {journeyPath} from './first-pact-path';

it('assigns every grove ticket exactly once and only selects wild-spawnable templates',()=>{
    const counts:Record<string,number>={};
    for(let ticket=0;ticket<10_000;ticket++){
        const id=rollGroveVisitor(limit=>limit===10_000?ticket:ticket%limit);
        const {rarity,wildSpawnable}=PET_CATALOG[id];
        assert.notEqual(wildSpawnable,false);
        counts[rarity]=(counts[rarity]??0)+1;
    }
    assert.deepEqual(counts,{mythic:1,legendary:100,rare:3000,standard:6899});
});

it('connects the east lane, house threshold and single clearing on foot',()=>{
    const city=journeyArea('tournament')!, grove=journeyArea(GROVE_AREA)!;
    const gate=city.sites.find(s=>s.target?.area===GROVE_AREA)!;
    assert.ok(journeyPath(city,journeyWalkMask(city,true),[62,48],gate.tile).length);
    const exit=grove.sites.find(s=>s.target?.area===city.id)!;
    assert.ok(journeyPath(grove,journeyWalkMask(grove,false),exit.tile,GROVE_CLEARING).length);
    assert.equal(grove.sites.filter(s=>s.id==='visitor').length,1);
});
