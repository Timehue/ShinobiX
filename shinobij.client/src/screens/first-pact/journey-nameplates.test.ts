import { test } from 'node:test';
import assert from 'node:assert/strict';
import { journeyArea, journeyAreas, type Tile } from '../../../../shared/first-pact-journey-world';
import { facingFor, paintedNpcKind, paintedNpcModel } from '../../lib/painted-npc';
import { journeyFigure, paintFacingNpc } from './journey-figures';
import { doorTitle, figureAt, measureNameplate, nameplateTarget, siteSubject, type JourneyCaption } from './journey-nameplates';
import { arrangeNameplates, edge, gap, minimapBounds, type NameAnchor, type Bounds, type Offset } from './journey-label-layout';
import { spriteRows } from './journey-sprite-ink';

test('standing figures face the same way as the fitted model, including mirrored views', () => {
    const directions: Tile[] = [[0,1],[1,1],[1,0],[1,-1],[0,-1],[-1,-1],[-1,0],[-1,1]];
    for (const kind of ['toma-reed', 'ember-fox'] as const) {
        const model = paintedNpcModel(kind);
        for (const [view, look] of directions.entries()) {
            assert.equal(facingFor(...look), view);
            const clip = model.banks[view].idle;
            let mirrored = false, drawn = false;
            const ctx = {
                save() {}, restore() {}, translate() {},
                scale(x: number) { mirrored = x < 0; },
                drawImage(_: unknown, x: number, y: number, w: number, h: number,
                    dx: number, dy: number, width: number, height: number) {
                    drawn = true;
                    assert.deepEqual([w, h], clip.cell);
                    assert.equal(x, (clip.firstCell ?? 0) % clip.cols * w);
                    assert.equal(y, Math.floor((clip.firstCell ?? 0) / clip.cols) * h);
                    assert.equal(mirrored, view > 4);
                    assert.deepEqual([dx, dy], clip.origins[0]);
                    assert.deepEqual([width, height], [w, h]);
                },
            } as unknown as CanvasRenderingContext2D;
            const image = { naturalWidth: clip.cols * 144 } as HTMLImageElement;
            paintFacingNpc(ctx, kind, look, 20, 50, 132, image);
            assert.ok(drawn);
        }
    }
});

test('every lookout has directional artwork and a cleared encounter loses its challenge styling', () => {
    const posts = [...journeyAreas()].flatMap(area => area.sites.filter(site => site.watch));
    assert.ok(posts.length > 0);
    for (const post of posts) {
        const kind = journeyFigure(post);
        assert.ok(kind && paintedNpcKind(kind), post.name);
        assert.equal(siteSubject(post, []).role, 'challenger');
        assert.equal(siteSubject(post, [post.encounter!]).role, 'resident');
    }
    const house = journeyArea('floodbell-rest')!;
    const role = (id: string) => siteSubject(house.sites.find(site => site.id === id)!, []).role;
    assert.equal(role('healer'), 'resident');
    assert.equal(role('bowls'), 'object');
    assert.equal(role('to-floodbell-town'), 'place');
});

test('a sign names the destination and keeps useful distinctions between different entrances', () => {
    const destination = journeyArea('siv-kitchen')!.name;
    const approach = (from: string) => journeyArea(from)!.sites.find(s => s.target?.area === 'siv-kitchen')!.name;
    assert.equal(doorTitle(approach('lanternwood-town'), destination), 'Siv’s kitchen');
    assert.equal(doorTitle(approach('lanternwood-road'), destination), 'Knock at Siv’s back door');
    assert.equal(doorTitle('Return to Lowbank', 'Lowbank'), 'Lowbank');
    assert.equal(doorTitle('Take the mail boat to Lowbank', 'Lowbank'), 'Take the mail boat to Lowbank');
});

