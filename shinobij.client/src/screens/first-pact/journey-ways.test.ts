import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync } from 'node:fs';
import { FRONTIER, frontierLinkId } from '../../../../shared/first-pact-frontier';
import { journeyArea, journeyAreas, journeyWalkMask, type JourneyArea, type JourneySite, type Tile } from '../../../../shared/first-pact-journey-world';
import { frontierPlates } from './journey-room-paint';
import { areaWays, wayCrossing, wayLook, waysReady, waySwap, WAY_BEATS, WAY_SHEET, WAYS, type WayPiece, type WayScene } from './journey-ways';

const links=FRONTIER.flatMap(file=>file.links.filter(link=>link.obstacle));
const doors=[...journeyAreas()].flatMap(area=>area.sites.filter(site=>site.obstacle).map(site=>({area,site})));
const pieces=Object.values(WAYS).flatMap(look=>[look!.closed,look!.opened,look!.far?.closed,look!.far?.opened].flatMap(list=>list??[]) as WayPiece[]);
const way=(area:JourneyArea,key:string)=>area.sites.find(site=>site.obstacle&&site.key===key)!;
/** The sixteen ways whose painting shows them open, so they need a piece while shut. */
const paintedOpen=[
    'bellfoot-sump:29,11>bellfoot-pit','owl-vaults:18,18>owl-vaults','root-stair:11,3>root-stair-high',
    'reed-maze:25,28>glasswater-grotto','spoil-road:22,30>spoil-road','kiln-line:50,21>underlode',
    'knockers-gallery:33,11>knockers-rest','breakwater:35,13>breakwater','cornice-walk:16,46>cornice-walk',
    'cornice-walk:14,31>cornice-walk','cornice-walk:17,12>cornice-walk','ice-stair-foot:12,14>ice-stair-foot',
    'weir-vault:31,17>weir-vault-deep','fold-track:26,17>fold-track','undercourt-rows:18,14>undercourt-rows',
    'the-unfenced:14,15>the-unfenced',
];

test('all forty ways have a look, and nothing else does',()=>{
    assert.equal(links.length,40);
    assert.deepEqual(Object.keys(WAYS).sort(),links.map(frontierLinkId).sort());
    assert.equal(doors.length,80);
    for(const {area,site} of doors)assert.ok(wayLook(area.id,site),area.id+'/'+site.id);
});

test('a way is only painted over in the state its plate does not show',()=>{
    assert.equal(paintedOpen.length,16);
    for(const [key,look] of Object.entries(WAYS)){
        const open=paintedOpen.includes(key);
        assert.equal(!!look!.closed?.length,open,key+': closed piece');
        if(!open)assert.ok(look!.opened?.length,key+': opened piece');
        if(!open)assert.ok(!look!.far?.closed,key+': far closed piece');
    }
    // Only the two frozen ways light a brazier on top of losing their ice.
    assert.deepEqual(paintedOpen.filter(key=>WAYS[key]!.opened),['ice-stair-foot:12,14>ice-stair-foot','weir-vault:31,17>weir-vault-deep']);
});

test('every piece lies inside its plate, beside the way it belongs to',()=>{
    for(const {area,site} of doors){
        const plate=frontierPlates[area.id],look=wayLook(area.id,site)!,where=area.id+'/'+site.id;
        assert.ok(plate,where+': no plate');
        const ends:Tile[]=[site.tile,...(site.target!.area===area.id?[[site.target!.x,site.target!.y] as const]:[])];
        for(const [art,x,y,w,h] of [...look.closed,...look.opened]){
            assert.ok(w>0&&h>0,where);
            assert.ok(x>=plate.left&&y>=plate.top&&x+w<=plate.left+plate.width&&y+h<=plate.top+plate.height,where+': '+[x,y,w,h]+' leaves the plate');
            if(typeof art==='number')assert.ok(Number.isInteger(art)&&art>=0&&art<3,where+': cell '+art);
            else assert.match(art,/^\/first-pact-plates\/way-[a-z-]+\.avif$/);
            const gap=Math.min(...ends.map(([tx,ty])=>Math.hypot(Math.max(x-tx-1,0,tx-x-w),Math.max(y-ty-1,0,ty-y-h))));
            assert.ok(gap<=2.5,where+': a piece lies '+gap.toFixed(1)+' tiles from the way');
        }
    }
});

