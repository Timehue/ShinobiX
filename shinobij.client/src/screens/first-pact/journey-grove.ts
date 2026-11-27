import {scaleByName, wildSheetName, wildSpeciesName} from '../../../../shared/first-pact-meadows';
import {paintPet} from './journey-floodbell';

// The upper-tier models already ship with four resting poses. Bounds cover
// the visible animal across those poses, so its feet stay planted in the moss.
const resting:Record<string,readonly [left:number,top:number,width:number,height:number,scale:number]>={
    'mythic-0':[20,8,88,84,1.12], 'mythic-3':[37,6,35,97,1.55],
    'legendary-2':[34,10,58,99,.91], 'legendary-3':[52,10,49,82,1.33],
    'legendary-29':[48,6,46,88,1.7],
};

export function paintGroveVisitor(c:CanvasRenderingContext2D, id:string, x:number, feet:number, traveler:number,
    now:number, facing:number, image:(name:string)=>HTMLImageElement|null) {
    const model=resting[id];
    if(model){
        const [left,top,w,h,scale]=model, ratio=traveler*scale/Math.max(w,h);
        const atlas=image('/pet-models/warfront-impostors/roster/'+id+'.webp');
        if(atlas)c.drawImage(atlas,Math.floor(now/290)%4*128+left,top,w,h,x-w*ratio/2,feet-h*ratio,w*ratio,h*ratio);
        return h*ratio;
    }
    const sheet=image(wildSheetName(id)),size=traveler*scaleByName[wildSpeciesName(id)!];
    if(sheet)paintPet(c,sheet,x,feet,size,facing,false,now);
    return size;
}
