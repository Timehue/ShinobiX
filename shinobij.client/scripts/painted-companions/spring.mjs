import { Euler, Quaternion, Vector3 } from "three";
import { footTrajectory } from "../lib/pet-character-motion.mjs";
import { limbs, plant, poseJoints, take } from "./performance.mjs";

const wave = t => Math.sin(t * 2 * Math.PI);
const turn = (x=0,y=0,z=0) => new Quaternion().setFromEuler(new Euler(x,y,z));

// Forefeet touch first, followed by the tucked hind feet. Once they drive
// back, carry the whole skeleton through the airborne part of the stride.
// A jerboa balances on the hind pair and folds both forearms in flight.
export function bounds(pet, geometry) {
    const {joints}=geometry;
    const upright=Boolean(pet.design.foreFloor), ears=pet.design.earMotion;
    const chains=limbs(joints).filter(c=>!upright || !c.front);
    const stride=Math.min(...chains.map(c=>c.hip.y-c.origin.y));
    function frame(phase,mode) {
        const t=phase===1?0:phase;
        const run=mode==="run", active=run || mode==="walk";
        const hello=mode==="greeting"?wave(t*.5)**2:0;
        const breath=wave(t-.17);
        const pose=poseJoints(joints);
        const duty=run?.295:.418, lead=upright?0:run?.249:.326;
        const push = duty+lead;
        const flight = active && t>push ? (t-push)/(1-push):0;
        const arc = 4*flight*(1-flight);
        const bob=active?wave(t-.19):breath;
        const fold=active?wave(t-.052)*(run?.175:.094):.016*breath;
        pose.set("pelvis",turn(fold,.013*bob,.023*bob));
        pose.set("spine",turn(-fold*1.45,.024*breath,-.018*bob));
        pose.set("chest",turn(-fold*.33-.105*hello));
        pose.set("neck",turn(.25*fold-.19*hello,.08*bob));
        pose.set("head",turn(.24*fold-.019*breath,.034*bob,.26*hello*wave(1.58*t)));
        for(const [sign,side] of [[1,"L"],[-1,"R"]]){
            const swing = active ? .34+.17*wave(t-.11-.033*sign)+.18*arc : .083*wave(t+.07*sign);
            pose.set("ear."+side,turn(-swing*ears+.26*hello,.015*sign,sign*(.063*breath-.18*hello)));
            if (upright) {
                pose.set("front_upper."+side,turn(-.21*(1-bob)-hello*.85,.15*sign,.09*sign));
                pose.set("front_lower."+side,turn(.24+.23*fold-.25*hello));
                pose.set("front_paw."+side,turn(.38-.65*hello,.18*bob));
            }
        }
        pose.set("tail_1",turn((pet.design.tailLift??.07)+.09*bob,.19+.08*bob,.12));
        pose.set("tail_2",turn(.083*wave(t-.19),.099*breath,.13*bob));
        pose.set("tail_3",turn(.099*wave(t-.29),.14*breath,.16*bob));
        pose.set("scarf",turn(active?-.083-.067*arc:.018,.051*breath,.031*bob));
        const targets=[];
        let floor=stride*(active?-.066-.049*fold-.032*bob:-.022+.013*breath);
        for(const chain of chains) {
            const delay = (chain.front ? 0 : lead) + (chain.side==="L"?0:chain.front?.046:.017);
            const target=chain.origin.clone();
            const step=active?footTrajectory(t-delay,stride*(run?.825:.46),stride*(run?.231:.15),duty):{y:0,z:0};
            if (active) target.z += (upright?.13:.58)*(chain.hip.z-target.z);
            target.z+=step.z;
            target.y+=step.y;
            if (!upright && chain.front) {
                // Reach out past the chest as the elbows fold so the
                // paired cuffs clear the upper forelegs on the way up.
                target.y+=stride*hello*.436;
                target.z+=stride*hello*(.533+.105*wave(2*t));
            }
            const toe=turn((target.y-chain.origin.y)/stride*(upright?.44:.93));
            const orient=chain.cannon?turn(-step.z/stride*1.31-.092*bob):toe;
            if (chain.cannon) target.sub(chain.cannon.clone().applyQuaternion(orient));
            const hip=pose.world(chain.upper).p;
            // The tibia is much longer than the femur. A folded leg
            // still needs enough distance from hip to heel to fit it.
            target.y = Math.min(target.y, hip.y - Math.abs(chain.l2-chain.l1) - .18*stride);
            const maxHeight=Math.sqrt(Math.max(0,(chain.length*.997)**2-(target.z-hip.z)**2-(target.x-hip.x)**2));
            floor=Math.min(floor,target.y+maxHeight-hip.y);
            targets.push({chain,orient,toe,target});
        }
        const up=stride*arc*(run?upright?.4:.326:.139);
        pose.set("root",turn(),new Vector3(0,floor+up,0));
        for(const {chain,target,orient,toe} of targets) {
            target.y+=up;
            plant(pose,chain,target,orient);
            if (chain.paw) pose.orient(chain.paw,toe);
            if(pose.world(chain.foot).p.distanceTo(target)>.001*stride) throw Error([pet.id,mode,phase,chain.foot,chain.l1,chain.l2,pose.world(chain.upper).p.distanceTo(target),floor,target.toArray()].join(" "));
        }
        return pose.frame;
    }
    return [take("trail_idle",2.2,28,t=>frame(t,"idle")),
        take("trail_walk",upright?.67:.79,24,t=>frame(t,"walk")),
        take("trail_gallop",upright?.377:.441,24,t=>frame(t,"run")),
        take("greeting",1.59,32,t=>frame(t,"greeting"))];
}
