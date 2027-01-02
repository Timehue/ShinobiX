import { Euler, Quaternion } from "three";
import { poseJoints, take } from "./performance.mjs";
import { supportPlane } from "./grounding.mjs";

const wave=t=>Math.sin(t*2*Math.PI);
const turn=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x,y,z,"ZXY"));

export function swim(pet,geometry){
    const d=pet.design;
    const ground=supportPlane(geometry);
    const height=geometry.bounds.max.y-geometry.bounds.min.y;
    const tail=[...geometry.joints.keys()].filter(k=>k.startsWith("tail_"));
    const frame=(time,mode)=>{
        const t=time===1?0:time;
        const run=mode==="run",active=run||mode==="walk",greet=mode==="hello"?wave(t*.5)**2:0;
        const p=poseJoints(geometry.joints);
        const a=run?1:active?.736:.396+greet*.58;
        const rock=wave(t-.241);
        const lean=wave(t+.239);
        const drift=(d.eel?.116:.151)*a;
        p.set("pelvis",turn(.027*lean+.084*greet,drift*rock,drift*.514*lean));
        p.set("spine",turn(.049*rock,-.424*drift*lean,.072*a*wave(t+.377)));
        p.set("chest",turn(-.077*lean-greet*.177,drift*wave(t+.107),.162*greet));
        p.set("neck",turn(.066*lean,-drift*.584*wave(t+.1)));
        p.set("head",turn(-.038*wave(t+.343)+.166*greet*wave(2*t),-.087*a*lean+.276*greet,.077*rock));
        p.set("scarf",turn(-.036-.462*a+.103*rock,.132*lean));
        for(const [side,sign] of [["L",1],["R",-1]]){
            p.set("front_upper."+side,turn(.241*wave(t-.189),-sign*(.324+.174*lean+.29*greet),sign*.398*rock));
            p.set("front_lower."+side,turn(.131*wave(t-.37),-sign*(.201*.5+.235*wave(t-.123))));
        }
        // Let the stroke develop behind the broad trunk. An early full
        // turn at the waist foreshortens the entire tail in a quarter view.
        const sweep=active?(d.eel?.67:.743):(d.eel?.845:.948);
        const lag=active?(d.eel?.092:.084):(d.eel?.112:.096);
        let end=0;
        for(let i=0;i<tail.length;i++){
            const taper=active?.294+i*(d.eel?.132:.171):.348+i*.174;
            const theta=sweep*a*wave(t-(i+1)*lag-.289)*Math.min(1,taper);
            p.orient(tail[i],turn(.124*wave(t-.105*i)*a,theta,-.087*lean));
            end=theta;
        }
        p.orient("fluke",turn(.073*lean,end+(active?.195:.312)*a*wave(t-.86)));
        return ground(p,height*(.091+.028*(active?wave(2*t):lean)+greet*.211));
    };
    const period=d.period;
    return [take("trail_idle",2.273*period,28,t=>frame(t,"idle")),take("trail_walk",.853*period,24,t=>frame(t,"walk")),
        take("trail_gallop",.468*period,24,t=>frame(t,"run")),take("greeting",1.434*period,32,t=>frame(t,"hello"))];
}
