import { naturalPattern, terrainCanvas } from './journey-materials';
import { shoreTerrain } from './journey-shores';
import { drawBoardingPlank } from './journey-quay-ground';
import { drawBellQuay } from './journey-bell-quay';
import { journeySitePlan, siteFloor } from '../../../../shared/first-pact-site-tiles';
import type { JourneyArea } from '../../../../shared/first-pact-journey-world';

export const fixtureFrames=['bed','hearth','cabinet','desk','bell','lantern','sluice','hoist',
    'capstan','windsocks','vat','rack','cart','sail','mail','net'];
export const passageSizes={'pear-gate':[3.65,2.53],'tile-hoist':[2.75,3.1]} as const;
const accent=['#976342','#946e31','#536f78','#865044','#526880','#69657f','#795065'];
const cache=new Map<string,HTMLCanvasElement>();
// Sample a material across several cells. Reflected repeats keep both sides
// of a tile boundary continuous at every zoom.
function sample(c:CanvasRenderingContext2D,img:HTMLImageElement,columns:number,frame:number,x:number,y:number,wall=false){
    if(columns===4&&frame!==3){
        c.fillStyle=naturalPattern(c,img,frame);
        c.fillRect(x*32,y*32,32,32);
        return;
    }
    const cell=img.naturalWidth/columns, repeat=4;
    const flipX=(x&4)!==0,flipY=!wall&&(y&4)!==0;
    const u=(frame%columns)*cell+(flipX?3-x%repeat:x%repeat)*cell/repeat;
    const v=Math.floor(frame/columns)*cell+(wall?0:(flipY?3-y%repeat:y%repeat)*cell/repeat);
    c.save();c.translate((x+Number(flipX))*32,(y+Number(flipY))*32);
    c.scale(flipX?-1:1,flipY?-1:1);
    c.drawImage(img,u+.5,v+.5,cell/repeat-1,(wall?cell:cell/repeat)-1,0,0,32,32);
    c.restore();
}
export const isJourneyShore=(id:string)=>['fry-pools','letter-steps','gull-rock'].includes(id);
export function siteTerrain(a:JourneyArea,restored:boolean,inside:HTMLImageElement,outside:HTMLImageElement,detail:HTMLImageElement|null,joinery?:HTMLImageElement|null){
    const key=a.id+Number(restored)+Number(!!detail)+Number(!!joinery),saved=cache.get(key);if(saved)return saved;
    const plan=journeySitePlan(a.id,restored)!,rows=plan.rows;
    const layer=terrainCanvas(a.width*32,a.height*32);
    layer.dataset.journeyTileMap=a.id;
    const c=layer.getContext('2d')!;
    const outdoorFrames:Record<string,number>={g:0,e:1,'~':2,b:3,n:13,r:6,'#':11,'*':11};
    const interiorFrames:Record<string,number>={w:0,t:1,s:2,p:1,d:0,':':2,'|':3,'!':3};
    const quay=a.id==='floodbell-shrine';
    const gallery=a.id==='lanternwood-shrine';
    const sunlit=quay||gallery||a.id==='rag-mill'||a.id==='sheet-loft'||a.id==='picking-shed'||a.kind==='rest';
    const ridge=rows[0].includes('*')||a.id==='west-shaft';
    if(ridge){
        // The same cells define the traversable shelf and the exposed cliff.
        // Interpolate the rim between cell centres, including at stair mouths.
        const mask=terrainCanvas(a.width,a.height);
        const pen=mask.getContext('2d')!;
        for(const [y,row] of rows.entries())for(let x=0;x<row.length;x++){
            if(!'#*b'.includes(row[x]))pen.fillRect(x,y,1,1);
        }
        c.fillStyle=naturalPattern(c,outside,a.district===5?13:15,4,400);c.fillRect(0,0,layer.width,layer.height);
        if(detail&&plan.cartRoute)c.drawImage(detail,0,0);
        c.globalCompositeOperation='destination-in';c.drawImage(mask,0,0,layer.width,layer.height);
        c.globalCompositeOperation='destination-over';c.fillStyle=naturalPattern(c,outside,11,4,400);
        c.fillRect(0,0,layer.width,layer.height);c.globalCompositeOperation='source-over';
        if(detail&&plan.ridgeDetail)c.drawImage(detail,0,0);
    }
    if(isJourneyShore(a.id)){
        const shoreFrames:Record<number,number>={0:0,1:1,2:3,7:3,9:1,12:2};
        shoreTerrain(c,a,rows,frame=>detail&&frame in shoreFrames
            ?naturalPattern(c,detail,shoreFrames[frame],2):naturalPattern(c,outside,frame),restored);
        for(const [art,x,y,width,height,state] of plan.props){
            if(state && (state==='won')!==restored)continue;
            const bridge=art==='hatchery-bridge';
            if(art==='ferry-boat'){
                // The pointed bow sits in the upper right of the boat sprite.
                // Tie it to the outer edge of the last plank in this docking lane.
                const dockRow=rows.findLastIndex(row=>row[x]==='b');
                if(dockRow>=0){
                    const cleatX=(x+.82)*32,cleatY=(dockRow+.96)*32;
                    const bowX=(x+.5+width*.46)*32,bowY=(y+.9-height*.97)*32;
                    c.save();c.lineCap='round';
                    c.beginPath();c.moveTo(cleatX,cleatY);
                    c.quadraticCurveTo((cleatX+bowX)/2,(cleatY+bowY)/2+6,bowX,bowY);
                    c.lineWidth=3.5;c.strokeStyle='#42372c';c.stroke();
                    c.lineWidth=1.7;c.strokeStyle='#cfb387';c.stroke();
                    c.fillStyle='#58493a';c.fillRect(cleatX-4,cleatY-2,8,4);c.restore();
                }
            }
            c.save();c.translate((x+(bridge?1.1:.8))*32,(y+(bridge?.35:.83))*32);
            c.scale(width*19,height*(bridge?15:5));
            const shade=c.createRadialGradient(0,0,.05,0,0,1);
            shade.addColorStop(0,'#27281b59');shade.addColorStop(1,'#27281b00');
            c.fillStyle=shade;c.fillRect(-1,-1,2,2);c.restore();
        }
    }else if(a.id==='rescue-skiff'){
        finishHull(c,outside,detail);
    }else if(!ridge)for(const [y,row] of rows.entries())for(let x=0;x<row.length;x++){
        const tile=row[x].toLowerCase();
        if(tile===' ')continue;
        const px=x*32,py=y*32,below=rows[y+1]?.[x]??' ',above=rows[y-1]?.[x]??' ';
        // The masonry pass paints the quay floors, entrance and both flights.
        if(quay&&('sd:'.includes(tile)||(tile==='|'&&row.includes(':'))))continue;
        if(joinery&&(tile==='|'||tile==='!')){
            const cell=joinery.naturalWidth/2;
            const left=(row[x-1]??' ')===' ',right=(row[x+1]??' ')===' ';
            if((left||right)&&(above==='|'||below==='|')){
                // Project the return wall from the floor sill up to the eaves. Each bay meets its neighbour.
                const sill=left?px+31:px+1,lip=left?-16:16;
                c.save();c.transform(lip/cell,-21/cell,0,32/cell,sill,py);
                c.drawImage(joinery,cell,0,cell,cell,0,0,cell,cell);c.restore();
            }else{
                if(siteFloor(above.toLowerCase())&&below===' '){
                    // Keep the nearest walking row visible above the low cutaway sill.
                    c.drawImage(joinery,0,cell*.84,cell,cell*.16,px,py+14,32,18);
                    continue;
                }
                const bay=tile==='!'?0:1;
                const span=tile==='!'?cell:cell/3;
                c.drawImage(joinery,bay*cell+(bay?x%3*span:0),0,span,cell,px,py-21,32,53);
            }
            continue;
        }
        if(joinery&&('wsd'.includes(tile))){
            const wood=tile==='w'||a.id==='home'&&tile==='s'&&y<rows.length-1;
            c.fillStyle=naturalPattern(c,joinery,wood?2:3,2,wood?170:144);
            c.fillRect(px,py,32,32);
        }else if(quay&&(tile==='~'||tile==='b')){
            c.fillStyle=naturalPattern(c,outside,2);
            c.fillRect(px,py,32,32);
            c.fillStyle='#24434480';c.fillRect(px,py,32,32);
        }else if(sunlit&&(tile==='w'||tile==='s')){
            // Quarry flagstones fit between a healer's footfalls. Floorboards span the room.
            c.fillStyle=naturalPattern(c,inside,interiorFrames[tile],2,tile==='s'&&(quay||a.kind==='rest')?120:undefined);
            c.fillRect(px,py,32,32);
        }else if(tile in outdoorFrames)sample(c,outside,4,outdoorFrames[tile],x,y);
        else sample(c,inside,2,interiorFrames[tile],x,y,tile==='|'||tile==='!');
        if(tile==='|' && ((row[x-1]??' ')===' ' || (row[x+1]??' ')===' ') && (above==='|'||below==='|')){
            // Longitudinal timber sill along an outside wall.
            const left=(row[x-1]??' ')===' ',edge=left?px+25:px;
            c.fillStyle='#1f1b1c';c.fillRect(left?px:px+7,py,25,32);
            c.fillStyle='#59412e';c.fillRect(edge,py,7,32);
            c.fillStyle='#9e8060';c.fillRect(edge+2,py,2,32);
        }else if(tile==='!'){
            c.fillStyle='#48372c';c.fillRect(px-5,py+3,42,23);
            c.fillStyle='#c6d2c4';c.fillRect(px-2,py+6,36,16);
            c.fillStyle='#6a5340';c.fillRect(px+15,py+6,2,16);c.fillRect(px-2,py+13,36,2);
        }else if(tile==='#'||tile==='*'){
            c.fillStyle=tile==='#'?'#10131ed0':'#1b243e77';c.fillRect(px,py,32,32);
            if(tile==='*' && siteFloor(above)){
                const drop=c.createLinearGradient(0,py,0,py+32);
                drop.addColorStop(0,'#121722e6');drop.addColorStop(1,'#1c21373b');
                c.fillStyle=drop;c.fillRect(px,py,32,32);
                c.fillStyle='#c3cbd5';c.fillRect(px,py,32,2);
            }
            if(siteFloor(below)){
                c.fillStyle='#252630';c.fillRect(px,py+20,32,12);
                c.fillStyle=tile==='*'?'#c3cbd5':'#817765';c.fillRect(px,py+19,32,3);
            }
        }else if(tile==='~'&&siteFloor(above)){
            c.fillStyle='#1830368a';c.fillRect(px,py,32,5);
            c.fillStyle='#adc8b578';c.fillRect(px,py+5,32,1);
        }else if(tile==='p'){
            c.fillStyle=accent[a.district]+'bb';c.fillRect(px,py,32,32);c.fillStyle='#d4b37a';
            if(row[x-1]!=='p')c.fillRect(px+2,py,2,32);
            if(row[x+1]!=='p')c.fillRect(px+28,py,2,32);
        }else if(tile===':'||tile==='d'){
            for(let k=tile===':'?0:2;k<4;k++){
                c.fillStyle='#25242b99';c.fillRect(px,py+k*8+4,32,3);
                c.fillStyle=tile==='d'?'#d3ac69':'#c7b79b';c.fillRect(px,py+k*8,32,1);
            }
        }
        if(siteFloor(row[x]) && (above==='|'||above==='#'||above==='*')){
            const shade=c.createLinearGradient(0,py,0,py+14);
            shade.addColorStop(0,'#17141c86');shade.addColorStop(1,'transparent');
            c.fillStyle=shade;c.fillRect(px,py,32,14);
        }
    }
    if(ridge){
        // Snow and light stone need a contact shadow at the foot of each object.
        // Paint it into the terrain so a walking figure always passes in front.
        for(const [art,x,y,width,,state] of plan.props){
            if(state==='won'&&!restored)continue;
            const cx=(x+.5)*32, foot=(y+.84)*32;
            if(art==='cart'){
                // The visible wheel sits on the right, with the shafts resting
                // to the left. Its rut remains in the bay when the driver leaves.
                c.save();c.lineCap='round';
                const wheel=cx+width*7;
                c.beginPath();c.moveTo(wheel+4,foot-12);c.quadraticCurveTo(wheel,foot-3,wheel-9,foot+5);
                c.strokeStyle='#493d324f';c.lineWidth=3;c.stroke();
                c.restore();
            }
            if(state==='before'&&restored)continue;
            c.save();c.translate(cx,foot-2);c.scale(width*(art==='snow-pine'?6:12),art==='cart'?6:4);
            const contact=c.createRadialGradient(0,0,0,0,0,1);
            contact.addColorStop(0,'#2e29246b');contact.addColorStop(.6,'#332e2735');contact.addColorStop(1,'#332e2700');
            c.fillStyle=contact;c.fillRect(-1,-1,2,2);c.restore();
        }
    }

    if(gallery){
        // The two aisles turn around waist-high oil shelves on a single wood floor.
        // Join the counter along each solid run and leave its opening at floor level.
        for(const y of [9,12]){
            for(const run of rows[y].matchAll(/\|+/g)){
                const x=run.index*32,top=y*32,w=run[0].length*32;
                c.fillStyle=naturalPattern(c,inside,0,2,115);c.fillRect(x,top,w,32);
                c.fillStyle='#3a2a228a';c.fillRect(x,top+13,w,18);
                c.fillStyle='#c4a276';c.fillRect(x,top+10,w,2);
                c.fillStyle='#4b372c';c.fillRect(x,top+12,w,3);
                for(let post=x+5;post<x+w;post+=33){c.fillStyle='#483529';c.fillRect(post,top+15,3,16);}
            }
        }
        if(!restored){
            const x=3*32,y=6*32;
            c.fillStyle=naturalPattern(c,inside,0,2,115);c.fillRect(x,y,32,32);
            for(let lath=x+2;lath<x+32;lath+=5){c.fillStyle='#46372d';c.fillRect(lath,y,2,32);}
            c.fillStyle='#b1966a';c.fillRect(x+19,y+15,15,3);
        }
    }
    if(quay){
        drawBellQuay(c,rows,inside);
        drawMailGangway(c,outside,restored);
    }
    if(a.id==='rag-mill')finishMillrace(c,rows,inside,outside,restored);
    if(sunlit){
        // Light falls from the openings in the back wall onto the work floor.
        for(const [y,row] of rows.entries())for(let x=0;x<row.length;x++)if(row[x]==='!'){
            const sill=(y+1)*32,edge=x*32;
            const light=c.createLinearGradient(0,sill,0,sill+112);
            light.addColorStop(0,'#f5dea233');light.addColorStop(1,'#eed39800');
            c.fillStyle=light;
            for(const offset of [1,17]){
                c.beginPath();c.moveTo(edge+offset,sill);c.lineTo(edge+offset+13,sill);
                c.lineTo(edge+offset+40,sill+112);c.lineTo(edge+offset+22,sill+112);
                c.closePath();c.fill();
            }
        }
    }
    if(cache.size===4)cache.delete(cache.keys().next().value!);
    cache.set(key,layer);return layer;
}

