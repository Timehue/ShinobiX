import plans from './first-pact-site-tiles.json';
import type { JourneySite } from './first-pact-journey-world.js';
import { frontierPlan } from './first-pact-frontier.js';

// Lowercase surfaces carry feet. Uppercase surfaces carry solid furniture.
// Water, masonry, cliff faces, snow banks and empty space stop movement.
export function siteFloor(cell:string){return cell.length===1 && 'wtsbgnerpd:'.includes(cell);}
export type SiteFixture = readonly [art:string,x:number,y:number,width:number,height:number,state?:'won'|'before'];
type SitePlan={rows:string[]; props:SiteFixture[]; onWin?:[number,number,string][]; stops?:JourneySite[];
    /** Cart axle centreline in tile coordinates after the pass reopens. */
    cartRoute?:string; ridgeDetail?:string};
const authored=plans as unknown as Record<string,SitePlan|undefined>;
const openPlans=new Map<string,SitePlan>();
export function journeySitePlan(id:string,restored:boolean){
    const base:SitePlan|undefined=authored[id]??frontierPlan(id);
    if(!restored||!base?.onWin)return base;
    let open=openPlans.get(id);
    if(!open){
        const rows=[...base.rows];
        for(const [x,y,cell] of base.onWin)rows[y]=rows[y].padEnd(x,' ').slice(0,x)+cell+rows[y].slice(x+1);
        open={...base,rows};openPlans.set(id,open);
    }
    return open;
}
