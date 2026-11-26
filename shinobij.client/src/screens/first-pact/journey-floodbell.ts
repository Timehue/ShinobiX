import { journeyPath } from '../../../../shared/first-pact-path';
import type { JourneyArea, Tile } from '../../../../shared/first-pact-journey-world';
// The mask carries the road and banks. The paint retains its native brushwork as the player zooms.
type Art = (key:string)=>HTMLImageElement|null;
const ground=new Map<string,HTMLCanvasElement>();
const materials:HTMLCanvasElement[]=[];
function canvas(width:number,height:number){
    const out=document.createElement('canvas');out.width=width;out.height=height;return out;
}
function paintMaterial(ctx:CanvasRenderingContext2D,i:number,x:number,y:number,res:number){
    const source=materials[i===4?2:i],size=source.width;
    ctx.save();
    // Continuous world coordinates keep the river current and shadows on one bearing.
    ctx.translate(-(x*res%size),-(y*res%size));
    ctx.fillStyle=ctx.createPattern(source,'repeat')!;
    ctx.fillRect(0,0,res+size,res+size);ctx.restore();
    if(i===4){ctx.fillStyle='rgba(52,36,21,.60)';ctx.fillRect(0,0,res,res);}
}
export function drawMeadow(c:CanvasRenderingContext2D,art:Art,restored:boolean,left:number,top:number,sx:number,sy:number,w:number,h:number){
    const guide=art('slipway-overview');
    if(guide)c.drawImage(guide,-left*sx,-top*sy,160*sx,96*sy);
    else{c.fillStyle='#79794b';c.fillRect(0,0,w,h);}
    const atlas=art('slipway-studies'),base=art('slipway-meadow'),patch=restored?art('slipway-headland'):null;
    if(!base||!atlas)return false;
    if(!materials.length){
        const cw=Math.floor(atlas.naturalWidth/2),ch=Math.floor(atlas.naturalHeight/2);
        for(let i=0;i<4;i++){
            const tile=canvas(cw,ch);
            tile.getContext('2d')!.drawImage(atlas,i%2*cw,Math.floor(i/2)*ch,cw,ch,0,0,tile.width,tile.height);
            materials.push(tile);
        }
    }
    const span=8,res=span*64,band=base.naturalHeight/4,extra=patch;
    let built=0;
    for(let y=Math.max(0,Math.floor(top/span));y<Math.min(12,Math.ceil((top+h/sy)/span));y++){
        for(let x=Math.max(0,Math.floor(left/span));x<Math.min(20,Math.ceil((left+w/sx)/span));x++){
            const usePatch=extra&&x>=16&&x<=18&&y>=2&&y<=6;
            const key=x+','+y+','+Number(!!usePatch);
            let chunk=ground.get(key);
            if(!chunk){
                if(built>=1)continue;
                built++;
                chunk=canvas(res,res);const dest=chunk.getContext('2d')!,layer=canvas(res,res),brush=layer.getContext('2d')!;
                for(const i of [0,2,1,3,4]){
                    brush.clearRect(0,0,res,res);paintMaterial(brush,i,x,y,res);
                    if(i){
                        brush.globalCompositeOperation='destination-in';
                        if(usePatch){
                            const blend=canvas(span*8,span*8),b=blend.getContext('2d')!;
                            b.drawImage(base,x*64,(i-1)*band+y*64,64,64,0,0,64,64);
                            const dx=130*8-x*64,dy=19*8-y*64;
                            const ph=extra.naturalHeight/4,pw=extra.naturalWidth;
                            b.clearRect(dx,dy,pw,ph);b.drawImage(extra,0,(i-1)*ph,pw,ph,dx,dy,pw,ph);
                            brush.drawImage(blend,0,0,res,res);
                        }else brush.drawImage(base,x*64,(i-1)*band+y*64,64,64,0,0,res,res);
                        brush.globalCompositeOperation='source-over';
                    }
                    dest.drawImage(layer,0,0);
                }
                if(ground.size>=48)ground.delete(ground.keys().next().value!);
                ground.set(key,chunk);
            }
            const x0=Math.round((x*span-left)*sx),y0=Math.round((y*span-top)*sy);
            c.drawImage(chunk,x0,y0,Math.round(((x+1)*span-left)*sx)-x0,Math.round(((y+1)*span-top)*sy)-y0);
        }
    }
    return true;
}
export function floodbellLight(c:CanvasRenderingContext2D,img:HTMLImageElement,i:number,x:number,y:number,w:number,h:number,strength:number){
    const unit=img.naturalWidth/2;
    c.save();c.globalAlpha*=strength;c.drawImage(img,i%2*unit,Math.floor(i/2)*unit,unit,unit,x,y,w,h);c.restore();
}
export const wildDecisions={level:null,captureOdds:null,respawnMs:null,holdingLimit:null};
const feedingGrounds=[[29,30,43,40],[55,29,73,35],[88,53,107,65]];
type Forager={x:number;y:number;angle:number;route:Tile[];rest:number;visit:number};
export function floodbellFlock(){
    const actors:Forager[]=[];
    let previous:Uint8Array|undefined;
    let zones:Tile[][]=[];
    return (px:number,py:number,dt:number,mask:Uint8Array,area:JourneyArea)=>{
        if(previous!==mask){
            previous=mask;actors.length=0;
            zones=feedingGrounds.map(([left,top,right,bottom])=>{
                const tiles:Tile[]=[];
                for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++)if(mask[y*area.width+x])tiles.push([x,y]);
                return tiles;
            });
        }
        return Array.from({length:10},(_,slot)=>{
            const group=slot<4?0:slot<7?1:2,zone=zones[group],bird=group===1||slot===9;
            const pick=(visit:number)=>{
                const hash=Math.sin(slot*63.9+visit*81.7+.36)*43758.5;
                return zone[Math.floor((hash-Math.floor(hash))*zone.length)];
            };
            const start=pick(0),pet=actors[slot]??={x:start[0],y:start[1],angle:slot,rest:slot*120,route:[],visit:0};
            const near=Math.hypot(px-pet.x,py-pet.y);
            pet.rest=Math.max(0,pet.rest-dt);
            if(dt&&!pet.route.length&&(!pet.rest||!bird&&near<1.3)){
                const from:Tile=[Math.round(pet.x),Math.round(pet.y)];
                let to=pick(++pet.visit);
                if(!bird&&near<1.8){
                    for(let k=0;k<3;k++){
                        const next=pick(++pet.visit);
                        if(Math.hypot(next[0]-px,next[1]-py)>Math.hypot(to[0]-px,to[1]-py))to=next;
                    }
                }
                const [l,t,r,b]=feedingGrounds[group];
                pet.route=journeyPath(area,mask,from,to,(_cell,_from,[x,y])=>x<l||x>r||y<t||y>b);
                pet.rest=2100+slot*143;
            }
            const next=pet.route[0],moving=!!next&&dt>0&&(!bird||near>1.35);
            if(moving){
                const dx=next[0]-pet.x,dy=next[1]-pet.y,d=Math.hypot(dx,dy),stride=dt*(bird?.00165:.00215);
                if(d>.001)pet.angle=Math.atan2(dx,dy);
                if(d<=stride){pet.x=next[0];pet.y=next[1];pet.route.shift();}
                else{pet.x+=dx*stride/d;pet.y+=dy*stride/d;}
            }else if(bird&&near<1.8)pet.angle=Math.atan2(px-pet.x,py-pet.y);
            return {slot,x:pet.x,y:pet.y,bird,moving,angle:pet.angle};
        });
    };
}
export function paintPet(c:CanvasRenderingContext2D,img:HTMLImageElement,x:number,y:number,extent:number,angle:number,walk:boolean,now:number){
    const unit=img.naturalWidth/8,face=(Math.round(angle*4/Math.PI)+8)%8,frame=(walk?4:0)+Math.floor(now/(walk?155:290))%4;
    c.drawImage(img,unit*face,unit*frame,unit,unit,x-extent*.85,y-extent*1.16,extent*1.7,extent*1.7);
}

