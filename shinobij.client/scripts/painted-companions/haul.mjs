import { Euler, Quaternion } from "three";
import { poseJoints, take } from "./performance.mjs";
import { supportPlane } from "./grounding.mjs";

const wave=t=>Math.sin(t*2*Math.PI);
const turn=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x,y,z,"ZXY"));
export function haul(pet,geometry){
    const {joints}=geometry;
    const floor=supportPlane(geometry);
    const period=pet.design.period;
    const scale=geometry.bounds.max.y;
    function frame(time,mode){
        const t=time===1?0:time;
        const quick=mode==="run",active=quick||mode==="walk";
        const nod=mode==="hello"?wave(t*.5)**2:0;
        const pace=quick?1:active?.64:.137;
        const pulse=wave(t-.18);
        const thrust=wave(t+.034);
        const brace=wave(2*t+.24);
        const side=wave(t);
        const p=poseJoints(joints);
        p.set("pelvis",turn(-.147*pace*pulse,.093*pace*side,.079*pace*thrust));
        p.set("spine",turn(.25*pace*wave(t-.107)-nod*.097,-.092*pace*thrust));
        p.set("chest",turn(-.168*pace*wave(t+.191)-nod*.086,.087*pace*side,-.12*pace*thrust));
        p.set("neck",turn(ambient(t)+.143*pace*wave(t+.334)-nod*.134,.043*side));
        p.set("head",turn(.061*pulse+.166*nod*brace,(active?.094:.203)*wave(t+.11)+nod*.21,.052*thrust+.282*nod));
        if(pet.id!=="rare-31")p.set("scarf",turn(-.027-.05*pace-.054*pace*wave(t-.038),.051*side));
        for(const [name,sign] of [["L",1],["R",-1]]){
            const sweep=wave(t+(sign===1?.084:quick?-.069:.583));
            const lift=wave(t+(sign===1?.33:quick?.2:.838));
            const greeting=sign===-1?nod:0;
            p.set("front_upper."+name,turn(-.416*pace*sweep+.535*greeting,.113*pace*sign,
                sign*(.11+.183*pace*lift+1.128*greeting)));
            p.set("front_lower."+name,turn(.273*pace*lift-.293*greeting,-.372*sign*pace*sweep,
                sign*(.288*pace*lift+.663*greeting)));
            p.set("front_paw."+name,turn(.184*pace-.181*pace*lift,sign*.196*pace*sweep,sign*greeting*(.46*wave(t*3.5))));
            p.set("hind_upper."+name,turn(.082*thrust+.206*pace*wave(t-.29)+.184*nod+.046*sign,-sign*(.024+.041*pace),sign*.091*pace*pulse));
            p.set("hind_lower."+name,turn(.137*pulse+.196*pace*wave(t-.373),sign*.114*thrust));
            p.set("hind_paw."+name,turn(.084*thrust+.38*pace*wave(t-.454),sign*.076*side,sign*(.23+.14*thrust)));
            p.set("ear."+name,turn(.096*wave(2*t+.12*sign),sign*.105*side));
        }
        return floor(p,quick?.061*scale*Math.max(0,wave(t-.26))**2:0);
    }
    return [take("trail_idle",2.313,28,t=>frame(t,"idle")),take("trail_walk",.83*period,24,t=>frame(t,"walk")),
        take("trail_gallop",.492*period,24,t=>frame(t,"run")),take("greeting",1.804*period,32,t=>frame(t,"hello"))];
}

const ambient=t=>.018*wave(t-.09);
