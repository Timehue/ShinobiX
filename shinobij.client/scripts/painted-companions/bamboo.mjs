import { Euler, Quaternion, Vector3 } from "three";
import { footTrajectory } from "../lib/pet-character-motion.mjs";
import { clasp } from "./ironwork.mjs";
import { guard } from "./companion-silk.mjs";
import { carriedSword } from "./meadow.mjs";
import { bind, interpolate, mix, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { limbs, poseJoints, plant, take } from "./performance.mjs";
import { curvedSkin } from "./curved-skin.mjs";
import { supportPlane } from "./grounding.mjs";

const sides = [["L",1],["R",-1]];
export const bamboo = [
    {
        id:"standard-20", monkey:true,
        hip:[288,547,73], shoulder:[513,548,89],
        knee:[366,682], ankle:[236,783], elbow:[465,672], wrist:[598,786],
        brow:[680,458],
        ground:841, frame:[0,0,978,0,887], width:1774,
        back:[[193,536,23],[249,539,74],[283,535,89],[340,552,91],[393,557,82],
            [452,549,93],[511,537,107],[563,509,89],[606,469,74],[651,456,64]],
    },
    {
        id:"rare-20", ape:true,
        hip:[194,494,111], shoulder:[499,339,182],
        knee:[274,637], ankle:[126,764], elbow:[426,496], wrist:[571,731],
        brow:[692,243],
        ground:843, frame:[0,0,997,0,887], width:1774,
        back:[[51,474,43],[95,475,117],[164,477,149],[230,455,153],[292,403,143],[363,362,162],
            [438,331,176],[501,310,162],[578,274,132],[647,267,103],[692,275,78]],
    },
].map(d=>({...study(d),origin:[(d.hip[0]+d.shoulder[0])/2,d.ground],charts:{skull:[682,486]}}));

function face(s,d) {
    const f=d.ape?1.716:1.093;
    const [x,y]=d.brow;
    const pelt=d.ape?"walnut":"cinnamon";
    const plane=d.ape?[[-95,59],[-38,139],[0,188],[27,222],[49,262],[66,295],[89,331]]:
        [[-95,41],[-41,133],[0,198],[31,238],[58,282],[89,325]];
    s.joint("head","neck",x-52*f,y+13*f);
    const rings=[[-95,-36,5,6],[-91,-36,38,39],[-80,-33,62,71],[-60,-26,84,93],
        [-37,-15,95,101],[-22,-14,101,108],[-12,-10,101,106],[2,-6,98,103],
        [14,-3,97,97],[26,1,101,93],[36,6,102,86],[47,12,98,77],[59,15,89,68],
        [69,17,78,54],[79,19,62,41],[85,20,41,23],[89,21,4,6]];
    const heights=rings.map(([h],i)=>[i,h]);
    s.sweep("skull",rings.map(([b,z,r,w])=>[x+f*(z-r),y+f*b,x+f*(z+r+2),y+f*b,f*w]),"head",{
        chart:"skull",sides:68,steps:4,distanceSteps:2,
        shape:p=>{
            const a=Math.abs(p.d)/f,b=(p.y-y)/f;
            const socket=Math.exp(-((a-41)**2/381+b*b/226));
            const muzzle=Math.exp(-(a*a/2301+(b-46)**2/1242));
            const nose=Math.exp(-(a*a/294+(b-34)**2/123));
            const brow=Math.exp(-((a-42)**2/1287+(b+19)**2/73));
            p.z+=smooth(p.c)*f*(18*muzzle+6*nose-4*socket+5*brow);
            p.z+=f*(1-p.c)*51*smooth((p.c-.11)/.68)*smooth((b+52)/34)*smooth((94-b)/38);
            if(d.ape) p.y+=f*(10*smooth((b+24)/100)-5);
        },
        map(p,back){
            const h=interpolate(heights,p.t);
            if(back)return s.wild(pelt,.522+.407*p.c,.086+.051*p.t);
            // Keep the whole cheek clear of the ear on the face painting.
            // The outer ear has its own recessed bowl and separate UVs.
            const u=(d.ape?184:188)-Math.min(120-53*smooth((h-53)/38),
                Math.acos(p.c)*(d.ape?112:119));
            const v=interpolate(plane,h)+.061*Math.abs(p.d)/f;
            return s.wild("en face",u/362,v/362);
        },
        blend:p=>Math.max(smooth((.621-p.c)/.248),smooth((3.91-p.t)/2.154),smooth((p.t-14.16)/1.537)),
    });
    for (const [side,sign] of sides) {
        const ex=x-14*f,ey=y+(d.ape?7:4)*f;
        const w=d.ape?42:48;
        const depth=(d.ape?132:132)*f*sign;
        s.joint("ear."+side,"head",ex,ey,depth*.731);
        const row=(t,width)=>[ex+f*w*t,ey-width*w*f,ex+f*w*t,ey+width*w*f,1.067*width*w*f,depth,t];
        s.sweep("auricle",[row(-.6,.07),row(-.48,.61),row(-.26,.91),row(.02,1),
            row(.25,.94),row(.39,.783),row(.31,.643),row(.12,.51),row(.14,.29),row(.18,.02)],
            [[0,"head"],[3,"ear."+side]],{
                sides:28,steps:3,shape:p=>{
                    const a=p.d-depth;
                    p.z-=sign*a*.44;
                    p.d=depth+a*.913+sign*w*f*p.other[0]*.35;
                },
                map:p=>{
                    const du=(p.d-depth)*sign/(f*w);
                    const dv=(p.y-ey)/(f*w);
                    const cx=d.ape?101:95,cy=d.ape?188:183;
                    return s.wild("profile",(cx-36*du)/362,(cy+43*dv)/362);
                },
            });
        for(let i=0;i<(d.ape?4:3);i++){
            const root=(t,r)=>[x+f*(56-(136-11*i)*t),y+f*(17+10*i+(i*5-17)*t+6*Math.sin(t*(3.41+.45*i))),
                f*r*.79,f*r*.83,sign*f*((57-6*i)+t*(73-4*i))];
            s.sweep("cheek fan",sweepPath([root(0,7),root(.21,26),root(.47,27),root(.68,20),root(.887,10),root(1,.36)]),"head",{
                sides:16,steps:3,
                map:p=>s.wild(pelt,.17+.184*i+.121*p.c,.075+.176*p.t),
            });
        }
    }
    // Two rolls under a close hem. Tuck the upper rim into the hair,
    // then sweep past the temple without covering the lash line.
    const fold=(h,w,b)=>[x-f*(w+29),y+f*h,x+f*b,y+f*h,w*f];
    const band=[fold(-66,81,53),fold(-62,99,74),fold(-55,105,82),
        fold(-44,109,88),fold(-38,106,89),fold(-34,112,94),fold(-25,112,96),
        fold(-22,109,93),fold(-21,99,78)];
    s.sweep("brow cloth",band,"head",{sides:48,steps:3,
        shape:p=>{
            p.y+=f*((1-p.c)*(-1+1.48*p.s)+2*p.s+1.83*Math.sin(p.a*4+p.t*.555));
            const side=Math.abs(p.s);
            p.z+=f*p.c*(4.92+2.48*Math.sin(3*p.a+.51*p.t)+17.94*side*side);
            p.d+=f*p.s*(5.93+9.41*Math.max(0,p.c));
            p.y+=p.c*f*(d.ape?1.81:-1.379);
        },
        map:p=>s.wild(d.ape?"jade hem":"navy fold",.059+.877*Math.acos(p.c)/Math.PI,.073+.109*p.t),
    });
    if(d.ape)guard(s,x+62.825*f,y+11*f,1.877*f,.552,"sun coin",3.57);

    if (d.ape) {
        // Fan the mane out from the headband. Change both the inclination
        // and the parting as the locks turn the corner above each ear.
        for (const [i,height,bend,curl] of [
            [0,1.04,-.43,.59],[-1,.89,.18,.41],[1,.983,-.46,.77],
            [-2,.701,-.26,.47],[2,.835,.04,.39],[-3,.708,-.74,.32],[3,.681,-.47,.64],
            [-4,.38,-.57,.42],[4,.465,-.74,.67],
        ]) {
            const sign=Math.sign(i)||1;
            const tuft=(t,w)=>{
                const curlBack=Math.sin(t*3.45);
                const d=28*i+(26*i+sign*23)*t+32*bend*curlBack-sign*t*t*37;
                const a=Math.abs(i);
                return [x+103-13*a-t*(229+55*curl+7*a)+31*curlBack,
                    y-81-222*height*t-34*curlBack+6*a,w,w*(1.22-.043*a),d];
            };
            const rows=[tuft(0,32),tuft(.189,56),tuft(.39,61),tuft(.61,44),tuft(.827,24),tuft(.94,9),tuft(1,.61)];
            s.sweep("crest",sweepPath(rows),"head",{
                sides:16,steps:3,
                map:p=>{
                    return s.wild("oak tufts",.463+.38*p.c+.025*(i%3),.032+.15*p.t);
                },
                groom:{count:36,style:t=>t>1&&t<4?{along:1,across:.11,length:56,spread:.13,lift:.32}:null},
                streak:[.54,.164,.16,.93],
            });
        }
        for(const [,sign] of sides) {
            for(let i=0;i<4;i++){
                const lock=(t,r)=>[x-71-t*(141+29*i),y-129+32*i+Math.sin(t*4)*15-t*(85-24*i),r,r,
                    (67+22*i+t*(65-14*i))*sign];
                s.sweep("cheek fan",sweepPath([lock(0,44),lock(.31,54),lock(.64,29),lock(1,.9)]),"head",{
                    sides:12,steps:2,map:p=>s.wild("walnut",.5+.391*p.c,.064+.28*p.t),
                });
            }
        }
    } else {
        const hat=(a,w)=>[x-24-1.09*w,y+a,x-24+1.09*w,y+a,w];
        s.sweep("leaf hat",[hat(-37,104),hat(-46,144),hat(-49,153),hat(-55,151),hat(-76,134),
            hat(-103,113),hat(-121,83),hat(-135,46),hat(-139,4)],"head",{
            sides:48,steps:3,
            shape:p=>{
                const hem=1-smooth((p.t-2)/6);
                p.y+=(12*p.s-5.2*Math.cos(3*p.a)+Math.sin(9*p.a)*2.5+Math.cos(16*p.a)*1.6)*hem;
                p.z+=Math.pow(Math.max(0,p.c),12)*24*hem;
                p.y+=3*Math.sin(p.a*9)*Math.sin(Math.PI*p.t/8);
            },
            map:p=>s.wild("lime leaf",.5+.406*p.s*(1-p.t/8),.056+(.541+.408*p.c)*(1-p.t/8)),
        });
        s.sweep("petiole",sweepPath([[654,333,14],[652,312,11],[641,301,9],[627,294,7],[625,286,4]]),
            "head",{sides:16,steps:3,map:p=>s.wild("lime leaf",.525+.218*p.c,.167+.23*p.t)});
    }
}

function body(s,d) {
    const {ape,hip,shoulder,brow}=d;
    s.joint("pelvis","root",...hip.slice(0,2));
    s.joint("spine","pelvis",...d.back[4].slice(0,2));
    s.joint("chest","spine",...shoulder.slice(0,2));
    s.joint("neck","chest",brow[0]-(ape?145:99),brow[1]+49);
    const anchors=[[0,"pelvis"],[2,"pelvis"],[4,"spine"],[6,"chest"],[ape?9:8,"neck"]];
    const fur=p=>s.wild(ape?"walnut":"cinnamon",.46+.391*p.s,.057+.083*p.t);
    const indigo=p=>s.wild(ape?"jade hem":"blue weave",.054+.885*Math.acos(p.c)/Math.PI,
        .962-.869*p.t/(ape?5:4));
    s.sweep("trunk coat",sweepPath(d.back),anchors,{
        sides:36,steps:4,map:fur,
        groom:{count:876,style:t=>t>1&&t<6?{along:-1,across:.14,length:ape?32:26}:null},
    });
    const vest=(d.ape?d.back.slice(3,9):d.back.slice(3,8)).map(([z,y,r],i)=>
        [z,y,r*(i===0?1.13:1.082),r*1.068]);
    s.sweep("vest",sweepPath(vest),p=>bind(anchors,p.t+3),{
        sides:32,steps:3,map:indigo,
    });
    if(ape){

        // The two ropes loop over the vest well below the bamboo tips.
        for (const side of [-1,1]) {
            const cord=(t,w)=>[414+54*Math.cos(t*Math.PI)+side*21,
                333-189*Math.cos(t*Math.PI), w,w,side*(195*Math.sin(t*Math.PI)+16)];
            s.sweep("cord",sweepPath([cord(0,9),cord(.09,11),cord(.19,10),cord(.29,12),
                cord(.41,13),cord(.53,13),cord(.67,11),cord(.85,9)]),"chest",{
                    sides:13,steps:3,map:p=>s.wild("bamboo",.412+.113*p.c,.086+.11*p.t),
                });
        }
        const row=(u,r)=>[259+u*67,430-u*37,r,r];
        s.sweep("waist sash",sweepPath([row(-.14,142),row(-.1,169),row(.18,177),
            row(.4,170),row(.63,177),row(.94,171),row(1,144)]),"spine",{
            sides:34,steps:3,map:p=>s.wild("scarlet fold",.535+.399*p.s,.049+.147*p.t),
        });
        for(const [,sign] of sides) {
            const stick=(u,r)=>[456-111*u,237-219*u,r,r,sign*64];
            const bamboo=[[0,21],[.27,23],[.38,22],[.39,26],[.42,27],[.44,22],[.96,22],
                [.971,24],[1,23],[1.007,19],[1,14],[.82,13]].map(([u,r])=>stick(u,r));
            s.sweep("bamboo",sweepPath(bamboo),"chest",{
                sides:22,steps:3,split:p=>p.t>=8,
                map:(p,tip)=>s.wild(tip?"walnut":"bamboo",.634+.111*p.s,.831-.069*p.t),
            });
            const binding=[stick(.519,21),stick(.529,25),stick(.609,26),stick(.71,24.5),stick(.727,20)];
            s.sweep("bamboo wrap",sweepPath(binding),"chest",{
                sides:16,steps:2,split:p=>p.t<1||p.t>=3,
                map:(p,hem)=>s.wild(hem?"gilt":"stained leather",.48+.387*p.c,.05+.219*p.t),
            });
            const end=(t,w)=>[286-167*t,436+t*(101+22*sign)+51*Math.sin(t*4.64),w,w*.5,sign*(131+139*t)];
            s.sweep("ribbon",sweepPath([end(0,23),end(.28,21),end(.76,25),end(1,12)]),"spine",{
                sides:16,steps:4,map:p=>s.wild("scarlet fold",.091+.269*p.t,.5+.426*p.s),
            });
        }
    } else {
        const collar=(u,r)=>[621+32*u,519-72*u,r*1.089,r*1.152];
        const dye=p=>s.wild("navy fold",.5+.41*p.c,.931-.14*p.t);
        const sash=[[-.1,84],[.06,106],[.236,113],[.374,108],[.48,111],[.75,109],[.95,107],[1.08,86]];
        s.sweep("waist sash",sweepPath(sash.map(([u,r])=>[345+56*u,554,r])),
            p=>bind(anchors,3+p.t/7),{sides:24,steps:2,
                shape(v){v.z+=7*v.c+11.7*v.s;},
                map:v=>s.wild("navy fold",.51+.392*v.c,.043+.124*v.t),
            });
        carriedSword(s,{blade:"espresso",sash:"indigo",rise:true},[408,523,-90],93);
        s.sweep("knot scarf",sweepPath([collar(-.29,85),collar(-.11,108),collar(.19,115),collar(.39,108),
            collar(.57,112),collar(.76,104),collar(.82,86)]),"neck",{
            sides:30,steps:3,map:dye,
        });
        clasp(s,"neck",[721,527,-76],24.3,"wind scroll","gilt",[-.653,.44,.864]);
        s.joint("scarf","neck",543,434);
        for(const [,sign] of sides) {
            const end=(t,w)=>[553-229*t,446-65*t+27*Math.sin(6*t)+sign*35*t,w,w*.611,sign*(20+69*t)];
            s.sweep("ribbon",sweepPath([end(0,14),end(.21,17),end(.48,23),end(.76,18),end(1,1.27)]),
                [[0,"neck"],[1.18,"scarf"]],{sides:13,steps:3,map:dye});
        }
        const line=[[281,531,33],[237,497,41],[176,482,43],[121,444,43],[90,381,49],[91,299,50],
            [124,234,52],[185,187,51],[251,161,45],[323,159,34],[363,178,23],[391,213,1]];
        s.joint("tail_1","pelvis",...line[1].slice(0,2));
        s.joint("tail_2","tail_1",...line[4].slice(0,2));
        s.joint("tail_3","tail_2",...line[8].slice(0,2));
        const stops=[[0,"pelvis"],[1.47,"tail_1"],[5,"tail_2"],[9,"tail_3"]];
        s.sweep("tail",sweepPath(line),stops,{
            sides:32,steps:4,map:p=>s.wild("cinnamon",.5+.409*p.c,.065+.081*p.t),
            groom:{count:748,style:t=>t<10?{along:1,across:.16,length:29,lift:.35}:null},
        });
        for (const [,sign] of sides) {
            const end=[[95,371,12],[94,259,22],[168,171,28],[274,112,39],[382,106,39],
                [470,158,33],[480,226,23],[442,281,16],[383,283,8],[350,259,.4]];
            const path=end.map(([z,y,r],i)=>[z,y+sign*i*4,r,r,sign*(32-i*3)]);
            s.sweep("brush",sweepPath(path),p=>bind(stops,p.t+3),{
                sides:16,steps:3,distanceSteps:2,map:p=>s.wild("leaf",.5+.415*p.c,.034+.102*p.t),
                streak:[.39,.86],
            });
        }
    }
}

// An open hand carries weight on the ball and dipped finger pads.
// The ape rolls onto its second knuckles with the thumb folded inside.
// Each row starts in the palm so no squared cap shows when the wrist rolls.
function digits(s,d,front,anchor,depth,key,sign) {
    const [z,y]=anchor;
    const fist=d.ape&&front;
    const w=fist?32:d.ape?18:10.6;
    const height=d.ground-y;
    const span=w*(fist?3.28:5.196);
    const row=(t,a,b,h)=>[z+t*span,y+a*height,b*height,w*h,depth];
    const palm=fist?
        [row(-.51,-.31,.214,.874),row(-.29,-.122,.412,1.998),row(.078,.166,.582,2.675),
            row(.418,.364,.476,2.87),row(.664,.416,.38,2.683),row(.839,.472,.282,1.94),row(.924,.494,.092,.864)]:
        [row(-.343,.225,.069,.703),row(-.237,.314,.284,1.821),row(.043,.368,.466,2.497),
            row(.351,.439,.466,2.648),row(.658,.565,.381,2.89),row(.928,.647,.314,2.724),
            row(1.118,.706,.205,2.262),row(1.201,.743,.064,.958),row(1.218,.753,.018,.345)];
    s.sweep("palm",sweepPath(palm),key,{
        sides:s.low&&d.ape?18:20,steps:3,
        map:p=>s.wild("peach",.617+.231*p.c,.217+.646*p.t/(palm.length-1)),
    });
    for(let i=0;i<5;i++){
        const thumb=i===0;
        const length=span*(fist?[1.08,1.023,1.044,.916,.763]:[.694,.951,1.013,.905,.769])[i];
        const lane=(i-(fist?2.494:2.122))*(fist?1.236:1.394);
        const part=(u,v,r,shift=1)=>{
            const girth=w*r*(fist&&i===4?.878:fist&&thumb?1.039:1);
            return [z+length*u,y+height*v,girth,girth*(fist?.944:1.018),depth+sign*w*lane*shift];
        };
        const rise=1-w/height*(thumb?.789:.751);
        const profile=fist?
            (thumb?[part(.092,.158,.623,.451),part(.32,.238,.821,.811),part(.663,.324,.815,.947),
                part(.886,.419,.776,.859),part(.99,.536,.746,.709),part(1.096,.571,.651,.493),
                part(1.092,.61,.564,.332),part(1.04,.622,.282,.213)]:
            [part(.304,.241,.583,.682),part(.656,.293,.882,.952),part(.886,.367+.039*(i-2),.925,1.018),
                part(.92,.548+.023*(i-2),.704,1.061),part(.864,rise-.054,.784,1.048),
                part(.627,rise+.019,.776,1.022),part(.393,.738,.644,.973),part(.301,.536,.356,.861)]):
            [part(.457,.491,.77,.594),part(.904,.627,.921,.824),
                part(1.121,rise-.195,.948,.953),part(1.342,rise-.068,.811,1.06),
                part(1.56,rise-.063,.771,1.18),part(1.721,rise,.799,1.274),
                part(1.799,rise+.013,.604,1.305),part(1.864,rise+.038,.171,1.317)];
        if(s.low&&!fist)profile.splice(3,1);
        if(s.low&&fist&&!thumb)profile.splice(6,1);
        // The folded thumb turns across the index. Its cross section
        // must rotate out of the side plane to follow that bend.
        if(fist&&thumb){
            const path=profile.map(([a,b,r,,x])=>[x,b,a,r]);
            const {rows,shape}=curvedSkin(path,[0,1,0]);
            s.sweep("thumb",rows,key,{sides:16,steps:3,shape,
                map:p=>s.wild("peach",.49+.269*p.s,.182+.106*p.t)});
            continue;
        }
        s.sweep("digit",sweepPath(profile),key,{
            sides:14,steps:3,
            shape:p=>{
                // A shallow contact pad instead of pointed fingers or
                // a row of cylindrical toes. Retain the lifted knuckle.
                if(fist){
                    const lobe=1-.031*Math.cos(4*p.a);
                    p.d=p.lateral+lobe*(p.d-p.lateral);
                    p.y=p.cy+lobe*(p.y-p.cy);
                    p.z=p.cz+lobe*(p.z-p.cz);
                }
                if(!fist&&thumb)p.d-=sign*w*.338*smooth((p.t-1)/3);
                const pad=(p.y-d.ground)/w;
                if(pad>-.188)p.y=d.ground-w*.188*Math.exp(-(pad+.188)/.188);
            },
            map:p=>s.wild("peach",.64+.234*p.s+.038*(i-2),.187+.774*p.t/(profile.length-1)),
        });
    }
}

// Break the edge of the shoulder, haunch and elbow into swept tufts
// rooted in the same joint as the underlying muscle.
function locks(s,d,side,sign,front,depth,w,top,u) {
    const {ape}=d;

    // Sweep off the outside contour, parallel to the underlying coat,
    // varying reach to separate the shoulder and elbow silhouettes.
    const count=ape?7:5;
    for(let i=0;i<count;i++) {
        const a=i/count;
        const [cx,cy]=top(.82-.733*a,1);
        const upper=i>=count-2&&front;
        const reach=upper?1.1:.85+.42*Math.cos(6.4*a);
        const lock=(t,r)=>{
            const bow=Math.sin(t*3.4);
            const z=cx-w*(.139+reach*t+.39*bow);
            const y=cy+w*((upper?-.67:.984)*t+(.431-a)*bow);
            const x=depth+sign*w*(.42+.37*a+.239*t+.18*bow);
            return [z,y,w*r*.79,w*r*.639,x];
        };
        const rows=[lock(0,.225),lock(.31,.388),lock(.547,.356),lock(.755,.228),lock(.928,.081),lock(1,.003)];
        s.sweep("hackle",sweepPath(rows),u,{
            sides:10,steps:2,
            map:p=>s.wild(ape?"walnut":"cinnamon",.52+.411*p.c,.049+.177*p.t),
        });
    }
    if(!ape) {
        for(let i=0;i<3;i++) {
            const m=top(.31+.217*i,.54);
            const length=front?105-11*i:122-8*i;
            const shoot=(t,r)=>[m[0]-t*length,m[1]+14*i-t*(49-8*i)+14*Math.sin(5*t),r,r*.71,
                depth+sign*(28+52*t-i*5)];
            s.sweep("zephyr",sweepPath([shoot(0,12),shoot(.348,17),shoot(.646,13),shoot(1,.061)]),u,{
                sides:9,steps:2,map:p=>s.wild("leaf",.531+.355*p.c,.054+.269*p.t),
                streak:[.56,.982,.16,.94],
            });
        }
    }
}
function cluster(s,center,sign,key,spots) {
    for(const [z,y,dx,w,twist] of spots) {
        const [cx,cy,cz]=center;
        const tip=(t,r)=>[cx+z*t,cy+y*t,r*w,r*w*.91,cz+dx*t*sign];
        s.sweep("crystal",sweepPath([tip(0,.62),tip(.32,1),tip(.691,.79),tip(.734,.728),tip(1,.016)]),key,{
            sides:8,steps:2,
            shape:p=>{
                const l=(p.d-cz)*sign;
                p.z+=twist*l*.26;
            },
            map:p=>s.wild("tiger eye",.5+.438*p.s,.071+.219*p.t),
            streak:[.44,.4,.19,.93],
        });
    }
}

function limb(s,d,side,sign,front) {
    const origin=front?d.shoulder:d.hip, mid=front?d.elbow:d.knee, end=front?d.wrist:d.ankle;
    const base=front?"front_":"hind_";
    const u=base+"upper."+side,l=base+"lower."+side,f=base+"paw."+side;
    const depth=sign*origin[2];
    const w=d.ape?(front?117:89):front?52:54;
    s.joint(u,front?"chest":"pelvis",origin[0],origin[1],depth);
    s.joint(l,u,...mid,depth);
    s.joint(f,l,...end,depth);
    const step=(a,b,t,r)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),r*w,.899*r*w,depth];
    const top=(t,r)=>step(origin,mid,t,r);
    const lower=(t,r)=>step(mid,end,t,r);
    const path=[top(-.66,.34),top(-.481,.914),top(-.108,1.173),top(.234,1.097),
        top(.58,.876),top(.841,.752),top(1,.686),lower(.139,.78),lower(.31,.834),
        lower(.541,.746),lower(.74,.64),lower(.898,.518),lower(1.063,.448)];
    const stops=[[0,front?"chest":"pelvis"],[1.81,u],[4.555,u],[7.37,l],[11.04,l],[12.239,f]];
    s.sweep(base+"limb",sweepPath(path),stops,{
        sides:32,steps:3,
        shape:p=>{
            // The elbow narrows under load. A continuous crease wraps the
            // cap of the deltoid so the forelimb still reads edge-on.
            const a=.041*Math.sin(4*p.a+1.36*p.t)+.027*Math.cos(7*p.a+.71*p.t);
            const volume=(front?.062:-.019)*Math.exp(-((p.t-3)**2)/4);
            p.d=depth+(p.d-depth)*(1+a+volume);
            p.z=p.cz+(p.z-p.cz)*(1+a);
        },
        map:p=>s.wild(d.ape?"walnut":"cinnamon",.513+.436*p.c,.066+.072*p.t),
        groom:{count:728,style:(t,c,x)=>t>=1&&t<(d.ape?7.8:6.1)?{
            along:t<1.58?-1:1,across:x*.22,length:w*.578,spread:.19,lift:.406,
        }:null},
    });
    locks(s,d,side,sign,front,depth,w,top,u);
    if (d.ape&&front) {
        // The fracture pattern runs diagonally through a widening gauntlet.
        const ridge=[lower(.018,.55),lower(.102,.897),lower(.269,1.046),
            lower(.39,1.168),lower(.52,1.113),lower(.669,1.026),lower(.824,.991),
            lower(.947,.959),lower(1.041,.806),lower(1.13,.574)];
        s.sweep("stone sleeve",sweepPath(ridge),l,{
            sides:32,steps:3,shape:p=>{
                const cut=Math.cos(p.a*5-p.t*.97)+.407*Math.cos(p.a*8+p.t*2.4);
                p.d=depth+(p.d-depth)*(1+.056*cut);
                p.z+=8*p.c*cut;
                p.y+=11*cut;
            },
            map:p=>{
                const t=p.t/9;
                const arc=1-2*Math.acos(.891*p.c-.454*p.s*sign)/Math.PI;
                return s.wild("tiger eye",.495+.422*arc,.053+.868*t);
            },
        });
        cluster(s,[470,293,depth+sign*58],sign,u,[
            [-107,-185,101,45,-1],[-29,-153,126,32,.5],[32,-115,72,29,0],
            [-159,-121,88,37,-1.2],[-122,-75,141,23,.13],
        ]);
        cluster(s,[488,563,depth+sign*44],sign,l,[
            [-147,-123,71,36,-.4],[-79,-161,104,44,1.03],[41,-147,83,28,.061],
            [-121,-43,112,26,-.98],[-32,-119,117,25,.7],
        ]);
        for(let i=0;i<3;i++) {
            const [z,y]=lower(.38+.136*i,.827);
            const offset=i%2===1?62:-42;
            const point=(t,r)=>[z+offset-68*t,y+26-89*t,r*.79,r,depth+sign*(52+42*t)];
            s.sweep("outcrop",sweepPath([point(0,37),point(.347,53),point(.751,46),point(1,9)]),l,{
                sides:9,steps:2,map:p=>s.wild("tiger eye",.471+.41*p.c,.066+.282*p.t),
            });
        }
    }
    const cuff=d.ape&&front;
    const wrap=cuff?[[.701,.984],[.742,1.136],[.844,1.109],[.863,1.062],[.935,1.106],[1.079,.913],[1.12,.716]]:
        [[.385,.83],[.413,1.007],[.591,.943],[.636,.784],[.681,.826],[.811,.768],[.834,.671],[.88,.718],[1.04,.611],[1.057,.454]];
    s.sweep("binding",sweepPath(wrap.map(([a,r])=>lower(a,r))),
        p=>bind(stops,(cuff?9.23:8.495)+(cuff?2.685:3.453)*p.t/(wrap.length-1)),{
            sides:20,steps:3,
            shape:p=>{p.y+=.061*w*Math.cos(.982*p.t+2*p.a);},
            split:front?p=>p.t<1||p.t>=(cuff?4:7):undefined,
            map:(p,hem)=>{
                const cover=cuff?"ochre brocade":front?"blue steel":d.ape?"black fold":"navy fold";
                return s.wild(hem?"gilt":cover,.062+.867*Math.acos(p.c)/Math.PI,.059+.876*p.t/(wrap.length-1));
            },
        });
    digits(s,d,front,end,depth,f,sign);
}

