import { fieldScenery, inMillrace, millraceRoadSurface, journeyWalkMask, type JourneyArea, type JourneySite, type Tile } from '../../../../shared/first-pact-journey-world';
import { JOURNEY_ROADS } from '../../../../shared/first-pact-journey';

import {saltPanCoast} from '../../../../shared/first-pact-salt-shore';
import {roadMeadows,inMeadow,meadowSlot} from '../../../../shared/first-pact-meadows';

type Material = 'ground' | 'path' | 'water' | 'brine' | 'deck' | 'bank' | 'floor' | 'wall' | 'ledge';
export type FieldProp = { x: number; y: number; art: string; frame?: number; width: number; height: number; building?: boolean; boarding?: JourneySite; entrance?: JourneySite };
type Landscape = { material: Material[]; props: FieldProp[] };
const cache = new Map<string, Landscape>();
const meanders = (x: number, y: number) => Math.sin(x / 9 + y / 19) * 2 + Math.sin(x / 23 - y / 15) * 3;

// A meadow or building apron can cut the very last cells off a watercourse.
// Fill those detached scraps with bank earth, including at road entrances.
function settleBanks(material:Material[],width:number,height:number) {
    const visited=new Uint8Array(material.length);
    for(let start=0;start<material.length;start++){
        const surface=material[start];
        if(visited[start] || surface!=='water'&&surface!=='brine')continue;
        const cells=[start];visited[start]=1;
        for(let n=0;n<cells.length;n++){
            const i=cells[n],x=i%width,y=Math.floor(i/width);
            for(const next of [x>0?i-1:-1,x+1<width?i+1:-1,y>0?i-width:-1,y+1<height?i+width:-1]){
                if(material[next]===surface&&!visited[next]){visited[next]=1;cells.push(next);}
            }
        }
        if(cells.length<=8)for(const i of cells)material[i]='bank';
    }
}

// Distance to the authored trail lets a worn track run through broader grass, sand and snow.
function distanceToTrail(x: number, y: number, vertices: readonly Tile[]) {
    let distance = Infinity;
    for (let i = 1; i < vertices.length; i++) {
        const [ax, ay] = vertices[i-1], [bx, by] = vertices[i];
        const dx = x - Math.max(Math.min(ax,bx), Math.min(x,Math.max(ax,bx)));
        const dy = y - Math.max(Math.min(ay,by), Math.min(y,Math.max(ay,by)));
        distance = Math.min(distance, Math.hypot(dx,dy));
    }
    return distance;
}

