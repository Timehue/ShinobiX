import { Euler, Quaternion, Vector3 } from "three";
import { footTrajectory } from "../lib/pet-character-motion.mjs";
import { poseJoints, limbs, plant, take } from "./performance.mjs";
import { mix } from "./sculpt.mjs";
import { supportPlane } from "./grounding.mjs";

const wave=t=>Math.sin(2*Math.PI*t);
const turn=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x,y,z,"ZXY"));
const rests=[["L",1,0],["R",-1,.5]];

function counterbalance(p,d,time,mode,lift){
    const run=mode==="run";
    const walk=mode==="walk";
    const pace=run?1:walk?.63:.081;
    const sway=wave(time);
    const beat=wave(2*time+.119);
    const twist=wave(time+.214);
    const lean=run?.16:walk?.047:0;
    const balance=d.upright?1:.63;
    p.set("pelvis",turn(.037*beat*pace,.172*balance*pace*twist,.041*sway*pace));
    p.set("spine",turn(lean+.037*pace*beat+.045*sway,-.249*balance*pace*twist,-.081*sway*pace));
    p.set("chest",turn(lean*.561-.068*lift,-.163*balance*pace*twist,.072*sway*pace));
    p.set("neck",turn(-lean+.059*beat-.168*lift,.136*pace*twist));
    p.set("head",turn((d.upright?-.149:0)-lean*.573-.036*wave(2*time-.052)+.171*lift*wave(2*time),
        (run?.051:walk?.086:.142)*twist+.237*lift,.117*lift*beat-.053*sway));
    p.set("scarf",turn(-.378*pace-.12-.169*beat,.183*twist,.083*sway));
    for(const [side,sign,offset] of rests){
        const arm=wave(time+offset-.136);
        const hi=sign===1?lift:0;
        const guard=d.upright&&!walk&&!run?(1-hi)*(d.stone?.612:d.treant?.456:.221):0;
        p.set("front_upper."+side,turn(arm*pace*(d.upright?.669:.312)-.944*hi-guard*(sign===1?.412:.097),
            -.1*sign*twist,sign*(.076+.162*pace+.452*hi)));
        const flex=d.treant?.337:d.upright?.514:.819;
        p.set("front_lower."+side,turn((d.upright?-flex:-.103)*pace+.087*arm-(d.upright?1.245*flex:1.182)*hi-guard*(sign===1?.777:.38),
            -.113*twist,sign*(.163*pace+hi*.249*wave(3*time))));
        p.set("front_paw."+side,turn(.159*sway,.232*hi*wave(time*3),.091*twist));
        const wing=pace*(.231+.207*wave(time-.081))+.433*lift;
        p.set("wing_upper."+side,turn(.19*wing,-sign*wing,-sign*.45*wing));
        p.set("wing_mid."+side,turn(-.241*wing,-sign*.325*wing,-sign*.464*wing));
        p.set("wing_tip."+side,turn(.167*wing,sign*.331*wing,sign*.22*wing));
        p.set("ear."+side,turn(.173*pace+.122*wave(2*time+offset),0,sign*.124*lift));
    }
    for(let i=1;i<=3;i++){
        const w=wave(time-.164*i);
        p.set("tail_"+i,turn((i===1?.184*pace:0)+w*.037,.106*w+.056*twist,(lift+.364)*.129*w));
    }
}

// Use a common two-foot contact pass for the upright runs. The free leg
// clears early. The stance leg rolls over the toes before it lifts off.
export function stalk(pet,g){
    const d=pet.design;
    const legs=limbs(g.joints).filter(c=>!c.front);
    if(d.upright)for(const leg of legs)leg.pole.x=leg.side==="L"?.392:-.392;
    const stride=Math.min(...legs.map(c=>c.length+(c.cannon?.length()??0)));
    // A long cannon already brings the heel high under the body. Leave
    // room for the thigh between it and the hip on the recovery step.
    const winged=d.dragon&&!d.massive;
    const balance=supportPlane(g);
    const frame=(t0,mode)=>{
        const t=t0===1?0:t0;
        const salute=mode==="greet"?wave(t*.5)**2:0;
        const run=mode==="run",walk=mode==="walk";
        const pace=run?1:walk?.591:0;
        const p=poseJoints(g.joints);
        counterbalance(p,d,t,mode,salute);
        const targets=legs.map(c=>{
            const phase=t+(c.side==="L"?0:.5);
            const clearance=winged?(run?.211:.201):d.upright?(run?.21:.209):run?.366:.327;
            const step=footTrajectory(phase,stride*pace*(winged?.701:.787),stride*pace*clearance,run?.359:.606);
            const heel=c.origin.clone();
            heel.z=mix(c.origin.z,c.hip.z,(winged?(run?.493:.42):run?.91:.75)*pace)+step.z;
            if(d.upright) {
                heel.z+=(1-pace)*stride*(c.side==="L"?.183:-.133);
                heel.x+=stride*(c.side==="L"?1:-1)*(.11-.163*pace);
            }
            heel.y+=step.y;
            const toe=turn(step.y/stride*(.982+.263*wave(phase)),d.upright?(c.side==="L"?1:-1)*(.15-.098*pace):0);
            if(!c.cannon)return {c,heel,toe};
            const roll=turn(-.712*step.z/stride-(winged?1.264:.572)*step.y/stride);
            heel.sub(c.cannon.clone().applyQuaternion(roll));
            return {c,heel,toe,roll};
        });
        const sink=winged?(run?-.033:walk?-.021:-.017):d.upright?(run?.037:walk?.011:-.016):(run?-.153:walk?-.084:-.042);
        let drop=stride*(sink+(.009+.038*pace)*wave(2*t-.107)-.069*salute);
        const shift=new Vector3(.046*stride*pace*wave(t+.062),0,0);
        for(const {c,heel} of targets){
            const hip=p.world(c.upper).p.clone().add(shift);
            const vertical=Math.sqrt(Math.max(0,(c.length*.993)**2-(heel.x-hip.x)**2-(heel.z-hip.z)**2));
            drop=Math.min(drop,heel.y+vertical-hip.y);
        }
        shift.y=drop;
        p.set("root",turn(),shift);
        for(const {c,heel,toe,roll} of targets){
            plant(p,c,heel,roll??toe);
            if(roll)p.orient(c.paw,toe);
            if(p.world(c.foot).p.distanceTo(heel)>.005*stride)throw Error(pet.id+" cannot reach "+c.foot);
        }
        const half=(t*2)%1;
        const air=run&&half>.718?stride*.057*Math.sin(Math.PI*(half-.718)/.282)**2:0;
        return balance(p,air);
    };
    const k=d.period;
    return [take("trail_idle",2.37*k,28,t=>frame(t,"idle")),take("trail_walk",.919*k,24,t=>frame(t,"walk")),
        take("trail_gallop",.554*k,24,t=>frame(t,"run")),take("greeting",1.556*k,32,t=>frame(t,"greet"))];
}
