import {fieldPetFrame, petGait} from '../../lib/field-pet-motion';
import {spriteInk} from './journey-sprite-ink';
import {naturalPattern} from './journey-materials';
import {canApproachWild,inMeadow,meadowSlot,WILD_SLOTS} from '../../../../shared/first-pact-meadows';
import { journeyPath } from '../../../../shared/first-pact-path';
import type { JourneyArea, Tile } from '../../../../shared/first-pact-journey-world';
// The mask carries the road and banks. The paint retains its native brushwork as the player zooms.
type Art = (key:string)=>HTMLImageElement|null;
const ground=new Map<string,HTMLCanvasElement>();
const palettes=new WeakMap<HTMLImageElement,HTMLCanvasElement[]>(),gradedPalettes=new WeakMap<HTMLImageElement,HTMLCanvasElement[]>();
/**
 * Home Bank shares the slipway studies, whose water quarter is a blue-grey swell (mean RGB 99.5,111.1,105.7).
 * The painted launch slip ends in green shallows (91.2,124.7,88.3, measured east of the jetty at tiles
 * 35-38 by 41.5-45.5). Grading the open water onto the slip's colour removes the seam without a second file.
 */
/**
 * The painted water quarters do not wrap: across their edges pixels change 1.2-2.5x more than
 * inside, which shows as a grid on open water. Blend four copies offset by half a tile, each
 * weighted to zero along its own seam, so the tile repeats without an edge.
 */