test('every painted cell of the lights sheet is used and each patch fits one place',()=>{
    const frames=new Set(pieces.map(([art])=>art).filter(art=>typeof art==='number'));
    assert.deepEqual([...frames].sort((a,b)=>a-b),[0,1,2]);
    const patches=pieces.map(([art])=>art).filter(art=>typeof art==='string');
    assert.equal(patches.length,39);
    assert.equal(new Set(patches).size,39);
    // A patch carries the ground around it, so it may not drift or sink as it goes.
    for(const [key,look] of Object.entries(WAYS))if(look!.leave==='blow')
        assert.ok([...look!.closed??[],...look!.far?.closed??[]].every(([art])=>typeof art==='number'),key);
});

test('every painted file is installed, and none is left over',()=>{
    const arts=new Set(pieces.map(([art])=>typeof art==='number'?WAY_SHEET:art)),plates=new URL('../../../public/first-pact-plates/',import.meta.url);
    assert.ok(existsSync(plates));
    assert.deepEqual(readdirSync(plates).filter(name=>name.startsWith('way-')).map(name=>'/first-pact-plates/'+name).sort(),[...arts].sort());
});

test('walking into a way always meets blocked ground first, from both ends',()=>{
    let within=0;
    for(const {area,site} of doors){
        const look=wayLook(area.id,site)!,[x,y]=site.tile,where=area.id+'/'+site.id;
        assert.equal(Math.abs(look.dir[0])+Math.abs(look.dir[1]),1,where+': not a straight line');
        const nx=x+look.dir[0],ny=y+look.dir[1],inside=nx>=0&&ny>=0&&nx<area.width&&ny<area.height;
        for(const restored of [false,true])assert.ok(!inside||!journeyWalkMask(area,restored)[ny*area.width+nx],where+': '+[nx,ny]+' is open ground');
        if(site.target!.area!==area.id)continue;
        within++;
        const back=area.sites.find(s=>s!==site&&s.key===site.key)!;
        assert.deepEqual(wayLook(area.id,back)!.dir.map(n=>n+0),look.dir.map(n=>0-n),where+': the two ends face each other');
    }
    assert.equal(within,64);
    for(const [key,look] of Object.entries(WAYS)){
        const across=key.split(':')[0]!==key.split('>')[1];
        assert.equal(!!look!.dir,across,key+': dir');
        assert.equal(!!look!.far,across,key+': far');
    }
});

test('each end of a way that leaves the area shows its own pieces',()=>{
    const key='kiln-line:50,21>underlode',near=journeyArea('kiln-line')!,far=journeyArea('underlode')!;
    assert.deepEqual(wayLook(near.id,way(near,key))!.closed,[['/first-pact-plates/way-clay-adit.avif',49.009,18.007,3,3.294]]);
    const look=wayLook(far.id,way(far,key))!;
    assert.deepEqual(look.closed,[['/first-pact-plates/way-clay-back.avif',43.2,8.49,4.61,5.021]]);
    assert.deepEqual(look.dir,[1,0]);
    assert.equal(look.leave,'fade');
    // The grotto's painting already suits the opened way.
    const grotto=journeyArea('glasswater-grotto')!,fall=wayLook(grotto.id,way(grotto,'reed-maze:25,28>glasswater-grotto'))!;
    assert.deepEqual([fall.closed,fall.opened],[[],[]]);
    assert.equal(wayLook(near.id,near.sites.find(site=>!site.obstacle)!),undefined);
});

