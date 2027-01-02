import { Euler, Quaternion, Vector3 } from "three";
import { footTrajectory } from "../lib/pet-character-motion.mjs";
import { limbs, poseJoints, plant, take } from "./performance.mjs";
const wave=t=>Math.sin(t*2*Math.PI);
const turn=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x,y,z,"ZXY"));

export function fledge(pet,{joints}){
    const d=pet.design, crane=d.crane;
    const period=d.period??1;
    const legs=limbs(joints);
    for(const c of legs)c.pole.set(c.side==="L"?.071:-.071,0,-1).normalize();
    const stride=legs[0].length;
    function frame(time,mode){
        const t=time===1?0:time;
        const run=mode==="run", active=run||mode==="walk";
        const hello=mode==="hello"?wave(.5*t)**2:0;
        const pose=poseJoints(joints);
        const rock=active?wave(t-.021):wave(t-.12);
        const breath=active?wave(2*t-.156):wave(t-.23);
        const reach=run?.161:active?.048:.019;
        const pitch=(run?.139:active?.062:0)+reach*.318*breath;
        const swing=active?.064:.028;
        pose.set("pelvis",turn(pitch*.448,swing*rock,.611*swing*rock));
        pose.set("spine",turn(.458*pitch,-swing*.771*rock,-.883*swing*rock));
        pose.set("chest",turn(.421*pitch-.079*hello,-.49*swing*rock));
        pose.set("neck",turn(-pitch*.526-.111*hello+.041*breath, .017*rock));
        pose.set("head",turn(-pitch*.61-.034*breath+.116*hello*wave(3*t+.24),
            (active?.028:.123)*wave(t+.223)+.171*hello,.054*rock+.191*hello*wave(1.48*t)));
        pose.set("crest",turn(.074*breath+.17*hello+.071*(+run),.077*rock));
        if(d.plumes?.scarf)pose.set("scarf",turn(-.024-.019*breath+.039*hello,.023*rock));
        else if(!d.plumes)pose.set("scarf",turn((run?-.481:active?-.206:-.032)-.066*breath,.118*rock));
        const tuck=d.plumes?.tuck??0;
        const elevate=(d.tailLift??.068)+tuck*(run?.113:active?.049:0);
        for(let i=1;i<=3;i++)pose.set("tail_"+i,turn((i===1?elevate+.171*hello:0)+
            (active?.026:.018)*wave((active?2:1)*t-.12*i),.041*wave(t-.167*i),.032*rock));
        // Open the elbow and rotate the wrist on a lag. During gait the
        // outer primaries stay well outside the flank and clear both feet.
        for(const [side,sign] of [["L",1],["R",-1]]){
            const power=run?(d.fire?.932:.727):active?(d.fire?.218:.133):.061;
            // One wing cycle per stride gives the wrist time to follow the elbow.
            // A small opposing lift balances the planted foot on each side.
            const travel=pet.trim && active;
            const beat=travel?t:2*t;
            const flap=wave(beat-.071);
            const spread=travel && !run ? power*1.48 : power;
            const balance=travel ? sign*.047*rock : 0;
            const lift=spread*(.776+.224*flap+balance)+hello*.994;
            const hand=spread*(.723+.274*wave(beat-.186)+balance)+hello*.929;
            const wing=(part,q)=>pose.orient("wing_"+part+"."+side,q);
            wing("upper",turn(.16*lift,-sign*.604*lift,sign*lift*(.292+.438*flap)));
            wing("mid",turn(.05*lift,sign*.292*lift,sign*lift*(.35+.242*flap)));
            wing("tip",turn(.327*hand+tuck*(run?.092:active?.067:.031),-sign*hand*.688,sign*hand*(.419+.318*flap)));
        }
        const goals=legs.map(c=>{
            const sign=c.side==="L"?1:-1;
            const phase=t+(sign===1?0:.5);
            const step=active?footTrajectory(phase,stride*(run?.719:.508),
                stride*(run?.322:crane?.239:.194),run?.39:crane?.602:.633):{z:0,y:0};
            const target=c.origin.clone();
            if(active)target.z+=(c.hip.z-target.z)*.713;
            target.z+=step.z;
            target.y+=step.y;
            const toe=turn(step.y/stride*(crane?.703:1.027),sign*.147);
            return {c,target,toe};
        });
        let floor=stride*(active?(run?-.068:-.047)+(run?.078:.042)*breath:-.011+.014*breath);
        for(const {c,target} of goals) {
            const hip=pose.world(c.upper).p;
            const sq=(c.length*.997)**2-(hip.x-target.x)**2-(hip.z-target.z)**2;
            floor=Math.min(floor,target.y+Math.sqrt(Math.max(0,sq))-hip.y);
        }
        pose.set("root",turn(),new Vector3(0,floor,0));
        for(const {c,target,toe} of goals){
            plant(pose,c,target,toe);
            if(pose.world(c.foot).p.distanceTo(target)>stride*.001)throw Error(pet.id+" "+mode+" at "+t+" "+c.foot);
        }
        return pose.frame;
    }
    return [take("trail_idle",2.259,28,t=>frame(t,"idle")),take("trail_walk",.792*period,24,t=>frame(t,"walk")),
        take("trail_gallop",.464*period,24,t=>frame(t,"run")),take("greeting",1.536*period,32,t=>frame(t,"hello"))];
}
