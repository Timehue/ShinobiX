import { inMillrace, type JourneyArea } from '../../../../shared/first-pact-journey-world';
import { landscape, materialFrame } from './journey-landscape';
import { naturalPattern, terrainCanvas } from './journey-materials';
import { noise } from './journey-shore-ground';
import { paintPassageApproach } from './journey-passage-ground';

const tiles=8, pixels=40, samples=8;
// Sample beyond the patch on all four sides so a shoreline keeps its shape
// when the camera crosses a cache boundary. The walk grid stays authoritative.
function groundPatch(atlas:HTMLImageElement,a:JourneyArea,restored:boolean,ox:number,oy:number,townKit?:HTMLImageElement){
    const field=landscape(a,restored), material=field.material;
    const width=Math.min(tiles,a.width-ox),height=Math.min(tiles,a.height-oy);
    const base=materialFrame('ground',a);
    const floor=(x:number,y:number)=>material[Math.min(a.height-1,Math.max(0,y))*a.width+Math.min(a.width-1,Math.max(0,x))];
    const edge=width+6,frames=new Uint8Array(edge*(height+6));
    const layers=new Set<number>();
    for(let y=-3;y<height+3;y++)for(let x=-3;x<width+3;x++){
        let m=floor(ox+x,oy+y);
        if(m==='deck')m=a.id==='salt-pans'&&ox+x>11&&ox+x<34&&oy+y>8&&oy+y<23?'brine':
            [0,2,4,6].includes(a.district)?'water':'ledge';
        const frame=materialFrame(m,a)+(m==='ledge'?16:0);
        frames[(y+3)*edge+x+3]=frame;if(frame!==base)layers.add(frame);
    }
    const patch=terrainCanvas(width*pixels,height*pixels);
    const c=patch.getContext('2d')!;
    function paint(ink:CanvasRenderingContext2D,frame:number){
        const source=frame%16;
        ink.save();ink.translate(-ox*pixels,-oy*pixels);
        function coat(fill:CanvasPattern|CanvasGradient|string,opacity=1){
            ink.globalAlpha=opacity;
            ink.fillStyle=fill;
            ink.fillRect(ox*pixels,oy*pixels,patch.width,patch.height);
        }
        if(townKit && a.id==='cedar-house'){
            coat(naturalPattern(ink,townKit,source===5?2:1,2,source===5?230:180));
        }else if(townKit && a.kind==='city' && source===15){
            coat(naturalPattern(ink,townKit,0,2,175));
        }else if(townKit && a.kind==='city' && (source===5||source===4)){
            // The same moss, grit and soil continue around the shops and down the lanes.
            coat(naturalPattern(ink,townKit,source===5?2:1,2,source===5?184:207));
        }else coat(naturalPattern(ink,atlas,source,4,a.kind==='city'&&source===15?144:400));
        if(a.id==='salt-pans' && source===7){
            // The intake still shows sandy silt. Across the bank, the raker's
            // shallow bed dries to a crust with darker streaks of damp sand.
            coat(naturalPattern(ink,atlas,12,4,180),.46);
            const depth=ink.createLinearGradient(15*pixels,0,31*pixels,0);
            depth.addColorStop(0,'#e0dbc3b8');depth.addColorStop(.45,'#ccd5bbad');
            depth.addColorStop(.6,'#90b6a48c');depth.addColorStop(1,'#83b4a17a');
            coat(depth);
        }
        if(a.id==='skyweir-town' && source===6){
            // Grit shows through the compacted snow where traffic crosses town.
            coat(naturalPattern(ink,atlas,15,4,200),.62);
        }
        if(source===9 && (a.id==='moth-orchard'||a.id==='siv-yard'||a.id==='tile-yard')){
            const orchard=a.id!=='tile-yard';
            coat(naturalPattern(ink,atlas,orchard?1:10,4,400),orchard?.56:.38);
        }
        if(frame>=16)coat('#2e363844');
        ink.restore();
    }
    paint(c,base);
    if(layers.size===0)return patch;
    const gridWidth=width+4,weights=new Uint8Array(gridWidth*(height+4));
    const mask=terrainCanvas(width*samples,height*samples);
    const brush=mask.getContext('2d')!,coverage=brush.createImageData(mask.width,mask.height);
    const layer=terrainCanvas(patch.width,patch.height);
    const ink=layer.getContext('2d')!;
    function blend(frame:number,alpha:ImageData){
        brush.putImageData(alpha,0,0);
        ink.globalCompositeOperation='source-over';paint(ink,frame);
        ink.globalCompositeOperation='destination-in';ink.drawImage(mask,0,0,layer.width,layer.height);
        c.drawImage(layer,0,0);
    }
    const grain=new Float32Array(mask.width*mask.height);
    for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
        const wx=ox+(x+.5)/samples,wy=oy+(y+.5)/samples;
        grain[y*mask.width+x]=(noise(wx*1.4,wy*1.4)-.5)*10+(noise(wx*5,wy*5)-.5)*6;
    }
    for(const frame of [...layers].sort((a,b)=>a-b)){
        const gravel=frame===2||frame===7?brush.createImageData(mask.width,mask.height):null;
        // A one-tile footpath has grass on both sides. Keep the worn centre
        // visible through the same soft edge that joins the broad road to its verge.
        const roadbed=(a.kind==='road'||a.id==='moth-orchard'||a.id==='siv-yard')&&frame===materialFrame('path',a);
        const edgeWeight=gravel?13:roadbed?6:8;
        const opacity=gravel?15:roadbed?17:11;
        for(let y=0;y<height+4;y++)for(let x=0;x<width+4;x++){
            let weight=0;
            for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
                if(frames[(y+1+dy)*edge+x+1+dx]===frame)weight+=(dx===0?4:1)*(dy===0?4:1);
            }
            weights[y*gridWidth+x]=weight;
        }
        for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
            const gx=1.5+(x+.5)/samples,gy=1.5+(y+.5)/samples;
            const ix=Math.floor(gx),iy=Math.floor(gy),fx=gx-ix,fy=gy-iy,i=iy*gridWidth+ix;
            const upper=weights[i]+fx*(weights[i+1]-weights[i]);
            const lower=weights[i+gridWidth]+fx*(weights[i+gridWidth+1]-weights[i+gridWidth]);
            const fill=upper+fy*(lower-upper);
            const k=y*mask.width+x,amount=fill+grain[k];
            coverage.data[k*4+3]=(amount-edgeWeight)*opacity;
            if(gravel)gravel.data[k*4+3]=(amount-3)*17;
        }
        if(gravel)blend(9,gravel);
        blend(frame,coverage);
    }
    // Rim only exposed dock edges. The joints between cells and the ends
    // that meet a trail stay open as the camera crosses a patch boundary.
    c.translate(-ox*pixels,-oy*pixels);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(floor(ox+x,oy+y)==='deck'){
        const tx=ox+x,ty=oy+y,px=tx*pixels,py=ty*pixels;
        if(a.id==='saltwake-road')continue;
        // The bridge sprite supplies the planks, stone feet and rail over this water.
        if(a.id==='reedglass-town'&&inMillrace(tx,ty))continue;
        c.fillStyle=naturalPattern(c,atlas,3,4,400);c.fillRect(px,py,pixels,pixels);
        for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]]){
            if(!['water','brine','ledge'].includes(floor(tx+dx,ty+dy)))continue;
            const xx=px+(dx>0?pixels-3:0),yy=py+(dy>0?pixels-4:0);
            c.fillStyle='#584737';c.fillRect(xx,yy,dx?3:pixels,dy?4:pixels);
            c.fillStyle='#ad9878';c.fillRect(xx,yy,dx?1:pixels,dy?1:pixels);
            if((dx?ty:tx)%2===0){c.fillStyle='#594a39';c.fillRect(xx,yy-2,4,6);}
        }
    }
    return patch;
}

