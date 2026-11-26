import { inMillrace, type JourneyArea } from '../../../../shared/first-pact-journey-world';
import { landscape, materialFrame } from './journey-landscape';
import { naturalPattern, terrainCanvas } from './journey-materials';
import { noise } from './journey-shore-ground';
import { paintPassageApproach } from './journey-passage-ground';
import { paintTownPaving } from './journey-market-ground';
import { onHarborQuay, paintHarborQuay } from './journey-quay-ground';

const tiles=8, pixels=40, samples=8;
const tufts=new WeakMap<HTMLImageElement,Map<number,HTMLCanvasElement>>();
function regionalTuft(material:HTMLImageElement,unit:number,i:number){
    const cache=tufts.get(material)??new Map<number,HTMLCanvasElement>();
    const saved=cache.get(i);
    if(saved)return saved;
    const stamp=terrainCanvas(104,104),brush=stamp.getContext('2d')!;
    const span=unit*(.42+.045*i);
    brush.drawImage(material,(unit-span)*noise(i+8,4),(unit-span)*noise(7,i+9),span,span,0,0,104,104);
    const mask=brush.createRadialGradient(52,52,13,52,52,52);
    mask.addColorStop(0,'#000');mask.addColorStop(1,'transparent');
    brush.globalCompositeOperation='destination-in';brush.fillStyle=mask;brush.fillRect(0,0,104,104);
    cache.set(i,stamp);tufts.set(material,cache);return stamp;
}

