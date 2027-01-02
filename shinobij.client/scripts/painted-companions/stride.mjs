import { Euler, Quaternion, Vector3 } from "three";
import { footTrajectory } from "../lib/pet-character-motion.mjs";
import { limbs, poseJoints, plant, take } from "./performance.mjs";

const turn = (x=0,y=0,z=0) => new Quaternion().setFromEuler(new Euler(x,y,z));
const wave = t => Math.sin(t*2*Math.PI);

// Tortoises shift one shoulder at a time. With a short reach and a broad
// stance their elbows open outwards as well as backwards. The knee poles
// stay on the outside of the shell throughout a change of lead.
export function amble(pet, { joints }) {
    const d=pet.design;
    const chains=limbs(joints);
    const stride=Math.min(...chains.map(c=>c.length));
    const period=d.sprout?.92:d.pine?1.24:1;
    for(const c of chains)c.pole.set(c.side==="L"?.87:-.87,0,c.front?-.51:.51).normalize();
    function frame(time,gait) {
        const pose=poseJoints(joints);
        const t=time===1?0:time;
        const moving=gait==="walk"||gait==="gallop", fast=gait==="gallop";
        const greet=gait==="greeting"?wave(t*.5)**2:0;
        const roll=moving?wave(t+.12):wave(t-.1);
        const nod=moving?wave(t*2-.16):wave(t+.3);
        // Shift the heavy shell onto the supporting diagonal while the
        // free feet sweep outwards. Plant targets remain in world space.
        const transfer=pet.trim && moving;
        const rock=transfer?(fast?.087:.061):moving?(fast?.043:.028):.008;
        pose.set("pelvis",turn(-.31*rock*nod,rock*1.4*roll,rock*roll));
        pose.set("spine",turn(.5*rock*nod,-rock*1.1*roll,-.32*rock*roll));
        pose.set("chest",turn(.29*rock*nod,-rock*1.36*roll,-.56*rock*roll));
        pose.set("neck",turn(-(.024+rock*.82)*nod-.175*greet, .048*roll));
        pose.set("head",turn((fast?.084:.04)*wave(2*t-.3)+.134*greet*wave(2*t),.071*roll+.165*greet,
            -.89*rock*roll-.156*greet));
        pose.set("scarf",turn((moving?-.23:0)-.054*nod, .07*roll));
        pose.set("crest",turn(.104*nod+.196*greet,.061*roll));
        for(const [side,sign] of [["L",1],["R",-1]]) {
            const lift=(fast?.18:moving?.06:.019)*(.9+.71*nod)+greet*.41;
            pose.set("wing_upper."+side,turn(lift*.45,-sign*lift,sign*.22*lift));
        }
        for(let i=1;i<=3;i++)pose.set("tail_"+i,turn(.064*wave(t-.13*i)+greet*.116,
            (rock+.06)*wave(t-.12*i)));
        const targets=chains.map(chain=>{
            const sign=chain.side==="L"?1:-1;
            const phase=t+(sign<0?.5:0)+(chain.front?0:fast?.456:.28);
            const step=footTrajectory(phase,moving?stride*(transfer?(fast?.64:.46):(fast?.548:.392)):0,
                moving?stride*(transfer?(fast?.254:.169):(fast?.202:.133)):0,fast?.53:.72);
            const goal=chain.origin.clone();
            goal.y+=step.y;
            if(moving) goal.z+=(chain.hip.z-goal.z)*(fast?.5:.21);
            goal.z+=step.z;
            goal.x+=sign*step.y*.43;
            const toe=step.y/stride*.613;
            return {chain,goal,angle:turn(toe,sign*.118)};
        });
        let floor=stride*(moving?(fast?-.04+.058*nod:-.024+.034*nod):-.011+.012*nod+.039*greet);
        for(const {chain,goal} of targets){
            const hip=pose.world(chain.upper).p;
            const reach=(chain.length*.995)**2-(goal.x-hip.x)**2-(goal.z-hip.z)**2;
            floor=Math.min(floor,goal.y+Math.sqrt(Math.max(0,reach))-hip.y);
        }
        pose.set("root",turn(),new Vector3(0,floor,0));
        for(const {chain,goal,angle} of targets) {
            plant(pose,chain,goal,angle);
            if(pose.world(chain.foot).p.distanceTo(goal)>.001*stride)throw Error(pet.id+" step "+chain.foot);
        }
        return pose.frame;
    }
    return [take("trail_idle",2.64,28,t=>frame(t,"idle")), take("trail_walk",1.214*period,24,t=>frame(t,"walk")),
        take("trail_gallop",.703*period,24,t=>frame(t,"gallop")),take("greeting",1.918*period,32,t=>frame(t,"greeting"))];
}