function terrainAt(a: JourneyArea, x: number, y: number, walk: boolean, restored: boolean): Material {
    if(a.id==='cedar-house'&&!walk)return 'bank';
    if (a.kind === 'home' || a.kind === 'rest' || a.kind === 'shrine') return walk ? 'floor' : 'wall';
    const wave = meanders(x,y);
    let water = false, ledge = false;
    if (a.kind === 'bank') {
        if(Math.abs(x-24)<=1 && y>=38 && y<=44)return 'deck';
        water = y > 39.5 + (x<36 ? Math.sin(x/6)*.8 : wave);
    }
    if (a.kind === 'wayside') {
        switch (a.id) {
            case 'ropewalk': {
                // The spinning lane follows dry ground. Only the landing to
                // the Letter Steps projects over the eastern end of the inlet.
                if(x>=44&&x<=48&&y>=17&&y<=19)return 'deck';
                const shore=22.5+Math.sin((x-5)/5)*.85-Math.max(0,x-36)*.45;
                water=!walk && y>shore;
                break;
            }
            case 'tile-yard': ledge = y < 5 + wave || x > 32 && y < 17; break;
            case 'salt-pans': {
                // Packed earth divides the pans. The timber loading apron
                // continues past the shed to the berth over the tide.
                if(walk && x>=26 && y>=22)return 'deck';
                if(walk)break;
                if(x>=13 && x<=32 && y>=10 && y<=21)return 'brine';
                water = y>24 || x+.5>saltPanCoast(y+.5) && y>7 || x<10 && y>18+wave*.4;
                break;
            }
        }
    } else if (a.kind === 'road') {
        switch (a.district) {
            case 0: {
                const stream=Math.abs(x-64+Math.sin((y-32)/15)*4)<3.3;
                if(stream && Math.abs(y-32)<=4)return 'water';
                const spit=Math.max(0,1-Math.abs(x-101)/35);
                const coast=63+wave+spit*14;
                // The rope lane follows a low shelf. Carry its bank around both bends,
                // tapering back into the natural shore beyond the path.
                const shelf=Math.max(0,1-Math.max(0,80-x,x-122)/14);
                const shore=coast+shelf*Math.max(0,73+Math.sin((x-80)/7)-coast);
                water = y > shore || stream;break;
            }
            case 1: ledge = Math.abs(y - 46.5 - 1.35*Math.sin(x*.15) - .75*Math.cos(x*.37)) < 4; break;
            case 2: {
                const crossing=millraceRoadSurface(x,y,restored);
                if(crossing)return crossing;
                water=y>74+wave;break;
            }
            case 3: ledge = Math.abs(y - 39 - wave) < 6 || y < 15 + wave; break;
            case 4: {
                // Both timber walks start level with the bank at the bait pier.
                if(y===65 && x>=23 && x<=25)return 'deck';
                // A straight timber approach leads out into the packet inlet.
                if(x>=159&&Math.abs(y-49)<=1)return 'path';
                if(x>=137&&x<=139&&y>=66&&y<=74 || x>=137&&x<=155&&y>=72&&y<=74)return 'deck';
                const inlet=Math.max(0,Math.min(1,(x-139)/12));
                const mouth=Math.max(0,1-Math.abs(x-138)/9);
                water=y>65+wave*(1-mouth)-12*inlet;
                break;
            }
            case 5: ledge = Math.abs(y - 35 - Math.sin(x/19)*9) < 4; break;
        }
    } else if (a.kind === 'town') {
        if((a.district===0||a.district===4) && y>=52 && y<=56 && x>=15 && x<=(a.district===0?82:95))return 'deck';
        if((a.district===0||a.district===4) && Math.abs(x-(a.district===0?54:56))<=10 && y>=55 && y<=60)return 'deck';
        if(a.district===0 && x>=78 && x<=82 && y>56 && y<=64)return 'deck';
        if(a.district===0 && x>=67 && x<=69 && y>56 && y<=60)return 'deck';
        water = ([0,4].includes(a.district) && y > 55 + .4*wave) || (a.district === 2 && inMillrace(x,y));
        ledge = [3,5].includes(a.district) && Math.abs(y-30-wave) < 3;
    } else if (a.kind === 'city') {
        // The southern market street follows the bank above the waterline.
        water = y > 78 + wave*.4;
        if(x>=95&&x<=102&&y>=67&&y<=72)return 'path';
        // The rail and registration counter open onto the same paved street.
        if(walk && ((Math.abs(x-62)<=10 && Math.abs(y-26)<=4) ||
            (x>=85 && x<=93 && y>=24 && y<=28)))return 'floor';
    }
    if (water) {
        if(walk)return 'deck';
        return 'water';
    }
    // The two forest trestles cross the ravine. Quarry and mountain trails
    // follow benches cut into the slope, with exposed rock at their shoulders.
    if (ledge && !walk) return 'ledge';
    if (ledge && a.kind==='road' && a.district===1 && (Math.abs(x-62)<=2 || Math.abs(x-108)<=2)) return 'deck';
    // Packed earth continues from the street to the two market counters.
    if(a.id==='reedglass-town' && y>=47 && y<=54 && x>=35 && x<=64)return 'path';
    // Cleared work plots and drained beds have different edges from the wild
    // treeline. Leave the orchard's planted rows and the rope posts in view.
    if (!walk && a.kind === 'wayside') {
        if (a.id==='ropewalk' && (x>5 && x<46 && y>5 && y<23 || x>=3 && x<=14 && y>=3 && y<=10) ||
            a.id==='moth-orchard' && x>4 && x<33 && y>3 && y<30 ||
            a.id==='tile-yard' && x>5 && x<34 && y>4 && y<26 ||
            a.id==='salt-pans' && x>7 && (y<10 || x<=12)) return 'bank';
    }
    if (!walk) return a.kind==='road' && (a.district===4 && y>51+wave || a.district===2 && y>36 && y<55) ? 'bank' : 'ground';
    for (const t of a.trails) {
        if (t.seal !== undefined && !restored) continue;
        const width=(a.kind==='town'||a.kind==='city'?1.8:t.radius>=2?1.45:.93)+wave*.15;
        if (distanceToTrail(x,y,t.tiles) <= width) return 'path';
    }
    if(roadMeadows(a.id).some(home=>inMeadow(home,x,y,7)))return 'ground';
    return 'bank';
}

