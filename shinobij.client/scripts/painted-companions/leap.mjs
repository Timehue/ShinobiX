import { Euler, Quaternion, Vector3 } from "three";
import { footTrajectory } from "../lib/pet-character-motion.mjs";
import { limbs, poseJoints, plant, take } from "./performance.mjs";
import { smooth } from "./sculpt.mjs";

const turn=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x,y,z));
const wave=t=>Math.sin(t*2*Math.PI);

// Compress at landing, drive from the rear and recover the feet in
// midair. The leading hands make contact just before the folded heels.
export function leap(pet,{joints}){
    const chains=limbs(joints);
    for(const c of chains)c.pole.set(c.side==="L"?.56:-.56,c.front?0:-.16,c.front?-.88:.98).normalize();
    const stride=Math.min(...chains.map(c=>c.length));
    const lean=pet.id==="standard-8";
    function frame(phase,mode) {
        const t=phase===1?0:phase;
        const run=mode==="run",move=run||mode==="walk",hello=mode==="greet"?wave(t*.5)**2:0;
        const pose=poseJoints(joints);
        const contact=run?.35:.532,plantAt=.118;
        const flight=move?Math.max(0,(t-contact-plantAt)/(1-contact-plantAt)):0;
        const up=move?4*flight*(1-flight):0;
        const drive=up*smooth((.85-flight)/.6);
        const press=move?wave(t-.028):0;
        const breathe=wave(t+.216);
        const fold=move?press*(run?.131:.072):.013*breathe;
        pose.set("pelvis",turn(fold,.026*breathe,.013*breathe));
        pose.set("spine",turn(-fold*1.34,.021*wave(t+.27)));
        pose.set("chest",turn(-fold*.57-.081*hello));
        pose.set("neck",turn(fold*.44-.217*hello,.058*breathe));
        pose.set("head",turn(-.033*breathe+.063*press+.133*hello*wave(t*3),.023*breathe,.126*hello*wave(1.5*t)));
        pose.set("scarf",turn(move?-.095-.124*up:-.024-.057*hello,.043*breathe));
        const targets=[];
        let floor=stride*(move?-.053-.049*press+.119*up:-.016+.012*breathe+.024*hello);
        for(const c of chains){
            const cycle=t-(c.front?0:plantAt);
            const step=footTrajectory(cycle,move?stride*(run?.61:.327):0,move?stride*(run?.192:.121):0,contact);
            const goal=c.origin.clone();
            goal.y+=step.y;goal.z+=step.z;
            if(!c.front&&move){
                goal.z+=stride*(.125-drive*(run?.823:.439));
                goal.y-=stride*drive*(run?.287:.081);
            }
            if(c.front&&move)goal.z+=stride*.092;
            if(hello&&c.front&&c.side==="L"){
                goal.y+=stride*hello*(.341+.083*breathe);
                goal.z+=stride*hello*.227;
            }
            const pitch=turn(step.y/stride*(c.front?.617:.461)+(c.front?0:drive*(run?.248:.04)));
            const tarsus=c.cannon?turn(.074*step.y/stride+.078*press+drive*.844):pitch;
            if(c.cannon)goal.sub(c.cannon.clone().applyQuaternion(tarsus));
            const hip=pose.world(c.upper).p;
            if(c.cannon&&drive>0){
                const spare=(.965*c.length)**2-(goal.x-hip.x)**2-(hip.y-goal.y+stride*.09)**2;
                goal.z=Math.max(goal.z,hip.z-Math.sqrt(Math.max(0,spare)));
            }
            const across=(goal.x-hip.x)**2+(goal.z-hip.z)**2;
            const reach=Math.sqrt(Math.max(0,(.998*c.length)**2-across));
            floor=Math.min(floor,goal.y+reach-hip.y);
            targets.push({c,goal,pitch,tarsus});
        }
        const air=stride*up*(run?lean?.576:.467:lean?.239:.148);
        pose.set("root",turn(),new Vector3(0,floor+air,0));
        for(const {c,goal,pitch,tarsus} of targets) {
            goal.y+=air;
            const hip=pose.world(c.upper).p;
            const min=Math.abs(c.l2-c.l1)+.024*stride;
            if(hip.distanceTo(goal)<min&&c.cannon)goal.z=hip.z-Math.sqrt(Math.max(0,min**2-(hip.y-goal.y)**2-(hip.x-goal.x)**2));
            plant(pose,c,goal,tarsus);
            if(c.cannon)pose.orient(c.paw,pitch);
            if(pose.world(c.foot).p.distanceTo(goal)>.001*stride)throw Error([pet.id,mode,t,c.foot,hip.distanceTo(goal),c.l1,c.l2]);
        }
        return pose.frame;
    }
    return [take("trail_idle",2.36,28,t=>frame(t,"idle")),take("trail_walk",lean?.683:.829,24,t=>frame(t,"walk")),
        take("trail_gallop",lean?.407:.493,24,t=>frame(t,"run")),take("greeting",1.83,32,t=>frame(t,"greet"))];
}
