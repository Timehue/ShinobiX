import { Euler, Quaternion, Vector3 } from "three";
import { footTrajectory } from "../lib/pet-character-motion.mjs";
import { leg, plant, poseJoints, take } from "./performance.mjs";
import { supportPlane } from "./grounding.mjs";

const wave=t=>Math.sin(2*Math.PI*t);
const turn=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x,y,z,"YXZ"));
const pair=[["L",1],["R",-1]];

// The fore and hind feet on one side form a tripod with the opposite
// middle foot. Crabs interleave a fourth pair between the middle
// and front feet. The claws move independently of both support groups.
export function skitter(pet,g){
    const {joints}=g,d=pet.design;
    const chains=[];
    for(const [side,sign] of pair){
        const order=d.crab?["rear","mid","outer","front"]:["rear","mid","front"];
        for(const [i,k] of order.entries()){
            const name=slot=>"leg_"+k+"_"+slot+"."+side;
            const chain=leg(joints,name("upper"),name("lower"),name("foot"),side,k==="front");
            const a=chain.a;
            // Project the true bind knee outwards, preserving its preferred
            // plane through the contact interval, including short crab legs.
            const axis=chain.origin.clone().sub(chain.hip).normalize();
            chain.pole.copy(a).addScaledVector(axis,-a.dot(axis)).normalize();
            chains.push({...chain,sign,i});
        }
    }
    const floor=supportPlane(g);
    const stride=Math.min(...chains.map(c=>c.length));
    function frame(u,mode){
        const t=u===1?0:u;
        const run=mode==="run",walk=mode==="walk";
        const action=mode==="greet"?wave(.5*t)**2:0;
        const p=poseJoints(joints);
        const pace=run?1:walk?.655:0;
        const pulse=wave((pace?2:1)*t-.135),sway=wave(t+.133);
        p.set("thorax",turn((.023+.027*pace)*pulse-.085*action,
            (.025+.043*pace)*sway,(.027+pace*.031)*sway));
        p.set("head",turn(-.027*pulse+.154*action*wave(2*t),-.034*sway+.209*action,-.052*sway-.117*action));
        p.set("abdomen",turn(-.069*pulse,.057*sway));
        p.set("scarf",turn(.059*pulse-.348*pace,.095*sway));
        for(const [side,sign] of pair){
            const clap=wave(t*(run?2:1)-.1);
            const flutter=(.072+.117*pace+.212*action)*clap;
            p.set("wing_high."+side,turn(.034*pulse,-sign*(.15*pace+flutter),-sign*(.224*pace+flutter)));
            p.set("wing_low."+side,turn(.073*clap,-sign*(.12*pace+flutter),-sign*flutter));
            p.set("antenna."+side,turn(.122*pace+.092*pulse,.047*sway,sign*(.12*action+.045*clap)));
            const waveClaw=action*Math.max(0,sign);
            p.set("claw_upper."+side,turn(.061*pulse+.12*pace-.309*waveClaw,
                -.115*sway+.081*sign,.076*clap-sign*(.154*pace+.281*action)+.206*waveClaw*wave(2*t)));
            p.set("claw_pincer."+side,turn(.118*pulse,.038*clap,sign*(.057*clap+.195*waveClaw)));
            p.set("thumb."+side,turn(.123*clap+.137*action*wave(3*t),0,.062*sign*pulse));
        }
        const targets=chains.map(c=>{
            const phase=t+(c.sign===1?0:.5)+(c.i%2?.5:0)-(run?.019:.075)*c.i;
            const step=footTrajectory(phase,stride*pace*(d.crab?.393:.53),
                stride*pace*(d.crab?.184:.217),run?.51:.673);
            const goal=c.origin.clone();
            goal.z+=step.z+(c.hip.z-c.origin.z)*pace*.273;
            goal.y+=step.y;
            goal.x+=c.sign*(.317*step.y-.073*pace*stride);
            return {c,goal,angle:turn(step.y/stride*(c.i-(d.crab?1.5:1))*.806,0,-c.sign*.472*step.y/stride)};
        });
        const shift=new Vector3(.043*pace*sway*stride,stride*((.014+.024*pace)*pulse-.046*pace),0);
        for(const {c,goal} of targets){
            const hip=p.world(c.upper).p;
            const reach=(.994*c.length)**2-(goal.x-hip.x-shift.x)**2-(goal.z-hip.z)**2;
            shift.y=Math.min(shift.y,goal.y+Math.sqrt(Math.max(0,reach))-hip.y);
        }
        p.set("root",turn(),shift);
        for(const {c,goal,angle} of targets){
            plant(p,c,goal,angle);
            if(p.world(c.foot).p.distanceTo(goal)>.002*stride)throw Error(pet.id+" step "+c.foot);
        }
        return floor(p);
    }
    const k=d.period;
    return [take("trail_idle",2.04*k,28,t=>frame(t,"idle")),take("trail_walk",.721*k,24,t=>frame(t,"walk")),
        take("trail_gallop",.416*k,24,t=>frame(t,"run")),take("greeting",1.432*k,32,t=>frame(t,"greet"))];
}