export function primate(pet,low) {
    const s=sculpt(pet,low),d=pet.design;
    body(s,d);
    face(s,d);
    for(const [side,sign] of sides)for(const fore of [true,false])limb(s,d,side,sign,fore);
    return s.finish();
}

const wave=t=>Math.sin(2*Math.PI*t);
const turn=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x,y,z,"ZXY"));

export function scramble(pet,g) {
    const {ape}=pet.design;
    const legs=limbs(g.joints);
    const stride=Math.min(...legs.map(c=>c.length));
    const ground=supportPlane(g);
    const frame=(time,mode)=>{
        const t=time===1?0:time;
        const run=mode==="run",walk=mode==="walk",move=walk||run;
        const greet=mode==="greeting"?wave(t*.5)**2:0;
        const p=poseJoints(g.joints);
        const kick=wave(t-.117),sway=wave(t),step=wave(2*t-.078);
        const pace=run?1:walk?.651:.086;
        const flex=run?wave(t-.212):step;
        p.set("pelvis",turn(-.063*pace*flex,.091*pace*kick,pace*.084*sway));
        p.set("spine",turn(.121*pace*flex,-.145*pace*kick,-.131*pace*sway));
        p.set("chest",turn(.071*pace*flex+.017*step-.091*greet,pace*.026*kick,pace*.054*sway));
        p.set("neck",turn(-.061*pace*flex-.104*greet,.02*sway));
        p.set("head",turn(-.076-.043*pace*flex+.031*step+greet*.103*wave(3*t),
            (move?.037:.092)*kick+.127*greet,.039*sway+.172*greet*wave(2*t)));
        for(const [side,sign] of sides) {
            p.set("ear."+side,turn(-.121*pace*step,.153*wave(t+.061*sign),.088*sway));
        }
        if (!ape) {
            for(let i=1;i<=3;i++) {
                const delay=.102*i;
                p.set("tail_"+i,turn(-.131*wave(t-delay)-pace*.072,.17*wave(t-.17-delay),.19*wave(t+.01-delay)));
            }
            p.set("scarf",turn(-.094-.11*pace+.105*step,.145*sway,.181*kick));
        }
        const targets=legs.map(c=>{
            const side=c.side==="L"?1:-1;
            const offset=run?(c.front?.476:0)+(side===1?0:ape?.204:.104)
                :(c.front?ape?.249:.694:0)+(side===1?0:.5);
            const phase=t+offset;
            const lift=c.front&&side>0?greet:0;
            const travel=(run?(ape?.674:.933):walk?.486:0)*stride;
            const f=footTrajectory(phase,travel,stride*(run?.311:walk?.238:0),run?(ape?.429:.326):.643);
            const target=c.origin.clone();
            target.z+=f.z+stride*(lift*.334+(c.front?.07:-.043)*pace);
            target.y+=f.y+stride*lift*(ape?.611:.929);
            target.x+=side*stride*(lift*(.144+.12*wave(t*4))+.067*f.y/stride);
            const toe=turn(f.y/stride*(c.front?.75:1.142)-lift*1.16,side*.082,side*lift*wave(4*t)*.51);
            return {c,target,toe};
        });
        const offset=new Vector3(stride*((ape?.079:.037)*pace*wave(t+.073)-.139*greet),0,0);
        let drop=stride*((run?-.11:walk?-.065:-.012)+(.007+.057*pace)*step);
        for(const {c,target} of targets){
            const hip=p.world(c.upper).p.clone().add(offset);
            const sq=(c.length*.99)**2-(hip.x-target.x)**2-(hip.z-target.z)**2;
            drop=Math.min(drop,target.y+Math.sqrt(Math.max(0,sq))-hip.y);
        }
        offset.y=drop;
        p.set("root",turn(),offset);
        for(const {c,target,toe} of targets){
            plant(p,c,target,toe);
            if(p.world(c.foot).p.distanceTo(target)>stride*.004)throw Error(pet.id+" cannot reach "+c.foot+" at "+mode+" "+t);
        }
        const air=run&&!ape?stride*.128*Math.max(0,wave(2*t+.21))**3:0;
        return ground(p,air);
    };
    const k=ape?1.147:.925;
    return [
        take("trail_idle",2.557*k,28,t=>frame(t,"idle")),
        take("trail_walk",.876*k,24,t=>frame(t,"walk")),
        take("trail_gallop",.537*k,24,t=>frame(t,"run")),
        take("greeting",1.89*k,36,t=>frame(t,"greeting")),
    ];
}