export function drawMailGangway(c:CanvasRenderingContext2D,wood:HTMLImageElement,lowered:boolean){
    c.save();
    c.translate(14*32-5,5*32+1);
    c.save();
    c.translate(3,6);
    if(!lowered)c.transform(.28,-.19,0,1,0,0);
    c.fillStyle='#18302c65';c.fillRect(0,0,138,88);
    c.restore();
    // The hinge is on the near quay. Lift the far end toward the top of the view.
    if(!lowered)c.transform(.23,-.46,0,1,0,0);
    c.fillStyle='#4b3928';c.fillRect(0,0,138,93);
    c.save();c.rotate(Math.PI/2);
    c.fillStyle=naturalPattern(c,wood,3,4,132);c.fillRect(0,-138,88,138);
    c.restore();
    for(let x=1;x<138;x+=11.5){
        c.fillStyle='#493a2caa';c.fillRect(x,0,1.5,87);
        c.fillStyle='#d6b98985';c.fillRect(x+1.5,0,1,87);
        c.fillStyle='#453a32';c.fillRect(x+5,5,2,2);c.fillRect(x+5,81,2,2);
    }
    if(!lowered){
        // Two crossbeams and their diagonal brace are visible on the underside.
        c.strokeStyle='#584632';c.lineWidth=7;
        c.beginPath();c.moveTo(7,9);c.lineTo(131,78);c.stroke();
        for(const y of [6,76]){
            c.fillStyle='#70583e';c.fillRect(0,y,138,6);
            c.fillStyle='#b0956c';c.fillRect(0,y,138,1);
        }
    }
    if(lowered){
        for(const x of [2,68,135]){
            c.fillStyle='#594431';c.fillRect(x-2,-11,4,14);
            c.fillStyle='#bd9a6c';c.fillRect(x-2,-12,4,2);
        }
        c.beginPath();c.moveTo(2,-9);c.quadraticCurveTo(35,1,68,-9);c.quadraticCurveTo(102,1,135,-9);
        c.strokeStyle='#54402d';c.lineWidth=2.8;c.stroke();
        c.strokeStyle='#c5a673';c.lineWidth=1.2;c.stroke();
    }
    c.restore();
}