export function landscape(a: JourneyArea, restored: boolean): Landscape {
    const key = a.id + Number(restored), saved = cache.get(key);
    if (saved) return saved;
    const mask = journeyWalkMask(a,restored);
    const material = Array.from(mask, (walk, index) => terrainAt(a,index % a.width,Math.floor(index/a.width),!!walk,restored));
    const wicket=a.sites.find(site=>site.style==='yard-gate');
    if(wicket?.paint){
        const [x,y]=wicket.tile;
        for(let row=y;row<=wicket.paint[1]+1;row++)material[row*a.width+x]='path';
    }
    // The worn approach turns off the service lane and continues under the sill.
    // Its last tile supports the fixture and stays outside the movement mask.
    const passage = a.sites.find(site => site.workSide);
    if (passage?.paint && passage.approach) {
        const [x, y] = passage.paint;
        for (let row = y; row <= passage.approach[1]; row++) material[row * a.width + x] = 'path';
        if(passage.passage==='pear-gate'){
            // The blue door is visible up the lane through the open wicket.
            for(const [dx,dy] of [[0,-1],[0,-2],[-1,-2],[-1,-3]])
                material[(y+dy)*a.width+x+dx]='path';
        }
    }
    const props: FieldProp[] = [];
    for(const b of a.buildings){
        const {x,y,art,width}=b;
        props.push({...b,art:art==='market'&&a.kind==='town'?JOURNEY_ROADS[a.district].id+'-market':art,building:true});
        // Waterfront buildings stand on the same planks as the quay. Keep the
        // support under the full sill even where one corner projects over water.
        for(let row=Math.max(0,Math.floor(y)-2);row<=Math.min(a.height-1,Math.ceil(y));row++){
            for(let col=Math.max(0,Math.round(x-width/2));col<=Math.min(a.width-1,Math.round(x+width/2));col++){
                const index=row*a.width+col;
                const underWheel=art==='mill' && col>=Math.ceil(x+width*.3);
                if((material[index]==='water'||material[index]==='brine')&&!underWheel)material[index]='deck';
            }
        }
    }
    const furniture=fieldScenery[a.id];
    if(a.id==='cedar-house'){
        // Stagger the trunks around the walking mask. Allow for the canopy
        // reaching toward the camera so the clearing and its visitor stay visible.
        for(let row=3;row<a.height;row+=3)for(let col=1;col<a.width;col+=3){
            const n=Math.sin(col*17+row*31), x=col+.9*n+(row%2), y=row+.7*Math.cos(col+row*7);
            const h=4.2+1.4*n, w=h*.81;
            const feet=y+.88,top=Math.floor(feet-h),end=Math.ceil(feet),left=Math.floor(x+.5-w/2),right=Math.ceil(x+.5+w/2);
            if(top<0||end>a.height||left<0||right>a.width)continue;
            let clear=true;
            for(let ty=top;ty<end;ty++){
                if(mask.subarray(ty*a.width+left,ty*a.width+right).some(Boolean)){clear=false;break;}
            }
            if(clear)props.push({art:n>.45?'hatchery-alder':'hatchery-cedar',x,y,height:h,width:w});
        }
        props.push({art:'lamp',x:9,y:22,width:.8,height:1.6},
            {art:'hatchery-stones',x:27,y:9,width:2.1,height:.98},
            {art:'hatchery-sedge',x:11,y:10,width:1.7,height:1.1});
    }
    for(const [art,x,y,width,height,frame,state] of furniture?.props??[]){
        if(!state||restored===(state==='won'))props.push({art,x,y,width,height,frame:frame??undefined});
    }
    if(furniture){
        settleBanks(material,a.width,a.height);
        for(const s of a.sites){
            if(!s.paint)continue;
            const [x,y]=s.paint,index=y*a.width+x;
            if(s.style==='packet-berth')props.push({art:'ferry-boat',boarding:s,x:x+1.85,y:y+1.5,width:4.7,height:4.26});
            // The bollard and its coil sit together on a loading platform off the quay.
            if(a.id==='saltwake-road'&&s.id==='field-note'){
                for(const row of [y-1,y])material.fill('deck',row*a.width+x-1,row*a.width+x+1);
            }
            // A sign on the water side of a boardwalk has a timber footing.
            if(s.kind!=='animal'&&s.target?.area!=='rescue-skiff'&&(material[index]==='water'||material[index]==='brine'))material[index]='deck';
        }
        // Canopies extend north of their trunks in this camera. Keep wild
        // growth behind the shoulders and out of the view down to a sign.
        const trim=(left:number,top:number,right:number,bottom:number)=>{
            for(let y=Math.max(0,top);y<=Math.min(a.height-1,bottom);y++){
                for(let x=Math.max(0,left);x<=Math.min(a.width-1,right);x++){
                    const i=y*a.width+x;
                    if(material[i]==='ground' && !roadMeadows(a.id).some(home=>inMeadow(home,x,y,3)))material[i]='bank';
                }
            }
        };
        for(let i=0;i<mask.length;i++){
            if(!mask[i])continue;
            const x=i%a.width,y=Math.floor(i/a.width);
            trim(x-3,y,x+3,y+5);
        }
        for(const o of props)trim(Math.floor(o.x-o.width/2)-2,Math.floor(o.y-o.height),Math.ceil(o.x+o.width/2)+2,Math.ceil(o.y)+5);
        for(const s of a.sites){const [x,y]=s.paint??s.tile;trim(x-3,y-2,x+3,y+5);}
    }
    // A few trunks at the back of a woodland clearing frame the feeding ground.
    // Keep them on unwalkable shoulders, away from the trail and its landmarks.
    if(a.kind==='road'){
        for(const first of [0,2,4]){
            const patch=meadowSlot(a.id,first);
            if(patch?.terrain!=='forest')continue;
            const [cx,cy]=patch.center;
            for(const [dx,dy,art,height] of [[-4,-5,'hatchery-cedar',3.7],[1,-7,'hatchery-alder',4.4],[5,-4,'hatchery-cedar',3.25]] as const){
                for(let back=0;back<5;back++){
                    const x=cx+dx,y=cy+dy-back,i=y*a.width+x;
                    if(y<2||mask[i]||!['ground','bank'].includes(material[i]))continue;
                    const width=height*.78,feet=y+.88;
                    const left=Math.floor(x+.5-width/2),right=Math.ceil(x+.5+width/2);
                    const top=Math.floor(feet-height);
                    if(top<0||left<0||right>a.width)continue;
                    let clear=true;
                    for(let row=top;row<feet&&clear;row++)clear=!mask.subarray(row*a.width+left,row*a.width+right).some(Boolean);
                    if(!clear||a.buildings.some(b=>Math.abs(x-b.x)<(width+b.width)/2&&y>b.y-b.height&&y-height<b.y))continue;
                    if(a.sites.some(s=>Math.hypot(s.tile[0]-x,s.tile[1]-y)<4)||props.some(p=>Math.hypot(p.x-x,p.y-y)<3))continue;
                    props.push({x,y,art:a.district===5?'snow-pine':art,height,width});
                    break;
                }
            }
        }
    }
    const value={ material, props };cache.set(key,value);return value;
}

export function materialFrame(material: Material, area: JourneyArea) {
    if(area.id==='cedar-house')return material==='path'?4:5;
    const d=Math.min(5,area.district);
    switch(material){
        case 'brine': return 7;
        case 'water': return d===2?7:2;
        case 'deck': return 3;
        case 'floor': return 15;
        case 'wall': return 4;
        case 'ledge': return d===5?14:11;
        case 'bank':
        case 'ground': return area.kind==='city'?5:[0,5,8,10,12,13][d];
        case 'path':
            if(area.kind==='city')return 15;
            if (area.id === 'moth-orchard' || area.id === 'siv-yard' || area.id === 'tile-yard') return 9;
            return [1,4,1,15,9,6][d];
    }
}