// Sample beyond the patch on all four sides so a shoreline keeps its shape
// when the camera crosses a cache boundary. The walk grid stays authoritative.
function groundPatch(atlas:HTMLImageElement,a:JourneyArea,restored:boolean,ox:number,oy:number,townKit?:HTMLImageElement,regional?:HTMLImageElement){
    const harbor=a.id==='floodbell-town'||a.id==='saltwake-town',east=a.district===4?95:82;
    const field=landscape(a,restored), material=field.material;
    const width=Math.min(tiles,a.width-ox),height=Math.min(tiles,a.height-oy);
    const base=materialFrame('ground',a);
    const floor=(x:number,y:number)=>material[Math.min(a.height-1,Math.max(0,y))*a.width+Math.min(a.width-1,Math.max(0,x))];
    const edge=width+6,frames=new Uint8Array(edge*(height+6));
    const layers=new Set<number>();
    for(let y=-3;y<height+3;y++)for(let x=-3;x<width+3;x++){
        let m=floor(ox+x,oy+y);
        if(townKit && harbor && m==='deck' && onHarborQuay(ox+x,oy+y,east) && oy+y<54)m='path';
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
        if(townKit && a.kind==='city' && source===15){
            coat(naturalPattern(ink,townKit,0,2,175));
        }else if(townKit && a.id==='floodbell-town' && [0,1,2,9].includes(source)){
            const swatch=source===2?3:source===9?2:source;
            coat(naturalPattern(ink,townKit,swatch,2,swatch===3?285:204));
        }else if(townKit && (a.id==='lanternwood-town'||a.kind==='city') && (source===5||source===4)){
            // The same moss, grit and soil continue around the shops and down the lanes.
            coat(naturalPattern(ink,townKit,source===5?2:1,2,source===5?184:207));
        }else if(regional&&(frame===base||frame===materialFrame('path',a)||frame>=16||source===2||source===7)){
            const swatch=frame>=16?3:source===2||source===7?2:frame===base?0:1;
            // Long strokes carry the direction of the shore. Finer overlapping paint breaks up the field between paths.
            const period=swatch===2?303:swatch===3?256:swatch===1?174:a.district===1?128:193;
            coat(naturalPattern(ink,regional,swatch,2,period));
            if(swatch===0||swatch===1)coat(naturalPattern(ink,atlas,source,4,229),swatch===0?.33:.24);
            if(swatch===0){
                // Scatter overlapping samples across patch boundaries. Each tuft keeps its lighting and grows at its own scale.
                const cell=108,unit=regional.naturalWidth/2;
                for(let gy=Math.floor(oy*pixels/cell)-1;gy<=Math.ceil((oy*pixels+patch.height)/cell);gy++){
                    for(let gx=Math.floor(ox*pixels/cell)-1;gx<=Math.ceil((ox*pixels+patch.width)/cell);gx++){
                        const n=noise(gx*1.61+12,gy*2.13-7),r=cell*(.30+n*.32);
                        const x=(gx+.16+noise(gy+3,gx)*.7)*cell,y=(gy+.2+noise(gx+21,gy)*.62)*cell;
                        const variation=ink.createRadialGradient(x,y,0,x,y,r);
                        variation.addColorStop(0,n>.45?'#4e4e2835':'#e1c48a34');variation.addColorStop(1,'#726e4300');
                        ink.fillStyle=variation;ink.fillRect(x-r,y-r,r*2,r*2);
                        ink.save();ink.translate(x,y);ink.globalAlpha=.30+n*.24;
                        const spot=regionalTuft(regional,unit,Math.floor(n*7));
                        ink.drawImage(spot,-r,-r,r*2,r*2);ink.restore();
                    }
                }
            }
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
        if((a.id==='embervault-road'||a.id==='embervault-town')&&source===15){
            // Pale crushed stone settles into the quarry track. The path mask
            // carries the same feathered shoulder across terrain patches.
            coat('rgba(235,210,167,.36)');
        }
        if(source===9 && (a.id==='moth-orchard'||a.id==='siv-yard'||a.id==='tile-yard')){
            const orchard=a.id!=='tile-yard';
            coat(naturalPattern(ink,atlas,orchard?1:10,4,400),orchard?.56:.38);
        }
        if(frame>=16)coat('#2e363844');
        ink.restore();
    }
    paint(c,base);
    const bench=a.id==='embervault-road'?field.props.find(p=>p.art==='echo-cut-bench'):undefined;
    const nearBench=bench && ox<bench.x+bench.width/2+3 && ox+width>bench.x-bench.width/2-2
        && oy<bench.y+4 && oy+height>bench.y-1;
    const lunchLane=a.id==='embervault-town'&&ox<94&&ox+width>48&&oy<55&&oy+height>40;
    if(layers.size===0&&!nearBench&&!lunchLane)return patch;
    const gridWidth=width+4,weights=new Uint8Array(gridWidth*(height+4));
    const mask=terrainCanvas(width*samples,height*samples);
    const brush=mask.getContext('2d')!,coverage=brush.createImageData(mask.width,mask.height);
    const layer=terrainCanvas(patch.width,patch.height);
    const ink=layer.getContext('2d')!;
    function blend(frame:number,alpha:ImageData,wash?:string){
        brush.putImageData(alpha,0,0);
        ink.globalCompositeOperation='source-over';paint(ink,frame);
        if(wash){ink.fillStyle=wash;ink.fillRect(0,0,layer.width,layer.height);}
        ink.globalCompositeOperation='destination-in';ink.drawImage(mask,0,0,layer.width,layer.height);
        c.drawImage(layer,0,0);
    }
    const anchors=[...a.sites.map(s=>s.tile),...field.props.filter(p=>p.art.includes('bridge')).map(p=>[p.x,p.y])].filter(
        ([x,y])=>x>ox-12&&x<ox+width+12&&y>oy-12&&y<oy+height+12);
    const grain=new Float32Array(mask.width*mask.height);
    for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
        const wx=ox+(x+.5)/samples,wy=oy+(y+.5)/samples;
        grain[y*mask.width+x]=(noise(wx*1.4,wy*1.4)-.5)*10+(noise(wx*5,wy*5)-.5)*6;
    }
    for(const frame of [...layers].sort((a,b)=>a-b)){
        const gravel=frame===2||frame===7?brush.createImageData(mask.width,mask.height):null;
        const slipwayWater=a.id==='floodbell-road'&&frame===2;
        const shade=slipwayWater?brush.createImageData(mask.width,mask.height):null;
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
            let gx=1.5+(x+.5)/samples,gy=1.5+(y+.5)/samples;
            if(roadbed&&regional&&a.kind==='road'&&a.id!=='saltwake-road'){
                const wx=ox+(x+.5)/samples,wy=oy+(y+.5)/samples;
                // Hold the painted track to the step at bridges and doors, then let it bend again on open ground.
                const lock=anchors.reduce((near,p)=>Math.min(near,Math.max(Math.abs(wx-p[0]),Math.abs(wy-p[1]))),12);
                const drift=Math.min(1,Math.max(0,(lock-4)/6));
                gx+=drift*.88*Math.sin(wy*.30+wx*.075);
                gy+=drift*.94*Math.sin(wx*.23-wy*.08);
            }
            const ix=Math.floor(gx),iy=Math.floor(gy),fx=gx-ix,fy=gy-iy,i=iy*gridWidth+ix;
            const upper=weights[i]+fx*(weights[i+1]-weights[i]);
            const lower=weights[i+gridWidth]+fx*(weights[i+gridWidth+1]-weights[i+gridWidth]);
            const fill=upper+fy*(lower-upper);
            const k=y*mask.width+x,amount=fill+grain[k];
            coverage.data[k*4+3]=(amount-edgeWeight)*opacity;
            if(gravel){
                gravel.data[k*4+3]=(amount-3)*(slipwayWater?11:17);
                if(shade){
                    // Damp soil shows through the shallows. The deck throws its shade
                    // downstream, with the same falloff across adjacent ground patches.
                    const wx=ox+(x+.5)/samples,wy=oy+(y+.5)/samples;
                    const bank=Math.max(0,1-Math.abs(fill-17)/14);
                    const deck=Math.max(0,Math.min(1,6-Math.abs(wx-64.5),wy-32,(37.7-wy)/1.7));
                    const offset=k*4;
                    shade.data[offset]=30;
                    shade.data[offset+1]=42;
                    shade.data[offset+2]=39;
                    shade.data[offset+3]=Math.max(80*bank,105*deck*Math.min(1,fill/32));
                }
            }
        }
        if(gravel)blend(9,gravel);
        blend(frame,coverage);
        if(shade){
            brush.putImageData(shade,0,0);
            c.drawImage(mask,0,0,patch.width,patch.height);
        }
    }
    // The two wheel tracks converge on the west landing. Use world coordinates
    // so their worn edges carry through the cached patches during a walk.
    if(a.id==='floodbell-road'&&ox<60&&ox+width>38&&oy<=33&&oy+height>30){
        const ruts=brush.createImageData(mask.width,mask.height);
        for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
            const wx=ox+(x+.5)/samples,wy=oy+(y+.5)/samples;
            const bend=32.4+.44*Math.sin((wx-58)*.2);
            const edge=Math.abs(Math.abs(wy-bend)-.64);
            const end=Math.min(1,(wx-38)/5,(60-wx)/3);
            ruts.data[(y*mask.width+x)*4+3]=Math.max(0,1-edge/.37)*Math.max(0,end)*(70+85*noise(wx,wy));
        }
        blend(9,ruts,'#c4b99b40');
    }
    if(lunchLane){
        // Boots carry pale quarry chips from the steps, past the serving
        // shutter, to the market. The heaviest wear follows the outside bend.
        const chips=brush.createImageData(mask.width,mask.height);
        const shelf=brush.createImageData(mask.width,mask.height);
        for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
            const wx=ox+(x+.5)/samples,wy=oy+(y+.5)/samples;
            const bend=Math.max(0,Math.min(1,(wx-66)/13));
            const middle=50.15+.75*Math.sin((wx-52)*.18)-1.45*bend;
            const end=Math.max(0,Math.min(1,(wx-48)/4,(83-wx)/3));
            const k=y*mask.width+x;
            const spread=1.65+1.1*bend+noise(wx*.33,wy*.45)*.85;
            chips.data[k*4+3]=end*Math.max(0,1-Math.abs(wy-middle)/spread)*(169+grain[k]*9);
            const toe=47.9-.17*(wx-81)+noise(wx*.55,19)*.9;
            const face=Math.min(1,toe-wy,(wy-toe+5.2)*.42,(wx-78)*.44,(94-wx)*.38);
            shelf.data[k*4+3]=Math.max(0,face)*(175+grain[k]*9);
        }
        blend(11,shelf,'#8a837338');
        blend(9,chips,'#c0ad8850');
    }
    if(nearBench){
        // Pale chips spill farther below the split at the boarded opening.
        // Sample in world coordinates so the apron continues across cached patches.
        const chips=brush.createImageData(mask.width,mask.height);
        for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
            const wx=ox+(x+.5)/samples, wy=oy+(y+.5)/samples;
            const distance=Math.abs(wx-(bench.x+.5));
            const endFade=Math.max(0,Math.min(1,(bench.width/2+1-distance)/2.6));
            const atOpening=Math.max(0,1-Math.abs(wx-15)/3);
            const toe=bench.y+.82+(noise(wx*.55,8)-.5)*.65;
            const foot=Math.abs(wy-toe)/(1.05+atOpening*.85);
            const k=y*mask.width+x;
            chips.data[4*k+3]=Math.max(0,1-foot)*endFade*(140+grain[k]*9);
        }
        blend(9,chips,'#bead8e65');
    }
    // Rim only exposed dock edges. The joints between cells and the ends
    // that meet a trail stay open as the camera crosses a patch boundary.
    c.translate(-ox*pixels,-oy*pixels);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(floor(ox+x,oy+y)==='deck'){
        const tx=ox+x,ty=oy+y,px=tx*pixels,py=ty*pixels;
        if(townKit&&harbor&&onHarborQuay(tx,ty,east))continue;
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
    restored:boolean,left:number,top:number,size:number,w:number,h:number,townKit?:HTMLImageElement,regional?:HTMLImageElement) {
    // Give neighboring patches the same backing-store edge, even between footsteps.
    // Fractionally painted rectangles can both leave the same pixel partly uncovered.
    const transform=ctx.getTransform();
    const edge=(tile:number,camera:number,ratio=transform.a)=>Math.round((tile-camera)*size*ratio)/ratio;
    for(let py=Math.max(0,Math.floor(top/tiles));py*tiles<Math.min(a.height,top+h/size);py++){
        for(let px=Math.max(0,Math.floor(left/tiles));px*tiles<Math.min(a.width,left+w/size);px++){
            const key=[a.id,+restored,px,py,+!!townKit,+!!regional].join('/');
            let patch=patches.get(key);
            if(!patch){
                patch=groundPatch(atlas,a,restored,px*tiles,py*tiles,townKit,regional);
                if(a.id==='saltwake-road')paintHarborQuay(patch,atlas,atlas,a,restored,px*tiles,py*tiles,pixels);
                if(townKit){
                    if(a.id==='floodbell-town'||a.id==='saltwake-town')paintHarborQuay(patch,atlas,townKit,a,restored,px*tiles,py*tiles,pixels);
                    else if(a.kind!=='city')paintTownPaving(patch,townKit,a,px*tiles,py*tiles,pixels,restored);
                }
                paintPassageApproach(patch,atlas,a,px*tiles,py*tiles,pixels);
                if(patches.size>=48)patches.delete(patches.keys().next().value!);
            }else patches.delete(key);
            patches.set(key,patch);
            const x=edge(px*tiles,left),y=edge(py*tiles,top,transform.d);
            const right=edge(px*tiles+patch.width/pixels,left),bottom=edge(py*tiles+patch.height/pixels,top,transform.d);
            ctx.drawImage(patch,x,y,right-x,bottom-y);
        }
    }
}