function finishMillrace(c:CanvasRenderingContext2D,rows:string[],inside:HTMLImageElement,outside:HTMLImageElement,running:boolean){
    const first=rows.findIndex(row=>row.includes('~')),last=rows.findLastIndex(row=>row.includes('~'));
    const left=rows[first].indexOf('~')*32,right=(rows[first].lastIndexOf('~')+1)*32;
    const top=first*32,bottom=(last+1)*32;
    c.save();
    c.fillStyle=naturalPattern(c,outside,running?2:6);c.fillRect(left,top,right-left,bottom-top);
    c.fillStyle=running?'#24414077':'#574c3b60';c.fillRect(left,top,right-left,bottom-top);
    const shadow=c.createLinearGradient(left,0,right,0);
    shadow.addColorStop(0,'#1e2420bb');shadow.addColorStop(.21,'#1e242015');
    shadow.addColorStop(.85,'transparent');shadow.addColorStop(1,'#1e242065');
    c.fillStyle=shadow;c.fillRect(left,top,right-left,bottom-top);
    for(const side of [left,right-6]){
        c.fillStyle='#50493d';c.fillRect(side,top,6,bottom-top);
        c.fillStyle='#b09d7e';c.fillRect(side+1,top,3,bottom-top);
        c.fillStyle='#453f35';
        for(let y=top+12;y<bottom;y+=27)c.fillRect(side,y,6,2);
    }
    for(const [y,row] of rows.entries())for(let x=0;x<row.length;x++){
        if(x*32>=left&&x*32<right&&row[x]==='S'){
            sample(c,inside,2,2,x,y);
            c.fillStyle='#51493b';c.fillRect(x*32,(y+1)*32-4,32,5);
        }
        if(row[x]!=='b')continue;
        sample(c,inside,2,0,x,y);
        for(let k=0;k<32;k+=12){
            c.fillStyle='#49382c';c.fillRect(x*32+k,y*32,1,32);
        }
        for(const edge of [0,1])if(rows[y+(edge?1:-1)]?.[x]!=='b'){
            const rail=(y+edge)*32;
            c.fillStyle='#48382a';c.fillRect(x*32,rail-2,32,4);
            c.fillStyle='#b2956c';c.fillRect(x*32,rail-3,32,2);
        }
    }
    c.restore();
}