test('a way turns from shut to open during its own scene and stays open',()=>{
    const area=journeyArea('breakwater')!,site=areaWays(area)[0],key=site.key!;
    const scene:WayScene={key,site,species:'standard-01',element:'Wind',start:5000};
    const at=(ms:number,still=false)=>waySwap(true,scene,key,5000+ms,still);
    assert.equal(at(-10),0);
    assert.equal(at(0),0);
    assert.equal(at(WAY_BEATS.swap),0);
    assert.equal(at((WAY_BEATS.swap+WAY_BEATS.swapped)/2),.5);
    assert.equal(at(WAY_BEATS.swapped),1);
    assert.equal(at(60_000),1);
    assert.equal(at(0,true),1,'Reduce Motion changes at once');
    assert.equal(waySwap(true,undefined,key,0,false),1,'a saved way is open from the first frame');
    assert.equal(waySwap(true,scene,'another:1,1>way',5000,false),1,'another way keeps its state');
    assert.equal(waySwap(false,undefined,key,0,false),0);
    assert.equal(waySwap(false,scene,key,9000,true),0,'only the saved state opens a way');
    const {step,cry,art,swap,swapped,artEnd,back,end}=WAY_BEATS,order=[step,cry,art,swap,swapped,artEnd,back,end];
    assert.deepEqual(order,[...order].sort((a,b)=>a-b));
});

test('a way with both ends in one area is drawn once',()=>{
    const names=(id:string)=>areaWays(journeyArea(id)!).map(site=>site.key);
    assert.deepEqual(names('breakwater'),['breakwater:35,13>breakwater']);
    assert.deepEqual(names('cornice-walk'),['cornice-walk:16,46>cornice-walk','cornice-walk:14,31>cornice-walk','cornice-walk:17,12>cornice-walk']);
    assert.deepEqual(names('underlode'),['kiln-line:50,21>underlode']);
    assert.deepEqual(names('home-bank'),[]);
    // Thirty-two ways stay in one area. The other eight are seen from two.
    assert.equal([...journeyAreas()].reduce((sum,area)=>sum+areaWays(area).length,0),32+8*2);
});

test('a crossing is recognised in both directions and nowhere else',()=>{
    for(const {area,site} of doors){
        const to:Tile=[site.target!.x,site.target!.y];
        const found:JourneySite|undefined=wayCrossing(area,site.tile,to);
        if(site.target!.area===area.id)assert.equal(found,site);
        else assert.equal(found,undefined,area.id+'/'+site.id+': an area change is not a crossing');
    }
    const area=journeyArea('the-backwater')!;
    assert.equal(wayCrossing(area,[7,36],[11,36])?.key,'the-backwater:7,36>the-backwater');
    assert.equal(wayCrossing(area,[11,36],[7,36])?.key,'the-backwater:7,36>the-backwater');
    assert.equal(wayCrossing(area,[7,36],[8,36]),undefined);
    assert.equal(wayCrossing(area,[6,36],[11,36]),undefined);
});

test('a map waits for its way art to load or fail, and asks for all of it at once',()=>{
    const area=journeyArea('kiln-line')!,patches=['clay-adit','firing-door'].map(name=>`/first-pact-plates/way-${name}.avif`);
    const loaded=new Set<string>(),failed=new Set<string>(),asked=new Set<string>();
    const ready=(of:JourneyArea)=>waysReady(of,key=>!failed.has(key),key=>{asked.add(key);return loaded.has(key)?{}:null;});
    assert.equal(ready(area),false);
    assert.deepEqual([...asked].sort(),[...patches,WAY_SHEET].sort());
    loaded.add(WAY_SHEET);loaded.add(patches[0]);
    assert.equal(ready(area),false,'the patch is still on its way');
    failed.add(patches[1]);
    assert.equal(ready(area),true,'a missing patch must not hide the plate');
    // An area with patches alone does not fetch the sheet, and one with no ways waits for nothing.
    asked.clear();
    ready(journeyArea('cornice-walk')!);
    assert.equal(asked.size,3);
    assert.ok(!asked.has(WAY_SHEET));
    asked.clear();
    assert.equal(ready(journeyArea('home-bank')!),true);
    assert.equal(asked.size,0);
});
