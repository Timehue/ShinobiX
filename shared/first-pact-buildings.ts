import type { JourneyArea, JourneySite } from './first-pact-journey-world.js';

// Tile dimensions include the roof. Only the lower walls occupy ground.
const sizes = {
    home:[8,6.22], workshop:[8.3,5.65], market:[6.5,4.52], healer:[7.7,5.79],
    mill:[8.8,6.65], shrine:[8,7.67], arena:[15.4,8.54], 'rope-shed':[10.2,5.8], 'wick-mouth':[6.6,4.4],
    'siv-house':[8,6.16], 'wickbridge-workshop':[8.3,5.92], 'hatchery-shed':[7.7,6.25], 'lunch-shed':[7.8,4.95],
    'salt-loading-shed':[6.5,5.04], 'tile-oven':[8.3,5.65], 'quarry-steps':[8.45,3.95], 'saltwake-market':[6.5,5.15],
} as const;
export type JourneyBuilding = {art:keyof typeof sizes; x:number; y:number; width:number; height:number; entrance?:JourneySite};

export function placeJourneyBuildings(a:JourneyArea): JourneyBuilding[] {
    const result:JourneyBuilding[]=[];
    function add(art:keyof typeof sizes,x:number,y:number,height:number=sizes[art][1],width:number=sizes[art][0]){
        result.push({art,x,y,width,height});
    }
    if(a.kind==='town'){
        const [x,y]=a.sites.find(s=>s.id==='witness')!.tile;
        add('market',x-(a.district===2?3:7),y-3,[4.72,5.93,4.81,5.24,5.15,4.83][a.district],a.district===1?5.54:sizes.market[0]);
        if(a.id==='floodbell-town')add('rope-shed',x+10,y-4);
        else if(a.id==='reedglass-town')add('hatchery-shed',x+9,y-4);
        else if(a.id==='embervault-town'){
            add('lunch-shed',69.4,49);
            add('quarry-steps',78.3,47);
        }
        else add(a.id==='lanternwood-town'?'wickbridge-workshop':'workshop',x+9,y-4);
        if(a.id==='floodbell-town'){
            add('home',8,37);
            add('hatchery-shed',24,37,6.22,8);
            add('workshop',10,48,5.65,8);
        }else{
            for(const [hx,hy] of [[8,37],[24,37],[10,48]])add('home',hx,hy);
        }
        if(a.district===2)add('mill',35.9,59.4);
        for(const site of a.sites){
            const target=site.target?.area;
            if(target?.endsWith('-rest'))add('healer',site.tile[0]+1.05,site.tile[1]-.95);
            if(target?.endsWith('-shrine')){
                // A tap on the painted gateway walks to the sill below it.
                add('shrine',site.tile[0],site.tile[1]-.95);result[result.length-1].entrance=site;
            }
        }
    }else if(a.kind==='road'){
        if(a.id==='lanternwood-road')add('wick-mouth',38,18.9);
        const [x,y]=a.sites.find(s=>s.id==='stop-3')!.tile;
        // Leave the road bends and the scout's uphill branch clear of the walls.
        add((['workshop','home','workshop','workshop','market','home'] as const)[a.district],
            x-[2,5,5,5,9,2][a.district],y-3);
    }else switch(a.id){
        case 'home-bank':
            // The painted doorway stands three tiles north of the door's step. A tap on it opens the house.
            add('home',20,29);result[0].entrance=a.sites.find(s=>s.target?.area==='home');
            add('workshop',60,18);break;
        case 'ropewalk': add('rope-shed',8.2,8.65);break;
        case 'siv-yard': {
            const entrance=a.sites.find(s=>s.target?.area==='lanternwood-shrine')!;
            const [x,y]=entrance.tile;
            const [width,height]=sizes.shrine;
            result.push({art:'shrine',x,y:y-.95,width,height,entrance});
            break;
        }
        case 'moth-orchard':
            add('home',29.2,28);
            add('siv-house',2.85,18.35,4.05,5.25);
            break;
        case 'tile-yard': add('tile-oven',15,6);add('home',32,18.8);break;
        case 'salt-pans': add('salt-loading-shed',29.5,21.35);break;
        case 'tournament':
            add('siv-house',112.1,46.1);
            add('arena',62,23.9);add('workshop',22,44);add('saltwake-market',99,68);
            add('healer',29,24.8);add('market',88,24.6);
            add('home',45,22.4);add('workshop',77,22.4);
            add('home',41,44);add('market',75,44);break;
    }
    const kitchen=a.sites.find(s=>s.target?.area==='siv-kitchen');
    const shelter=a.sites.find(s=>s.style==='shelter-door');
    if(shelter){
        const hut=result.find(b=>b.art===(a.kind==='town'?'healer':'home'));
        if(hut)hut.entrance=shelter;
    }
    if(kitchen&&!kitchen.passage){
        const art=a.kind==='road'?'home':'siv-house';
        const [width,height]=sizes[art];
        // The doorway is about 36% across both facades. Line its center up with the walkable sill.
        result.push({art,width,height,x:kitchen.tile[0]+width*.14,y:kitchen.tile[1]-.9,entrance:kitchen});
    }
    return result;
}

export function insideJourneyBuilding(b:JourneyBuilding,x:number,y:number) {
    return Math.abs(x-b.x)<b.width*.40 && y<=b.y && y>b.y-Math.max(1.4,b.height*.4);
}