const base: JourneyCaption = {role: 'challenger', text: 'Tovin', x: 120, y: 84, distance: 0};
const type = {challenger:'display', wildlife:'wild', traveler:'peer', detail:'detail'} as Parameters<typeof measureNameplate>[1];
const ctx = {font:'', measureText(text: string) {return {width: text.length * 7};}} as unknown as CanvasRenderingContext2D;

test('only busy travelers need a status, while pet labels carry the name and a known level', () => {
    const name = measureNameplate(ctx, type, base, 320);
    assert.equal(name.detail, '');
    const busy = measureNameplate(ctx, type, {...base, role: 'traveler', busy: true}, 320);
    assert.equal(busy.detail, 'Busy');
    const wild = measureNameplate(ctx, type, {...base, text:'Tide Otter', role:'wildlife', wild:0}, 320);
    assert.equal(wild.detail, '');
    assert.equal(wild.detailSpan, 0);
    assert.equal(wild.width, 74);
    const leveled = measureNameplate(ctx, type, {...base, text:'Tide Otter', role:'wildlife', wild:0, level:32}, 320);
    assert.equal(leveled.detail, 'Lv 32');
    assert.ok(leveled.width > wild.width);
    const bounds = (plate: typeof name) => arrangeNameplates([{...plate,key:'sample',priority:0,x:120,y:84}],[],320,200).get('sample')!;
    assert.equal(bounds(name).bottom, bounds(wild).bottom);
    assert.equal(bounds(busy).top, bounds(name).top);
    assert.equal(name.height, 12);
    assert.equal(name.width, 40);
    const tap = nameplateTarget(bounds(name));
    assert.ok(tap.bottom - tap.top >= 26);
    assert.ok(tap.right - tap.left >= 50);
    assert.ok(tap.left < bounds(name).left && tap.right > bounds(name).right);
});

function anchored(key:string, x:number, top:number, width=44, height=62): NameAnchor {
    return {key, x, y:top-10, width, height:12, priority:2,owner:{left:x-14,right:x+14,top,bottom:top+height}};
}
const clear=(a:Bounds,b:Bounds)=>a.right+gap<=b.left||a.left>=b.right+gap||a.bottom+gap<=b.top||a.top>=b.bottom+gap;

test('nearby names share the adjustment, stay on their own heads and ignore draw order', () => {
    const left=anchored('a',94,100), right=anchored('b',130,102);
    const bodies=[left.owner!,right.owner!];
    const layout=arrangeNameplates([left,right],bodies,320,220);
    assert.deepEqual(layout,arrangeNameplates([right,left],bodies,320,220));
    const a=layout.get('a')!,b=layout.get('b')!;
    assert.equal(a.right+2*gap,b.left);
    assert.equal(a.bottom,96);
    assert.equal(a.top,b.top);
    assert.equal(left.x-(a.left+a.right)/2,8);
    assert.equal((b.left+b.right)/2-right.x,8);
});

test('keep the inset map, controls and player clear, and choose a local fallback', () => {
    const name=anchored('guard',263,92,62), map=minimapBounds(320,60,44);
    const zoom={left:162,right:204,top:9,bottom:53};
    const player={left:198,right:223,top:108,bottom:185};
    const hud=[map,zoom,player,name.owner!];
    const box=arrangeNameplates([name],hud,320,200).get('guard')!;
    assert.ok(box && hud.every(block=>clear(block,box)));
    assert.equal(box.top,name.owner!.bottom+gap);
    const button={left:190,right:310,top:142,bottom:200};
    assert.equal(arrangeNameplates([name],[...hud,button],320,200).size,0);
    const exit={key:'exit',x:155,y:142,width:60,height:12,priority:1};
    const traveler={left:140,top:81,right:165,bottom:148};
    const sign=arrangeNameplates([exit],[traveler],320,200).get('exit')!;
    assert.equal(sign.top,traveler.bottom+gap);
});

