// The mask carries the road and banks. The paint retains its native brushwork as the player zooms.
type Art = (key:string)=>HTMLImageElement|null;
const ground=new Map<string,HTMLCanvasElement>();
const materials:HTMLCanvasElement[]=[];
const coverage=new Map<HTMLImageElement,HTMLCanvasElement[]>();
function canvas(width:number,height:number){
    const out=document.createElement('canvas');out.width=width;out.height=height;return out;
}
// Overlap feathered samples on a world-anchored lattice. Adjacent cache pages use
// the same patches across their boundary, without reflecting waves or flower heads.
const stamps:HTMLCanvasElement[][]=[];
function brushStamps(material:HTMLCanvasElement,index:number){
    if(stamps[index])return stamps[index];
    const side=272;
    const variants=Array.from({length:8},(_,n)=>{
        const stamp=canvas(side,side),c=stamp.getContext('2d')!;
        const take=Math.min(material.height,material.width,side*1.45);
        const x=(n*.6180339%1)*(material.width-take),y=(n*.4142136%1)*(material.height-take);
        c.drawImage(material,x,y,take,take,0,0,side,side);
        const data=c.getImageData(0,0,side,side);
        for(let j=0;j<side;j++)for(let i=0;i<side;i++){
            const edge=Math.min(i,j,side-1-i,side-1-j);
            data.data[(j*side+i)*4+3]=Math.round(255*Math.min(1,edge/40));
        }
        c.putImageData(data,0,0);return stamp;
    });
    return stamps[index]=variants;
}
function paintMaterial(ctx:CanvasRenderingContext2D,i:number,x:number,y:number,res:number){
    const source=materials[i],set=brushStamps(source,i),stride=192;
    ctx.drawImage(source,0,0,res,res);
    const ox=x*res,oy=y*res;
    for(let row=Math.floor((oy-272)/stride);row<=Math.floor((oy+res)/stride);row++){
        for(let col=Math.floor((ox-272)/stride);col<=Math.floor((ox+res)/stride);col++){
            const hash=Math.imul(col+821,73856093)^Math.imul(row+973,19349663);
            ctx.drawImage(set[((hash^(hash>>>9))>>>0)%set.length],col*stride-ox,row*stride-oy);
        }
    }
}
function masks(image:HTMLImageElement){
    let layers=coverage.get(image);
    if(layers)return layers;
    const base=canvas(image.naturalWidth,image.naturalHeight),ctx=base.getContext('2d')!;
    ctx.drawImage(image,0,0);
    const rgba=ctx.getImageData(0,0,base.width,base.height);
    layers=[0,1,2].map(channel=>{
        const layer=canvas(base.width,base.height),c=layer.getContext('2d')!,alpha=c.createImageData(base.width,base.height);
        for(let i=3;i<alpha.data.length;i+=4)alpha.data[i]=rgba.data[i-3+channel];
        c.putImageData(alpha,0,0);return layer;
    });
    coverage.set(image,layers);return layers;
}
export function drawMeadow(c:CanvasRenderingContext2D,art:Art,restored:boolean,left:number,top:number,sx:number,sy:number,w:number,h:number){
    const atlas=art('slipway-studies'),base=art('slipway-meadow'),patch=restored?art('slipway-headland'):null;
    if(!base||!atlas)return false;
    if(!materials.length){
        const cw=Math.floor(atlas.naturalWidth/2),ch=Math.floor(atlas.naturalHeight/2);
        for(let i=0;i<4;i++){
            const tile=canvas(cw-4,ch-4);
            tile.getContext('2d')!.drawImage(atlas,i%2*cw+2,Math.floor(i/2)*ch+2,cw-4,ch-4,0,0,tile.width,tile.height);
            materials.push(tile);
        }
    }
    const span=8,res=span*64,weight=masks(base),extra=patch?masks(patch):null;
    for(let y=Math.max(0,Math.floor(top/span));y<Math.min(12,Math.ceil((top+h/sy)/span));y++){
        for(let x=Math.max(0,Math.floor(left/span));x<Math.min(20,Math.ceil((left+w/sx)/span));x++){
            const usePatch=extra&&x>=16&&x<=18&&y>=2&&y<=6;
            const key=x+','+y+','+Number(!!usePatch);
            let chunk=ground.get(key);
            if(!chunk){
                chunk=canvas(res,res);const dest=chunk.getContext('2d')!,layer=canvas(res,res),brush=layer.getContext('2d')!;
                for(const i of [0,2,1,3]){
                    brush.clearRect(0,0,res,res);paintMaterial(brush,i,x,y,res);
                    if(i){
                        brush.globalCompositeOperation='destination-in';
                        if(usePatch){
                            const blend=canvas(span*8,span*8),b=blend.getContext('2d')!;
                            b.drawImage(weight[i-1],-x*64,-y*64);
                            const dx=130*8-x*64,dy=19*8-y*64;
                            b.clearRect(dx,dy,extra[i-1].width,extra[i-1].height);b.drawImage(extra[i-1],dx,dy);
                            brush.drawImage(blend,0,0,res,res);
                        }else brush.drawImage(weight[i-1],x*64,y*64,64,64,0,0,res,res);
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
const nests=[[31,34],[33,33],[32,36],[35,37],[37,37],[35,35],[38,33],[40,33],[39,35],[41,35]];
// Each slot chooses between adjacent footholds within its own small patch of grass.
export function flock(px:number,py:number,now:number,mask:ArrayLike<number>,width:number){
    return nests.map(([hx,hy],slot)=>{
        const bird=slot>=6;
        const cycle=3500+slot*207,clock=now+slot*1357,beat=Math.floor(clock/cycle);
        const choose=(beat:number)=>{
            const seed=Math.sin(beat*87.13+slot*53.19)*43758.54;
            const [dx,dy]=[[0,0],[1,0],[0,1],[-1,0],[0,-1]][Math.floor((seed-Math.floor(seed))*5)];
            return mask[(hy+dy)*width+hx+dx]?[hx+dx,hy+dy]:[hx,hy];
        };
        const a=choose(beat),b=choose(beat+1),phase=Math.min(1,(clock%cycle)/1400);
        const t=phase<.5?phase*2:phase*2-1,from=phase<.5?a:[hx,hy],to=phase<.5?[hx,hy]:b;
        let x=from[0]+(to[0]-from[0])*t,y=from[1]+(to[1]-from[1])*t;
        const near=Math.hypot(x-px,y-py),wary=Math.max(0,1-near/2);
        if(!bird&&near>.01){x+=(x-px)/near*wary*.28;y+=(y-py)/near*wary*.28;}
        const angle=bird&&near<2?Math.atan2(px-x,py-y):Math.atan2(to[0]-from[0],to[1]-from[1]);
        return {slot,x,y,bird,moving:phase<1&&(from[0]!==to[0]||from[1]!==to[1]),angle};
    });
}
export function paintPet(c:CanvasRenderingContext2D,img:HTMLImageElement,x:number,y:number,extent:number,angle:number,walk:boolean,now:number){
    const unit=img.naturalWidth/8,face=(Math.round(angle*4/Math.PI)+8)%8,frame=(walk?4:0)+Math.floor(now/(walk?155:290))%4;
    c.drawImage(img,unit*face,unit*frame,unit,unit,x-extent*.85,y-extent*1.16,extent*1.7,extent*1.7);
}

