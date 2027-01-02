import { Euler, Quaternion, Vector3 } from "three";
import { footTrajectory } from "../lib/pet-character-motion.mjs";
import { limbs, poseJoints, plant, take } from "./performance.mjs";

const turn = (x=0,y=0,z=0) => new Quaternion().setFromEuler(new Euler(x,y,z));
const wave = t => Math.sin(t*2*Math.PI);

// A travelling lateral wave passes into the tail. Outside hands swing out
// while the inside shoulder comes forward. Sight remains near the heading.
export function scuttle(pet,{joints}) {
    const d=pet.design;
    const chains=limbs(joints);
    const stride=Math.min(...chains.map(c=>c.length));
    const period=d.gill?1.08:d.barbs?1:d.pad?.937:.79;
    for(const c of chains)c.pole.set(c.side==="L"?.679:-.679,.046,c.front?-.8:.93).normalize();
    function frame(time,gait) {
        const pose=poseJoints(joints);
        const t=time===1?0:time;
        const moving=gait==="walk"||gait==="gallop", fast=gait==="gallop";
        const greet=gait==="greeting"?wave(t*.5)**2:0;
        const sway=wave(t+.13);
        const nod=moving?wave(t*2-.17):wave(t+.06);
        const body=moving?fast?.162:.093:.019;
        pose.set("pelvis",turn(-.021*nod,body*sway,.046*sway));
        pose.set("spine",turn(.033*nod,-body*sway*1.79,-.047*sway));
        pose.set("chest",turn((fast?.078:.024)*nod-.095*greet,-body*.41*sway,-.033*sway));
        pose.set("neck",turn(-.041*nod-.15*greet,body*sway*.852));
        pose.set("head",turn((fast?.026:.041)*wave(2*t-.36)+.148*greet*wave(3*t),
            .049*sway+.223*greet,.021*sway+.193*greet*wave(1.5*t)));
        pose.set("scarf",turn((fast?-.139:moving?-.075:-.018)-.027*nod,.043*sway));
        for(const [side,k] of [["L",1],["R",-1]]) {
            pose.set("gills."+side,turn(.037*nod+.073*greet,-k*(.07+.061*sway+.284*greet),k*.054*nod));
        }
        for(let i=1;i<=5;i++){
            const yaw=(.081+body*.69)*wave(t-i*.154+.376);
            const tilt=(fast?.041:.022)*wave(2*t-.161*i);
            pose.set("tail_"+i,turn(tilt+(i===1?.027:0),yaw-(i===1?.166:0),.066*wave(t-i*.2)));
        }
        const targets=chains.map(chain=>{
            const sign=chain.side==="L"?1:-1;
            const phase=t+(sign<0?.5:0)+(chain.front?0:fast?.484:.337);
            const step=footTrajectory(phase,moving?stride*(fast?.688:.48):0,
                moving?stride*(fast?.267:.16):0,fast?.438:.64);
            const goal=chain.origin.clone();
            goal.y+=step.y;
            if(moving) goal.z+=(chain.hip.z-goal.z)*(fast?.695:.485);
            goal.z+=step.z;
            goal.x+=sign*step.y*.41;
            if(!chain.front)goal.z+=(moving?.09:.327)*(chain.hip.z-chain.origin.z);
            const toe=step.y/stride*.77;
            return {chain,goal,angle:turn(toe,sign*(chain.front?.128:.296))};
        });
        let floor=stride*(moving?(fast?-.146+.066*nod:-.116+.027*nod):-.108+.019*nod+.042*greet);
        for(const {chain,goal} of targets){
            const hip=pose.world(chain.upper).p;
            const reach=(chain.length*.997)**2-(goal.x-hip.x)**2-(goal.z-hip.z)**2;
            floor=Math.min(floor,goal.y+Math.sqrt(Math.max(0,reach))-hip.y);
        }
        pose.set("root",turn(),new Vector3(0,floor,0));
        for(const {chain,goal,angle} of targets) {
            plant(pose,chain,goal,angle);
            if(pose.world(chain.foot).p.distanceTo(goal)>.001*stride)throw Error(pet.id+" step "+chain.foot);
        }
        return pose.frame;
    }
    return [take("trail_idle",2.06,28,t=>frame(t,"idle")), take("trail_walk",.79*period,24,t=>frame(t,"walk")),
        take("trail_gallop",.448*period,24,t=>frame(t,"gallop")),take("greeting",1.66*period,32,t=>frame(t,"greeting"))];
}