// Boat-local pixels run from the square stern toward the northeast bow.
// The benches along either side leave the middle of the collision grid clear.
function finishHull(c:CanvasRenderingContext2D,atlas:HTMLImageElement,gunwale:HTMLImageElement|null){
    c.fillStyle=naturalPattern(c,atlas,2,4,320);
    c.fillRect(0,0,c.canvas.width,c.canvas.height);
    const wood=naturalPattern(c,atlas,3,4,122);
    function plank(x:number,y:number,width:number,height:number){
        c.fillStyle='#423629';c.fillRect(x,y+2,width,height);
        c.fillStyle=wood;c.fillRect(x,y,width,height-1);
        c.fillStyle='#d5b98685';c.fillRect(x,y,width,1);
    }
    c.save();c.translate(4.3*32,9.55*32);c.rotate(-.588);
    const floor=new Path2D('M0 -34 Q120 -70 232 -30 L294 0 Q219 54 126 52 Q48 49 0 34 Z');
    c.fillStyle=wood;c.fill(floor);
    plank(0,-31,23,62);
    plank(64,27,78,15);
    plank(105,-44,74,15);
    plank(225,-23,16,46);
    if(gunwale)c.drawImage(gunwale,-7,-70,311,140);
    c.restore();
    // The pier head and the short boarding plank meet the hull at its stern.
    for(let row=0;row<6;row++)plank(-2,7*32+row*10.6,66,10.6);
    c.save();c.translate(52,8.5*32);c.rotate(.15);c.scale(51,34);
    drawBoardingPlank(c,atlas);
    c.restore();
}