export function seamlessTile(pixels:{width:number;height:number;data:Uint8ClampedArray}){
    const {width,height}=pixels,source=pixels.data.slice(),out=pixels.data;
    const hx=width>>1,hy=height>>1;
    const weight=(n:number,half:number)=>{const t=Math.abs(n+.5-half)/half;return t*t*(3-2*t);};
    for(let y=0;y<height;y++){
        const wy=weight(y,hy),y2=(y+hy)%height;
        for(let x=0;x<width;x++){
            const wx=weight(x,hx),x2=(x+hx)%width;
            const a=(1-wx)*(1-wy),b=wx*(1-wy),c=(1-wx)*wy,d=wx*wy;
            const k=(y*width+x)*4,kx=(y*width+x2)*4,ky=(y2*width+x)*4,kxy=(y2*width+x2)*4;
            for(let ch=0;ch<3;ch++)out[k+ch]=a*source[k+ch]+b*source[kx+ch]+c*source[ky+ch]+d*source[kxy+ch];
        }
    }
}
export const waterGrades:Record<string,{from:readonly number[];to:readonly number[];contrast:number}|undefined>={
    'home-bank':{from:[99.5,111.1,105.7],to:[91.2,124.7,88.3],contrast:1.25},
};
function canvas(width:number,height:number){
    const out=document.createElement('canvas');out.width=width;out.height=height;return out;
}
function paintMaterial(ctx:CanvasRenderingContext2D,i:number,x:number,y:number,res:number,materials:HTMLCanvasElement[],tide?:HTMLImageElement|null){
    const source=i===3&&tide?tide:materials[i===4?2:i],size=source.width;
    ctx.save();
    // Continuous world coordinates keep the river current and shadows on one bearing.
    ctx.translate(-(x*res%size),-(y*res%size));
    ctx.fillStyle=ctx.createPattern(source,'repeat')!;
    ctx.fillRect(0,0,res+size,res+size);ctx.restore();
    if(i===0||i===2||i===3&&source!==tide){
        // A second quilt at a different scale keeps neighbouring chunks from repeating in lockstep.
        const period=Math.round(size*1.43);
        ctx.save();ctx.globalAlpha=i===0?.26:i===3?.34:.16;ctx.scale(period/size,period/size);
        const u=x*res*size/period,v=y*res*size/period;
        ctx.translate(-u,-v);ctx.fillStyle=ctx.createPattern(source,'repeat')!;
        ctx.fillRect(u,v,res*size/period+1,res*size/period+1);ctx.restore();
    }
    if(i===0){
        // Broad patches of shade cross chunk boundaries on the same bearing as the tree shadows.
        const span=res*1.3;
        for(let gy=Math.floor(y*res/span)-1;gy<=Math.ceil((y+1)*res/span);gy++)
            for(let gx=Math.floor(x*res/span)-1;gx<=Math.ceil((x+1)*res/span);gx++){
                const a=Math.sin(gx*13.1+gy*47.7),b=Math.cos(gy*27.2-gx*53.1);
                const cx=(gx+.5+a*.28)*span-x*res,cy=(gy+.5+b*.29)*span-y*res,r=span*(.38+.11*a);
                const light=ctx.createRadialGradient(cx,cy,0,cx,cy,r);
                light.addColorStop(0,b>0?'#44492c42':'#d5b96e34');light.addColorStop(1,'transparent');
                ctx.fillStyle=light;ctx.fillRect(cx-r,cy-r,2*r,2*r);
            }
    }
    if(i===4){ctx.fillStyle='rgba(52,36,21,.60)';ctx.fillRect(0,0,res,res);}
}
export function drawRiverGround(c:CanvasRenderingContext2D,art:Art,restored:boolean,left:number,top:number,sx:number,sy:number,w:number,h:number,area:JourneyArea,kit?:string){
    const town=area.id==='floodbell-town',forest=area.id==='lanternwood-road';
    const patchX=forest?106:130,patchY=forest?17:19;
    const guide=art(kit?kit+'-map':town?'lowbank-overview':forest?'lamp-walk-overview':'slipway-overview');
    if(guide)c.drawImage(guide,-left*sx,-top*sy,area.width*sx,area.height*sy);
    else{c.fillStyle='#79794b';c.fillRect(0,0,w,h);}
    const atlas=art(kit?kit+'-soil':'slipway-studies'),base=art(kit?kit+(restored?'-open':'-wear'):town?'lowbank-groundmask':forest?'lamp-walk-groundmask':'slipway-meadow'),patch=!kit&&!town&&restored?art(forest?'lamp-walk-side-trail':'slipway-headland'):null;
    const tide=town?art('lowbank-tide'):null;
    const moss=forest?art('wickbridge-ground'):null,understory=forest?art('lamp-walk-understory'):null;
    if(!base||!atlas||town&&!tide||forest&&(!moss||!understory))return false;
    const grade=kit?waterGrades[kit]:undefined,cache=grade?gradedPalettes:palettes;
    let materials=cache.get(atlas);
    if(!materials){
        materials=[];cache.set(atlas,materials);
        const cw=Math.floor(atlas.naturalWidth/2),ch=Math.floor(atlas.naturalHeight/2);
        for(let i=0;i<4;i++){
            const tile=canvas(cw,ch),ink=tile.getContext('2d')!;
            ink.drawImage(atlas,i%2*cw,Math.floor(i/2)*ch,cw,ch,0,0,tile.width,tile.height);
            if(i===3){
                const pixels=ink.getImageData(0,0,cw,ch);
                seamlessTile(pixels);
                // A linear shift per channel keeps the water tile seamless and its ripples intact.
                if(grade){
                    const data=pixels.data;
                    for(let k=0;k<data.length;k+=4)for(let c=0;c<3;c++)data[k+c]=grade.to[c]+(data[k+c]-grade.from[c])*grade.contrast;
                }
                ink.putImageData(pixels,0,0);
            }
            materials.push(tile);
        }
    }
    const span=8,texels=sx*c.getTransform().a>64?96:64,res=span*texels,band=base.naturalHeight/4,density=base.naturalWidth/area.width,edge=span*density,extra=patch;
    let built=0;
    const y0=Math.max(0,Math.floor(top/span)),y1=Math.min(Math.ceil(area.height/span),Math.ceil((top+h/sy)/span));
    const x0=Math.max(0,Math.floor(left/span)),x1=Math.min(Math.ceil(area.width/span),Math.ceil((left+w/sx)/span));
    // A wide view on a large monitor shows ~80 chunks. A fixed cache smaller than the view evicted
    // chunks still on screen, so the low-resolution guide showed through as flat water and blurred blocks.
    const capacity=Math.max(texels===96?24:48,(y1-y0)*(x1-x0)+8);
    for(let y=y0;y<y1;y++){
        for(let x=x0;x<x1;x++){
            const usePatch=extra&&(x+1)*span>patchX&&x*span<patchX+extra.width/density&&(y+1)*span>patchY&&y*span<patchY+extra.height/(4*density);
            const key=base.src+','+x+','+y+','+Number(!!usePatch)+','+texels;
            let chunk=ground.get(key);
            // Least recently drawn chunks leave the cache first.
            if(chunk){ground.delete(key);ground.set(key,chunk);}
            if(!chunk){
                if(built>=1)continue;
                built++;
                chunk=canvas(res,res);const dest=chunk.getContext('2d')!,layer=canvas(res,res),brush=layer.getContext('2d')!;
                for(const i of [0,2,1,3,4]){
                    brush.clearRect(0,0,res,res);
                    brush.save();brush.scale(texels/64,texels/64);paintMaterial(brush,i,x,y,span*64,materials,tide);brush.restore();
                    if(!i&&moss){
                        brush.save();brush.translate(-x*res,-y*res);brush.fillStyle=naturalPattern(brush,moss,2,2,385);brush.globalAlpha=.52;brush.fillRect(x*res,y*res,res,res);brush.restore();
                        if(understory&&x<8&&y<6){
                            // Leaf litter catches the light in pockets before the path and bank masks cut through it.
                            for(const [u,v,idx,width,lit] of [[25.3,23.4,0,2.5,0],[24.3,22.9,2,1.3,0],[33.2,18.9,2,2.4,1],[41.8,18.5,1,2.1,1],[12.1,27.5,0,1.8,1],[45.8,32.4,0,2.5,0],[44.6,31.8,2,1.4,0],[30.5,15.8,1,1.5,1]]){
                                const cx=(u-x*span)*texels,cy=(v-y*span)*texels,r=4*texels;
                                if(cx<-r||cy<-r||cx>res+r||cy>res+r)continue;
                                const pool=brush.createRadialGradient(cx,cy,0,cx,cy,r);
                                pool.addColorStop(0,lit?'#e5bc653d':'#20392270');pool.addColorStop(1,'transparent');
                                brush.fillStyle=pool;brush.fillRect(cx-r,cy-r,2*r,2*r);
                                const cell=understory.width/3,ww=width*texels;
                                brush.save();brush.globalCompositeOperation='multiply';brush.globalAlpha=.81;
                                brush.drawImage(understory,idx*cell,0,cell,understory.height,cx-ww*.5,cy-ww*.3,ww,ww*.6);brush.restore();
                            }
                        }
                    }
                    if(i){
                        brush.globalCompositeOperation='destination-in';
                        if(usePatch){
                            const blend=canvas(edge,edge),b=blend.getContext('2d')!;
                            b.drawImage(base,x*edge,(i-1)*band+y*edge,edge,edge,0,0,edge,edge);
                            const dx=patchX*density-x*edge,dy=patchY*density-y*edge;
                            const ph=extra.naturalHeight/4,pw=extra.naturalWidth;
                            b.clearRect(dx,dy,pw,ph);b.drawImage(extra,0,(i-1)*ph,pw,ph,dx,dy,pw,ph);
                            brush.drawImage(blend,0,0,res,res);
                        }else brush.drawImage(base,x*edge,(i-1)*band+y*edge,edge,edge,0,0,res,res);
                        brush.globalCompositeOperation='source-over';
                    }
                    dest.drawImage(layer,0,0);
                }
                while(ground.size>=capacity)ground.delete(ground.keys().next().value!);
                ground.set(key,chunk);
            }
            const px=Math.round((x*span-left)*sx),py=Math.round((y*span-top)*sy);
            c.drawImage(chunk,px,py,Math.round(((x+1)*span-left)*sx)-px,Math.round(((y+1)*span-top)*sy)-py);
        }
    }
    return true;
}
export function floodbellLight(c:CanvasRenderingContext2D,img:HTMLImageElement,i:number,x:number,y:number,w:number,h:number,strength:number){
    const unit=img.naturalWidth/2;
    c.save();c.globalAlpha*=strength;c.drawImage(img,i%2*unit,Math.floor(i/2)*unit,unit,unit,x,y,w,h);c.restore();
}
type Forager={x:number;y:number;angle:number;route:Tile[];rest:number;visit:number;intent:number;alert:boolean};
export function floodbellFlock(){
    const actors:Forager[]=[];
    let previous:Uint8Array|undefined;
    let lastVisit:number|undefined;
    return (px:number,py:number,dt:number,mask:Uint8Array,area:JourneyArea,awake:boolean,gone:Record<string,string>,rareSlots:readonly number[]=[],enteredAt?:number,templates?:readonly string[])=>{
        if(previous!==mask||enteredAt!==lastVisit){previous=mask;lastVisit=enteredAt;actors.length=0;}
        return Array.from({length:WILD_SLOTS},(_,slot)=>{
            const animal=meadowSlot(area.id,slot,rareSlots,templates)!;
            const {center,disposition}=animal;
            const water=animal.terrain==='water';
            const [hx,hy]=center;
            const pet=actors[slot]??={x:hx+slot%2,y:hy,angle:slot,route:[],rest:slot*450,visit:0,intent:0,alert:false};
            const near=Math.hypot(px-pet.x,py-pet.y);
            const notice=awake && disposition==='territorial' && (water?canApproachWild(animal,px,py):pet.alert?inMeadow(center,px,py,6):near<=3);
            if(notice!==pet.alert){pet.route=[];pet.rest=0;pet.intent=0;pet.alert=notice;}
            if(notice){pet.intent+=dt;pet.angle=Math.atan2(px-pet.x,py-pet.y);}
            pet.rest=Math.max(0,pet.rest-dt);
            if(dt && !pet.route.length && !pet.rest && (!notice||pet.intent>=650)){
                const from:Tile=[Math.round(pet.x),Math.round(pet.y)];
                const cells:Tile[]=[];
                for(let y=hy-2;y<=hy+2;y++)for(let x=hx-2;x<=hx+2;x++){
                    if(water ? y===hy : inMeadow(center,x,y,2)&&mask[y*area.width+x])cells.push([x,y]);
                }
                let to=cells[(++pet.visit*7+slot*3)%cells.length]??center;
                if(notice||disposition==='wary'&&near<2.2){
                    const sign=notice?1:-1;
                    to=cells.sort((a,b)=>sign*(Math.hypot(a[0]-px,a[1]-py)-Math.hypot(b[0]-px,b[1]-py)))[0]??center;
                }
                // Swimmers follow a continuous run parallel to the bank. The traveler stays on dry land.
                pet.route=water ? [[to[0],to[1]]] : journeyPath(area,mask,from,to,(_cell,_from,[x,y])=>!inMeadow(center,x,y,2));
                pet.rest=notice?120:1600+slot*190;
            }
            const next=pet.route[0],moving=Boolean(next && dt>0);
            if(next && moving){
                const dx=next[0]-pet.x,dy=next[1]-pet.y,dist=Math.hypot(dx,dy),stride=dt*(notice?.003:.0018);
                if(dist>.001)pet.angle=Math.atan2(dx,dy);
                if(dist<=stride){pet.x=next[0];pet.y=next[1];pet.route.shift();}
                else{pet.x+=dx*stride/dist;pet.y+=dy*stride/dist;}
            }
            return {...animal,x:pet.x,y:pet.y,moving,angle:pet.angle,alert:notice,
                contact:notice&&pet.intent>=650&&(water?Math.abs(px-pet.x)<=1.1:near<=.95)};
        }).filter(pet=>!gone[pet.slot]);
    };
}
export function paintPet(c:CanvasRenderingContext2D,img:HTMLImageElement,x:number,y:number,extent:number,angle:number,walk:boolean,now:number,id=''){
    const unit=img.naturalWidth/4;
    const {column,row,lift}=fieldPetFrame(id,now,walk,Math.cos(angle)<-.38);
    const side=extent*unit/(unit-4), inset=2*side/unit;
    c.save();
    c.translate(x,y-extent*lift);
    const mirror=Math.sin(angle)>.01;
    if(mirror)c.scale(-1,1);
    c.drawImage(img,unit*column,unit*row,unit,unit,-side/2,-side+inset,side,side);
    c.restore();
    const ink=spriteInk(img,x,y+inset,side,side,{row,mirror});
    if(walk)ink.top-=extent*petGait(id).lift;
    return ink;
}

