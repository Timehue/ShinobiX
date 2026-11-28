export function terrainCanvas(width:number,height:number){
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;return canvas;
}

const naturalMaterials=new WeakMap<HTMLImageElement,Map<string,CanvasPattern>>();
export function naturalPattern(c:CanvasRenderingContext2D,img:HTMLImageElement,frame:number,columns=4,side=columns===2?232:144){
    const materials=naturalMaterials.get(img)??new Map<string,CanvasPattern>();
    const key=[frame,columns,side].join('/');
    const saved=materials.get(key);
    if(saved)return saved;
    // Blend the opposite borders of a material before repeating it. Keeping one
    // bearing for the waves avoids the diamonds produced by mirrored water.
    const overlap=24,period=side-overlap,cell=img.naturalWidth/columns;
    const strip=terrainCanvas(period,side);
    const ink=strip.getContext('2d')!,sx=frame%columns*cell+2,sy=Math.floor(frame/columns)*cell+2,span=cell-4;
    ink.drawImage(img,sx,sy,span,span,0,0,side,side);
    for(let x=0;x<overlap;x++){
        ink.globalAlpha=1-x/(overlap-1);
        ink.drawImage(img,sx+(period+x)*span/side,sy,span/side,span,x,0,1,side);
    }
    const tile=terrainCanvas(period,period);
    const finish=tile.getContext('2d')!;
    finish.drawImage(strip,0,0);
    for(let y=0;y<overlap;y++){
        finish.globalAlpha=1-y/(overlap-1);finish.drawImage(strip,0,period+y,period,1,0,y,period,1);
    }
    const pattern=c.createPattern(tile,'repeat')!;
    pattern.setTransform(new DOMMatrix([1,0,.18,1,0,0]));
    materials.set(key,pattern);naturalMaterials.set(img,materials);
    return pattern;
}