test('anchors respect viewport edges and disappear with their owner', () => {
    const long=measureNameplate(ctx,type,{...base,text:'A'.repeat(75)},240);
    const item=anchored('Mara',235,15,long.width);
    const box=arrangeNameplates([item],[item.owner!],240,200).get(item.key)!;
    assert.equal(box.left,edge);
    assert.equal(box.right,240-edge);
    assert.ok(box.top>=edge && box.bottom<=200-edge && clear(item.owner!,box));
    assert.equal(arrangeNameplates([anchored('left',-13,20)],[],240,200).size,0);
    assert.equal(arrangeNameplates([anchored('above',20,-61)],[],240,200).size,0);
});

test('a walking name does not change rows on a one-pixel gap, then recenters after passing', () => {
    const memory=new Map<string,Offset>();
    const name=anchored('moving',110,90,40);
    const place=(right:number)=>arrangeNameplates([name],[name.owner!,{left:0,right,top:72,bottom:86}],260,190,memory).get('moving')!;
    const shifted=place(90);
    assert.equal(shifted.left,94);
    assert.deepEqual(place(86),shifted);
    assert.equal(place(80).left,90);
    arrangeNameplates([],[],260,190,memory);
    assert.equal(memory.size,0);
});

test('a tight field keeps the focused interaction, with no overlapping substitute',()=>{
    const site={key:'kitchen',priority:0,width:76,height:12,x:50,y:12};
    const other={...site,key:'peer',priority:3};
    assert.deepEqual([...arrangeNameplates([other,site],[],100,24).keys()],['kitchen']);
});

test('a tall road gives up map width, and the traveler and companion never cover a neighbor',()=>{
    const short=minimapBounds(390,60,120,400),open=minimapBounds(390,60,40,900);
    assert.equal(short.bottom-short.top-6,80);
    assert.equal(short.right-short.left-6,40);
    assert.equal(open.right-open.left-6,94);
    const area={left:50,right:90,top:20,bottom:60};
    assert.equal(figureAt([{...area,peer:'Mara'},{...area,companion:true}],70,40)?.peer,'Mara');
    assert.equal(figureAt([{...area,companion:true}],70,40),undefined);
    // The Third Knock's boards stand on the wall behind the traveler, one tile up from the note.
    const note=journeyArea('embervault-road')!.sites.find(s=>s.id==='field-note')!;
    assert.equal(figureAt([{...area,site:note},{...area,top:0,self:true}],70,40)?.site,note);
});

test('the visible pet or NPC wins over a neighboring label’s tap margin',()=>{
    const a={left:50,right:74,top:18,bottom:30},b={left:80,right:110,top:18,bottom:30};
    const figures=[{...a,wild:0,touch:nameplateTarget(a)},{...b,peer:'Mara',touch:nameplateTarget(b)}];
    assert.equal(figureAt(figures,73,19)?.wild,0);
    assert.equal(figureAt(figures,75,20)?.wild,0);
    assert.equal(figureAt(figures,79,18)?.peer,'Mara');
    assert.equal(figureAt(figures,20,10),undefined);
});

test('transparent headroom is measured across all poses without following individual steps',()=>{
    const size=16, pixels=new Uint8ClampedArray((4*size)**2*4);
    for (let column=0;column<4;column++) for (let y=8-column;y<15;y++) {
        for (let x=2;x<14;x++) pixels[(y*size*4+column*size+x)*4+3]=255;
    }
    pixels[3]=12;
    const [visible,blank]=spriteRows(pixels,size,4);
    assert.deepEqual(visible,{left:2/16,right:14/16,top:5/16,bottom:15/16});
    assert.deepEqual(blank,{left:0,right:1,top:0,bottom:1});
    const tall=new Uint8ClampedArray(8*size*24*size*4);
    for (let y=4;y<14;y++) for (let x=5;x<11;x++) tall[((23*size+y)*size*8+7*size+x)*4+3]=255;
    const rows=spriteRows(tall,size,8,24);
    assert.equal(rows.length,24);
    assert.deepEqual(rows[23],{left:5/16,right:11/16,top:4/16,bottom:14/16});
});