export function drawFieldGround(patches:Map<string,HTMLCanvasElement>,ctx:CanvasRenderingContext2D,atlas:HTMLImageElement,a:JourneyArea,
    restored:boolean,left:number,top:number,size:number,w:number,h:number,townKit?:HTMLImageElement) {
    // Give neighboring patches the same backing-store edge, even between footsteps.
    // Fractionally painted rectangles can both leave the same pixel partly uncovered.
    const transform=ctx.getTransform();
    const edge=(tile:number,camera:number,ratio=transform.a)=>Math.round((tile-camera)*size*ratio)/ratio;
    // Never evict a patch that is still on screen. A wide view can show more than the old fixed 48.
    const across=Math.ceil(Math.min(a.width,left+w/size)/tiles)-Math.max(0,Math.floor(left/tiles));
    const down=Math.ceil(Math.min(a.height,top+h/size)/tiles)-Math.max(0,Math.floor(top/tiles));
    const capacity=Math.max(48,across*down+8);
    for(let py=Math.max(0,Math.floor(top/tiles));py*tiles<Math.min(a.height,top+h/size);py++){
        for(let px=Math.max(0,Math.floor(left/tiles));px*tiles<Math.min(a.width,left+w/size);px++){
            const key=[a.id,+restored,px,py,+!!townKit].join('/');
            let patch=patches.get(key);
            if(!patch){
                patch=groundPatch(atlas,a,restored,px*tiles,py*tiles,townKit);
                paintPassageApproach(patch,atlas,a,px*tiles,py*tiles,pixels);
                while(patches.size>=capacity)patches.delete(patches.keys().next().value!);
            }else patches.delete(key);
            patches.set(key,patch);
            const x=edge(px*tiles,left),y=edge(py*tiles,top,transform.d);
            const right=edge(px*tiles+patch.width/pixels,left),bottom=edge(py*tiles+patch.height/pixels,top,transform.d);
            ctx.drawImage(patch,x,y,right-x,bottom-y);
        }
    }
}
