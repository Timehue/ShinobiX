import { terrainCanvas } from './journey-materials';

type Pattern=(frame:number)=>CanvasPattern;

function lattice(x:number,y:number){
    let v=Math.imul(x,374761393)+Math.imul(y,668265263);
    v=Math.imul(v^(v>>>13),1274126177);
    return ((v^(v>>>16))>>>0)/4294967295;
}

export function noise(x:number,y:number){
    const ix=Math.floor(x),iy=Math.floor(y);
    let u=x-ix,v=y-iy;u=u*u*(3-2*u);v=v*v*(3-2*v);
    return (lattice(ix,iy)*(1-u)+lattice(ix+1,iy)*u)*(1-v)+(lattice(ix,iy+1)*(1-u)+lattice(ix+1,iy+1)*u)*v;
}

// Each mask is sampled at eight points per tile. The shared map fixes the bank
// and crossing positions. The material mix changes within that narrow margin.
export function shoreGround(ctx:CanvasRenderingContext2D,rows:string[],pattern:Pattern,pond:boolean){
    const cols=rows[0].length,lines=rows.length,stride=cols+2;
    const ground=new Float32Array(stride*(lines+2)),track=ground.slice(),shallows=ground.slice();
    function cell(x:number,y:number){
        return rows[Math.max(0,Math.min(lines-1,y))][Math.max(0,Math.min(cols-1,x))].toLowerCase();
    }
    function soil(x:number,y:number){
        const t=cell(x,y);
        if(t==='b'&&pond){
            let bank=y;
            while(bank>=0&&cell(x,bank)==='b')bank--;
            return cell(x,bank)!=='~';
        }
        return t!=='~'&&t!=='='&&t!=='b';
    }
    for(let y=-1;y<=lines;y++)for(let x=-1;x<=cols;x++){
        const i=(y+1)*stride+x+1;
        for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
            if(soil(x+dx,y+dy))shallows[i]+=(3-Math.abs(dx))*(3-Math.abs(dy))/81;
        }
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
            const w=(dx===0?5:1)*(dy===0?5:1)/49,t=cell(x+dx,y+dy);
            if(soil(x+dx,y+dy))ground[i]+=w;
            if(t==='e'||t===':'||t==='b')track[i]+=w;
        }
    }
    const width=cols*8,height=lines*8;
    const mask=terrainCanvas(width,height);
    const brush=mask.getContext('2d')!,fields=Array.from({length:5},()=>brush.createImageData(width,height));
    const clamp=(n:number)=>Math.max(0,Math.min(1,n));
    for(let py=0;py<height;py++)for(let px=0;px<width;px++){
        const x=(px+.5)/8,y=(py+.5)/8,gx=x+.5,gy=y+.5,ix=Math.floor(gx),iy=Math.floor(gy);
        const i=iy*stride+ix,u=gx-ix,v=gy-iy;
        const sample=(g:Float32Array)=>(g[i]*(1-u)+g[i+1]*u)*(1-v)+(g[i+stride]*(1-u)+g[i+stride+1]*u)*v;
        const grain=noise(x*6,y*6)-.5,patch=noise(x*1.63,y*1.63)-.5,meadow=noise(x*.33+8,y*.33);
        const soilMix=sample(ground)+patch*.2+grain*.09;
        const pathMix=sample(track)+patch*.37+grain*.21;
        const k=4*(py*width+px)+3;
        fields[0].data[k]=240*clamp(sample(shallows)*1.9+patch*.18); // riverbed visible under shallow water
        fields[1].data[k]=255*clamp((soilMix-.31)*6);   // exposed sand and silt
        fields[2].data[k]=255*clamp((soilMix-.48)*3.8);
        fields[3].data[k]=125*clamp((meadow-.2)*2)*clamp((soilMix-.58)*4);
        fields[4].data[k]=255*clamp((pathMix-.24)*1.8)*clamp((soilMix-.41)*4);
    }
    const w=ctx.canvas.width,h=ctx.canvas.height,layer=terrainCanvas(w,h);
    const ink=layer.getContext('2d')!;
    ctx.fillStyle=pattern(pond?7:2);ctx.fillRect(0,0,w,h);
    ctx.fillStyle=pond?'#1a444559':'#234d4e38';ctx.fillRect(0,0,w,h);
    function apply(index:number,frame:number,tint:string){
        brush.putImageData(fields[index],0,0);
        ink.globalCompositeOperation='source-over';ink.fillStyle=pattern(frame);ink.fillRect(0,0,w,h);
        ink.fillStyle=tint;ink.fillRect(0,0,w,h);
        ink.globalCompositeOperation='destination-in';ink.drawImage(mask,0,0,w,h);ctx.drawImage(layer,0,0);
    }
    apply(0,12,'#4f837f38');
    apply(1,9,'#5e665648');
    apply(2,0,'#53624537');
    apply(3,5,'#71724a55');
    apply(4,1,'#796a534b');
}
