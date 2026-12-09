type Field = (x: number,y: number) => number;
const clamp = (x: number) => Math.max(0, Math.min(1,x));
const smooth = (x: number) => { const t=clamp(x); return t*t*(3-2*t); };

export function forestWangCode(x:number,y:number,random:Field) {
    const h = (i:number,j:number) => Number(random(i+173,j-131)>=.5);
    const v = (i:number,j:number) => Number(random(i-347,j+211)>=.5);
    return h(x,y)+2*v(x+1,y)+4*h(x,y+1)+8*v(x,y);
}

function surface(size:number,read=false) {
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    return canvas.getContext('2d',{willReadFrequently:read})!;
}

/** Apply the regional paint grain once per raster patch, retaining the site's authored paths and sunlight. */
export function heartwoodSurface(originX:number,originY:number,random:Field,noise:Field,bankDistance:Field) {
    const size=340, cells=4, side=24, bands=68;
    const patches=new Map<number,HTMLCanvasElement>();
    let sourceAtlas:HTMLImageElement|undefined, sourceFloor:HTMLImageElement|undefined;
    let samples:Uint8ClampedArray, relief:Int8Array, atlasWidth=0;
    function prepare(atlas:HTMLImageElement,floor:HTMLImageElement) {
        if(sourceAtlas===atlas&&sourceFloor===floor)return;
        patches.clear(); sourceAtlas=atlas; sourceFloor=floor;
        atlasWidth=atlas.naturalWidth;
        const sample=surface(atlasWidth,true);
        sample.drawImage(atlas,0,0);
        samples=sample.getImageData(0,0,atlasWidth,atlasWidth).data;
        // Recover brush edges once from the same registered paint. Broad lighting belongs to the site.
        sample.clearRect(0,0,atlasWidth,atlasWidth);
        sample.filter='blur(3px)';
        sample.drawImage(atlas,0,0);
        const soft=sample.getImageData(0,0,atlasWidth,atlasWidth).data;
        relief=new Int8Array(atlasWidth*atlasWidth);
        const stride=atlasWidth/8;
        for(let y=0;y<atlasWidth;y++)for(let x=0;x<atlasWidth;x++){
            const pixel=y*atlasWidth+x, p=pixel*4;
            const u=x%stride, v=y%stride;
            // Neighbouring atlas squares have shared painted edges but unrelated interiors.
            const edge=clamp((Math.min(u,v,stride-1-u,stride-1-v)-2)/3);
            const value=.27*(samples[p]-soft[p])+.58*(samples[p+1]-soft[p+1])+.15*(samples[p+2]-soft[p+2]);
            relief[pixel]=Math.round(Math.max(-32,Math.min(32,value))*edge);
        }
    }
    function patch(atlas:HTMLImageElement,floor:HTMLImageElement,ix:number,iy:number) {
        prepare(atlas,floor);
        const key=iy*6+ix, known=patches.get(key);
        if(known)return known;
        const base=surface(size,true),grid=surface(bands), field=grid.createImageData(bands,bands);
        const x0=ix*cells-6,y0=iy*cells-7,stride=atlasWidth/8,interior=stride-4;
        base.drawImage(floor,ix*floor.naturalWidth/6,iy*floor.naturalHeight/6,floor.naturalWidth/6,floor.naturalHeight/6,0,0,size,size);
        const pixels=base.getImageData(0,0,size,size),out=pixels.data;
        for(let y=0;y<bands;y++)for(let x=0;x<bands;x++){
            const u=x0+(x+.5)*cells/bands,v=y0+(y+.5)*cells/bands,at=(y*bands+x)*4;
            const small=noise(u*2.3,v*2.3),broad=noise(u*.63+12,v*.64-19),rim=noise(u*.94-4,v*.95+22);
            const d=bankDistance(u+.27*(small-.5),v+.3*(rim-.5));
            const root=Math.exp(-((u-2.54)**2/1.3+(v-2.57)**2));
            const court=Math.exp(-((u-5.15)**2/6.6+(v-8.25)**2/2.8));
            const bank=clamp((1-smooth((d+.3*(rim-.5))/.98))*(.78+.19*broad)+root*.85+.11*(1-broad));
            field.data[at]=Math.round(255*bank*(1-.48*court));
            field.data[at+1]=Math.round(255*court);
            field.data[at+2]=Math.round(255*clamp((.36-broad)*2.4+(.48-small)*.48)*.58);
            field.data[at+3]=255;
        }
        grid.putImageData(field,0,0);
        base.drawImage(grid.canvas,0,0,size,size);
        const matte=base.getImageData(0,0,size,size).data;
        const wx0=originX+x0,wy0=originY+y0;
        const firstX=Math.floor(wx0/2),firstY=Math.floor(wy0/2);
        const columns=Array.from({length:size},(_,p)=>{
            const wx=(wx0+(p+.5)*cells/size)/2, cell=Math.floor(wx);
            return [cell-firstX,2+Math.floor((wx-cell)*interior)];
        });
        const sources=Array.from({length:3},(_,y)=>Array.from({length:3},(_,x)=>{
            const code=forestWangCode(x+firstX,y+firstY,random);
            return ((code>>2)*stride*atlasWidth+(code%4)*stride)*4;
        }));
        const grassOffset=4*stride*4,soilOffset=4*stride*atlasWidth*4,stoneOffset=grassOffset+soilOffset;
        for(let y=0;y<size;y++){
            const v=y0+(y+.5)*cells/size, wy=(originY+v)/2, cy=Math.floor(wy),row=(2+Math.floor((wy-cy)*interior))*atlasWidth;
            const sourceRow=sources[cy-firstY]!;
            for(let x=0;x<size;x++){
                const p=(y*size+x)*4;
                if(!out[p+3])continue;
                const wood=matte[p]/255,court=matte[p+1]/255,rocks=matte[p+2]/255;
                const col=columns[x]!, brown=sourceRow[col[0]!]!+(row+col[1]!)*4;
                const grass=brown+grassOffset,soil=brown+soilOffset,stone=brown+stoneOffset;
                const r=out[p],g=out[p+1],b=out[p+2],luma=.27*r+.58*g+.15*b;
                const path=smooth(((r-g)/Math.max(17,g-b)-.245)/.3),u=x0+(x+.5)*cells/size;
                const paving=path*clamp((u-1.7)*2)*clamp((5.6-u)*2)*clamp((v-5.65)*2)*clamp((9.75-v)*2);
                const weight=(.73-.18*court)*(1-path)+.39*path+.07*wood;
                const leaf=relief[grass/4]*(1-wood)+relief[brown/4]*wood;
                const landGrain=leaf*(1-rocks)+relief[stone/4]*rocks;
                const roadGrain=relief[soil/4]*(1-paving)+relief[stone/4]*paving;
                const brushDetail=(landGrain*(1-path)+roadGrain*.56*path)*(.83-.17*court);
                const dry=(.27*samples[grass]+.58*samples[grass+1]+.15*samples[grass+2])*(1-wood)+(.27*samples[brown]+.58*samples[brown+1]+.15*samples[brown+2])*wood;
                const rockLight=.27*samples[stone]+.58*samples[stone+1]+.15*samples[stone+2];
                const lighting=(luma*.63+(.38-.12*wood)*101+(dry-82)*.36-dry)*(.75-.22*wood);
                for(let c=0;c<3;c++){
                    const value=out[p+c],greens=(samples[grass+c]*(1-wood)+samples[brown+c]*wood+lighting)*(1-.12*wood);
                    const crag=(samples[stone+c]-rockLight)*.58+(rockLight-72)*.67+value;
                    const land=greens*(1-rocks)+crag*rocks;
                    const earth=value+(samples[soil+c]-(c===0?101:c===1?79:51))*.50;
                    const slab=value+(samples[stone+c]-(c===0?81:c===1?77:53))*.29;
                    const paint=(land*(1-path)+earth*path)*(1-paving)+slab*paving;
                    out[p+c]=value*(1-weight)+paint*weight+brushDetail;
                }
            }
        }
        base.putImageData(pixels,0,0);
        if(patches.size>=16)patches.delete(patches.keys().next().value!);
        patches.set(key,base.canvas);
        return base.canvas;
    }
    return (ctx:CanvasRenderingContext2D,atlas:HTMLImageElement,floor:HTMLImageElement,left:number,top:number,right:number,bottom:number)=>{
        const px=originX-6,py=originY-7;
        for(let y=Math.max(0,Math.floor((top-py)/cells));y<Math.min(side/cells,Math.ceil((bottom-py)/cells));y++){
            for(let x=Math.max(0,Math.floor((left-px)/cells));x<Math.min(side/cells,Math.ceil((right-px)/cells));x++){
                ctx.drawImage(patch(atlas,floor,x,y),px+x*cells,py+y*cells,cells,cells);
            }
        }
    };
}
