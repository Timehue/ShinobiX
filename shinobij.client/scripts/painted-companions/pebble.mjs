import { Euler, Quaternion } from "three";
import { curvedSkin } from "./curved-skin.mjs";
import { browClasp, tideBracer } from "./ironwork.mjs";
import { smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The cheeks and eyes are on the broad anterior face of the carapace.
// Its lower rim carries the roots of the four walking pairs.
export function shield(s) {
    s.joint("thorax","root",300,501);
    s.joint("head","thorax",302,482);
    s.joint("scarf","head",269,439,-169);
    const profile=[[287,296,3,4],[297,295,48,66],[316,294,84,103],[338,292,107,133],
        [367,292,131,165],[391,294,148,192],[405,294,157,203],[421,295,164,208],
        [442,298,168,210],[459,299,173,212],[471,300,166,206],[483,300,164,203],
        [507,300,161,201],[529,300,156,199],[536,300,169,213],[552,299,172,211],
        [585,296,158,191],[612,292,137,165],[632,290,112,137],[641,290,107,128],
        [660,287,77,92],[675,287,35,54],[682,287,2,5]];
    s.sweep("skull",profile.map(([y,z,r,w])=>[z-r,y,z+r,y,w]),[[0,"head"],[15,"head"],[21,"thorax"]],{
        chart:"skull",sides:72,steps:4,distanceSteps:2,
        shape:p=>{
            const x=Math.abs(p.d);
            const eye=((x-77)/41)**2+((p.y-485)/36)**2;
            p.z+=smooth(p.c)*(17*Math.exp(-eye)-5*Math.exp(-eye*.397));
            p.y-=smooth((p.y-375)/38)*smooth((515-p.y)/39)*(x*.108-7)*p.c;
        },
        map:(p,rear)=>{
            if(rear)return s.wild("saffron shell",.056+.886*Math.acos(p.c)/Math.PI,.049+.041*p.t);
            const x=313-Math.min(234,294*Math.acos(p.c));
            return s.wild("en face",x/627,(327+(p.y-484)*1.45)/627);
        },
        blend:p=>Math.max(smooth((.578-p.c)/.311),smooth((6.064-p.t)/2.817),smooth((p.t-16)/3)),
    });
    const ring=(h,r,w)=>[298-r,h,298+r,h,w];
    s.sweep("headband",[ring(373,128,161),ring(378,156,194),ring(386,173,211),
        ring(396,176,217),ring(405,171,216),ring(415,173,217),ring(421,181,222),
        ring(442,184,226),ring(452,182,224),ring(458,168,215),ring(463,144,191)],"head",{
        sides:76,steps:3,distanceSteps:2,
        shape:p=>{
            const tip=smooth(p.c)*smooth(p.t/9);
            p.y+=tip*(18-34*smooth(Math.abs(p.d)/138))+6*p.s+5*Math.cos(.61*p.t+2*p.a);
            p.z+=tip*8;
        },map:p=>s.wild("azure silk",.517+.412*p.s,.041+.09*p.t),
    });
    browClasp(s,{z:298,y:418,f:1,depth:185,width:45,height:22,drop:9,slope:.183,bend:.0022,seat:16},
        {iron:"indigo",rim:"gilt",crest:"cloud crest"});
    // Contour the cloth below the eye sockets and fold the hem under
    // the chin. The breath socket is on row five at the raised seam.
    s.sweep("face wrap",[ring(543,141,185),ring(537,176,209),ring(542,182,221),
        ring(551,187,224),ring(564,184,218),ring(579,191,221),
        ring(597,184,219),ring(613,169,204),ring(626,151,181),
        ring(643,125,147),ring(646,94,123)],[[0,"head"],[6,"head"],[10,"thorax"]],{
        sides:72,steps:3,distanceSteps:2,
        shape:p=>{
            const bridge=smooth(p.c)*Math.exp(-((p.d/52)**2));
            p.y+=19*p.c-11+6*p.s-23*bridge*(1-p.t/10)-23*(1-p.c*p.c);
            p.z+=9*bridge-5*Math.cos(p.t*1.12+p.a*3);
        },map:p=>s.wild("blue fold",.514+.412*p.s,.059+.087*p.t),
    });
    // A short wrapped hilt emerges from a scabbard on the rear of
    // the shell. All fittings share the shell's head pivot.
    const mount=(t,r)=>[-142+309*t,634-484*t,113+26*t,r];
    const blade=(name,path,key)=>{
        const {rows,shape}=curvedSkin(path,[0,0,1]);
        s.sweep(name,rows,"head",{
            sides:20,steps:3,shape,map:p=>s.wild(key,.528+.402*p.c,.066+.85*p.t/(path.length-1)),
        });
    };
    blade("scabbard",[mount(-.015,2),mount(.034,28),mount(.461,26),mount(.697,29)],"indigo");
    for (const t of [.069,.328,.454,.623]) {
        blade("binding",[mount(t-.023,17),mount(t-.013,32),mount(t+.018,32),mount(t+.027,19)],
            t>.3&&t<.5?"wave scroll":"gilt");
    }
    blade("guard",[mount(.657,21),mount(.669,48),mount(.688,57),mount(.706,47),mount(.711,17)],"gilt");
    blade("handle",[mount(.691,17),mount(.716,22),mount(.976,21),mount(1,18)],"espresso");
    for (const i of [0,1,2,3]) {
        const t=.734+.067*i;
        blade("wire",[mount(t-.01,19),mount(t,24),mount(t+.019,23),mount(t+.022,19)],"gold");
    }
    blade("pommel",[mount(.969,19),mount(.973,25),mount(1,23),mount(1.009,1)],"gilt");
    const tie=(z,y,w)=>[z,y,w,.81*w,-201];
    s.sweep("bow",sweepPath([tie(242,429,12),tie(269,427,35),tie(286,432,33),tie(304,438,11)]),
        "head",{sides:24,steps:3,map:p=>s.wild("azure silk",.515+.414*p.c,.129+.237*p.t)});
    for(const up of [true,false]) {
        const end=(t,w)=>[279-(up?201:231)*t,432+Math.sin(4.2*t)*(up?-52:34)+(up?-48:78)*t,w,.572*w,-201-37*t];
        s.sweep("ribbon",sweepPath([end(0,19),end(.32,31),end(.576,38),end(.842,21),end(1,.52)]),
            [[0,"head"],[1.437,"scarf"]],{sides:18,steps:4,map:p=>s.wild("azure silk",.924-.208*p.t,.491+.431*p.c)});
    }
}

export function pincers(s,side,sign){
    const arm="claw_upper."+side,claw="claw_pincer."+side,thumb="thumb."+side;
    const joint=(name,parent,[x,y,z])=>s.joint(name,parent,z,y,x*sign);
    const elbow=[[115,509,276,22],[165,487,285,37],[212,455,294,39],[237,428,313,33],
        [247,414,331,29],[258,409,333,38],[274,384,346,39],[286,357,357,33],
        [298,312,362,28],[300,299,365,32],[297,281,364,21]];
    const outer=[[291,324,364,19],[298,294,369,44],[283,248,372,61],[253,205,389,61],
        [213,171,405,51],[172,145,426,38],[131,134,441,19],[102,134,460,9],[83,145,471,.91]];
    const inner=[[311,294,354,17],[285,285,394,35],[245,277,407,37],[197,264,428,33],
        [161,243,440,24],[138,217,464,12],[124,189,476,1]];
    joint(arm,"thorax",elbow[1]);
    // The long chelae close forward at the strike. Mirror the two hinge
    // axes so the pincers clear one another through the follow-through.
    s.joints.get(arm).socketRotation = new Quaternion().setFromEuler(
        new Euler(-.6,.7*sign,.1*sign,"YXZ"));
    joint(claw,arm,elbow[9]);
    joint(thumb,claw,inner[1]);
    function chitin(name,path,bones,map) {
        const {rows,shape}=curvedSkin(path.map(([x,y,z,r])=>[x*sign,y,z,r]),[0,0,1]);
        s.sweep(name,rows,bones,{sides:36,steps:4,shape,map});
        if(name==="cheliped")tideBracer(s,rows,bones,shape,6.633,1.851);
    }
    chitin("cheliped",elbow,[[0,"thorax"],[2,arm],[7.61,arm],[9.64,claw]],
        p=>s.wild("saffron shell",.529+.364*p.c,.048+.089*p.t));
    chitin("pincer",outer,claw,p=>{
        const t=p.t/8;
        return s.wild("sun claw",.473+.377*p.s,.941-.87*t);
    });
    chitin("thumb",inner,[[0,claw],[1.43,thumb]],
        p=>s.wild("sun claw",.493+.426*p.c,.956-.143*p.t));
    // Smooth, nested ridges for the bright front plates of the pincer.
    const palm=outer.slice(0,4).map(([x,y,z,r],i)=>[x-17*i,y+14*i,z+r*.54,r*(i===3?.057:.818)]);
    chitin("palm ridge",palm,claw,p=>s.wild("saffron shell",.472+.366*p.c,.083+.273*p.t));
}

export function walkingLeg(s,upper,links,bones,foot,toe) {
    const chitin=path=>curvedSkin(path.map(([z,y,r,,x])=>[x,y,z,r]),[0,0,1]);
    const shaft=chitin(links);
    s.sweep(upper,shaft.rows,bones,{
        sides:22,steps:3,shape:shaft.shape,
        map:p=>s.wild("saffron shell",.474+.388*p.c,.051+.059*p.t),
    });
    const tip=chitin([toe(-.21,.276),toe(.026,.691),toe(.18,.752),toe(.375,.672),
        toe(.536,.552),toe(.758,.363),toe(.946,.115),toe(1,.013)]);
    s.sweep("spike",tip.rows,foot,{
        sides:18,steps:3,shape:p=>{
            tip.shape(p);
            p.d+=Math.sign(p.d)*18*Math.sin(p.t*Math.PI/7);
        },
        map:p=>s.wild("sun claw",.514+.381*p.c,.943-.131*p.t),
    });
}
