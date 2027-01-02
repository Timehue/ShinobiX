import {scaleByName, wildSheetName, wildSpeciesName} from '../../../../shared/first-pact-meadows';
import {paintPet} from './journey-floodbell';

const groveScale:Record<string,number>={
    'mythic-0':1.12, 'mythic-3':1.55, 'legendary-2':.91, 'legendary-3':1.33, 'legendary-29':1.7,
};

export function paintGroveVisitor(c:CanvasRenderingContext2D, id:string, x:number, feet:number, traveler:number,
    now:number, facing:number, image:(name:string)=>HTMLImageElement|null) {
    const sheet=image(wildSheetName(id)),size=traveler*(groveScale[id]??scaleByName[wildSpeciesName(id)!]??.9);
    const ink=sheet?paintPet(c,sheet,x,feet,size,facing,false,now,id):undefined;
    return {size,ink};
}
