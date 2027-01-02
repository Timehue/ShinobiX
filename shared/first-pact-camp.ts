import { FIELD_ARTS, JOURNEY_ROADS, type FieldElement, type JourneyProgress } from './first-pact-journey.js';

export type JourneyCamp = {
    display?:string;
    catch?: {seed:number; started:number; area:string};
    fish?: Record<string,string>;
    rubbings?: string[];
    meals?: number;
    charms?: number;
    fed?: number;
    taught?: number;
    /** Meals and charms handed over on the frontier. They need no fish or paper. */
    gifts?: {meals?:number; charms?:number};
    /** Meals and charms paid to a pedlar. */
    traded?: {meals?:number; charms?:number};
    /** Field marks already collected, by species count. */
    marks?: number[];
    /** Companions the traveler keeps at the top of the roster. */
    favorites?: string[];
};

export function campStock(c:JourneyCamp = {}) {
    return {
        fish:Object.keys(c.fish??{}).length-(c.meals??0),
        paper:(c.rubbings?.length??0)-(c.charms??0),
        meals:(c.meals??0)+(c.gifts?.meals??0)-(c.fed??0)-(c.traded?.meals??0),
        charms:(c.charms??0)+(c.gifts?.charms??0)-(c.taught??0)-(c.traded?.charms??0),
    };
}

// The rubbing is read from the seal outwards. Each line gives one adjacent pair.
export function campCipher(area:string) {
    const district=JOURNEY_ROADS.findIndex(r=>r.id+'-road'===area);
    if(district<0)return;
    const elements=Object.keys(FIELD_ARTS) as FieldElement[];
    const order=[[2,1,3,0,4],[4,0,2,3,1],[1,2,0,4,3],[0,3,4,1,2],[3,4,2,1,0],[4,3,1,0,2]][district].map(n=>elements[n]);
    return {order,clues:[2,0,3,1].map(i=>FIELD_ARTS[order[i]][0]+' before '+FIELD_ARTS[order[i+1]][0])};
}

export function roadHonors(j:JourneyProgress) {
    return [
        {name:'Ferry knot',count:JOURNEY_ROADS.filter(r=>j.cleared.includes(r.id+'-spur-b')).length,total:JOURNEY_ROADS.length},
        {name:'Grove keeper',count:JOURNEY_ROADS.filter(r=>j.cleared.includes(r.id+'-habitat')).length,total:JOURNEY_ROADS.length},
        {name:'Ink keeper',count:j.camp?.rubbings?.length??0,total:JOURNEY_ROADS.length},
        {name:'River hand',count:Object.keys(j.camp?.fish??{}).length,total:JOURNEY_ROADS.length},
        {name:'Fivefold scout',count:JOURNEY_ROADS.filter(r=>Object.keys(FIELD_ARTS).every(e=>j.fieldFinds?.[r.id+'-road/field-note/'+e])).length,total:JOURNEY_ROADS.length},
        {name:'Court champion',count:j.finalists?.length?1:0,total:1},
        {name:'Unbroken',count:j.unbrokenClears??0,total:1},
    ];
}

export function earnedHonors(j:JourneyProgress) {
    const rows=roadHonors(j);
    const earned=rows.filter(row=>row.count>=row.total).map(row=>row.name);
    if(earned.length===rows.length)earned.push('Keeper of the Six Roads');
    // Past the six roads. Kept out of roadHonors so a finished book stays finished.
    if(j.cleared.includes('undercourt-shrine-unbound'))earned.push('Seventh seal');
    return earned;
}
