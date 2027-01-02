import { Euler, Quaternion } from "three";
import { poseJoints, take } from "./performance.mjs";
import { supportPlane } from "./grounding.mjs";
import { tide } from "./sea-crown.mjs";

const wave=t=>Math.sin(t*2*Math.PI);
const turn=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x,y,z,"ZXY"));

// Specify the heading at each vertebra, then convert the resulting arc
// to rotations local to the parent. Local rotations keep the length of
// every segment fixed even at the height of the travelling wave.
export function glide(pet,geometry){
    const ground=supportPlane(geometry);
    const period=pet.design.period;
    const tail=[...geometry.joints.keys()].filter(k=>k.startsWith("tail_"));
    const frame=(time,mode)=>{
        const t=time===1?0:time;
        const run=mode==="run",move=run||mode==="walk",hi=mode==="hello"?wave(.5*t)**2:0;
        const p=poseJoints(geometry.joints);
        const snake=!pet.design.ocean;
        const amplitude=snake ? (run?1.081:move?.937:.106) : (run?.96:move?.768:.132);
        const heading=x=>amplitude*wave(t-x*(snake?.102:.118));
        const phase0=move?0:snake?-.18:.832;
        p.set("pelvis",turn(0,heading(0)*.573+phase0*.519));
        p.orient("spine",turn(.013*wave(2*t),.327*heading(-1)));
        p.orient("chest",turn((run?.237:move?.108:.011)+.057*wave(2*t)+.237*hi*wave(t*2),
            .136*heading(-2)+.079*wave(t),.209*heading(-1)));
        p.set("neck",turn(.049*wave(2*t+.143)-.207*hi,-.114*heading(-2),-.052*wave(t)));
        p.set("head",turn(-(run?.193:move?.044:0)-.093*wave(2*t+.073)+.217*hi*wave(t*2+.18),
            (move?.048:.187)*wave(t+.186)+hi*.313,-.159*heading(-1)+.22*hi*wave(t)));
        p.set("scarf",turn((move?-.328:-.062)-.066*wave(2*t-.13),heading(-1)*.197));
        tail.forEach((name,i)=>{
            const curl=snake && !move
                ? [.34,.935,1.524,2.145,2.756,3.371,3.973,4.572,5.088][i]
                : (move?.069:1.149)*wave(.142*i-.079);
            const raise=snake&&i>6?(i-6)*.096:0;
            const rise=i>5?.082*wave(2*t-.091*i)+.196*hi+raise:0;
            p.orient(name,turn(rise,heading(i+1)+curl,0));
        });
        if(pet.design.ocean)tide(pet,p,turn,wave,t,move,run,hi);
        return ground(p);
    };
    return [take("trail_idle",2.932*period,28,t=>frame(t,"idle")),take("trail_walk",1.013*period,24,t=>frame(t,"walk")),
        take("trail_gallop",.58*period,24,t=>frame(t,"run")),take("greeting",1.689*period,32,t=>frame(t,"hello"))];
}
