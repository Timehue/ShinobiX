import { bind, interpolate, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { supportPlane } from "./grounding.mjs";
import { poseJoints } from "./performance.mjs";
import { cloth } from "./companion-silk.mjs";
import { browClasp, clasp } from "./ironwork.mjs";
import { fledge } from "./fledge.mjs";

const sides=[["L",1],["R",-1]];
export const turtleDuck = {
    ...study({id:"mythic-7", frame:[0,0,894,0,887], width:1774, duck:true, period:1.056, tailLift:.034}),
    origin:[501,846], charts:{skull:[618,413],bill:[368,163]},
};

function beak(s) {
    const row=(z,y,r,w)=>[z,y+r,z,y-r,w];
    // A continuous spoon profile. The mouth line lives on the turned
    // edge, preserving the silhouette even in the narrow side view.
    const top=[row(741,328,32,46),row(772,328,41,78),row(799,330,35,91),
        row(822,337,32,89),row(843,343,25,85),row(862,343,19,82),
        row(875,340,17,73),row(888,337,14,56),row(896,334,8,33),row(899,334,.7,7)];
    s.sweep("upper bill",top,"head",{
        sides:44,steps:3,chart:"bill",
        shape:p=>{
            const k=Math.abs(p.s)*Math.min(1,p.radius/81);
            p.y-=11*k*k+8*smooth((4-p.t)/2)*Math.max(0,p.c);
            p.z-=(9+19*smooth(p.t/4))*k*k;
        },
        map:(p,b)=>{
            const t=p.t/9;
            if(b) return s.wild("espresso",.5+.348*p.s,.171+.51*t);
            return s.wild("mandarin",.54+.327*p.s,.47+.293*t-.312*p.c);
        },
        blend:p=>smooth(1-Math.abs(p.c)/.214)*smooth((p.t-1)/1.9)*(1-smooth((p.t-8)/.94)),
    });
}

function head(s) {
    const rings=[[113,687,8,7],[125,687,58,71],[149,683,99,108],[183,682,136,123],
        [206,687,137,138],[223,687,140,142],[236,687,142,145],[250,687,144,146],
        [270,687,144,148],[292,684,139,143],[316,686,132,134],[333,687,119,125],
        [353,690,104,108],[371,694,79,87],[383,700,56,61],[392,697,24,32],[394,695,4,5]];
    s.sweep("skull",rings.map(([y,z,r,w])=>[z-r,y,z+r,y,w]),"head",{
        sides:64,steps:4,chart:"skull",distanceSteps:2,
        shape:p=>{
            const x=(Math.abs(p.d)-67)/36;
            const y=(p.y-268)/27;
            p.z+=smooth(p.c)*(-9*Math.exp(-x*x-y*y)+12*Math.exp(-x*x-(y+1.32)**2));
        },
        map:(p,back)=>{
            if (back) return s.wild("lemon down",.485+.385*p.c,.035+.055*p.t);
            const x=Math.min(153,Math.abs(p.d)*(.921+.192*(1-p.c)));
            const y=interpolate([[113,45],[196,125],[255,193],[293,239],[359,293],[394,320]],p.y);
            return s.wild("en face",(182-x)/362,y/362);
        },
        blend:p=>Math.max(smooth((.509-p.c)/.322),smooth((p.y-287)/24),
            smooth((p.y-245)/27)*smooth((47-Math.abs(p.d))/24)),
    });
    beak(s);
    const band=(y,w)=>[683-1.106*w,y-.05*w,683+1.063*w,y+.05*w,w];
    s.sweep("kerchief",[band(191,118),band(201,141),band(196,148),band(184,148),
        band(171,144),band(159,148),band(134,132),band(104,99),band(91,55),band(86,6)],"head",{
        sides:52,steps:4,distanceSteps:2,
        shape:p=>{
            const rise=smooth(p.radius/86), roll=Math.sin(p.a*3+p.t*1.032);
            p.y-=(7*p.s+3*roll+6*p.c*p.c)*rise;
            p.d+=4.13*rise*p.s*roll;
            p.z+=4.14*rise*p.c*roll;
        },
        map:cloth(s,"cobalt",9),
    });
    browClasp(s,{z:840,y:175,f:1.87,depth:0,width:24.1,height:13.1,slope:.264,drop:4.5,bend:.0069},
        {iron:"blue steel",rim:"gilt",crest:"wind scroll"});
    s.joint("scarf","head",555,204);
    const knot=[[511,206,17],[525,201,32],[542,202,38],[561,205,32],[590,211,14]];
    s.sweep("knot",sweepPath(knot),"head",{sides:20,steps:3,map:p=>s.wild("blue fold",.06+.207*p.t,.51+.432*p.c)});
    for(const [,sign] of sides) {
        const high=sign>0;
        const path=high?[[542,207,13],[509,193,24],[475,177,40],[423,143,45],[391,126,34],
            [366,126,22],[334,124,13],[303,109,.71]]:[[543,206,13],[481,221,27],
            [446,225,38],[401,219,35],[377,204,23],[361,197,9],[346,189,.68]];
        s.sweep("ribbon",sweepPath(path.map(([z,y,r],i)=>[z,y,r,r*.292,sign*(15+i*7)-i*14])),
            [[0,"head"],[1.69,"scarf"]],{
                sides:18,steps:3,
                shape:p=>{p.d+=.4*p.radius*(p.c*p.c-.5+.81*p.c*Math.sin(.892*p.t));},
                map:p=>s.wild("blue fold",.069+.115*p.t,.491+.411*p.c),
            });
        for(let i=0;i<4;i++){
            const line=(t,w)=>[677-(109+11*i)*t,247+i*23+15*Math.sin(t*4.6)+(i*11-17)*t,w,w*.83,sign*(104+(71-i*8)*t)];
            s.sweep("cheek fan",sweepPath([line(0,14),line(.26,27),line(.577,22),line(.825,10),line(1,.61)]),"head",{
                sides:14,steps:3,map:p=>s.wild("lemon down",.5+.415*p.c,.082+.199*p.t),
            });
        }
    }
}

function wing(s,side,sign) {
    const u="wing_upper."+side,l="wing_mid."+side,tip="wing_tip."+side;
    s.joint(u,"chest",628,464,104*sign);
    s.joint(l,u,525,561,142*sign);
    s.joint(tip,l,395,583,164*sign);
    const cover=[[667,462,23],[632,471,61],[571,506,83],[501,542,96],
        [430,557,88],[348,576,73],[297,587,41],[248,582,1]];
    const stays=[[0,u],[1,u],[3,l],[4.94,tip]];
    s.sweep("mantle",sweepPath(cover.map(([z,y,w],i)=>[z,y,w,w*.69,sign*(125+14*i-i*i*.79)])),stays,{
        sides:30,steps:4,map:p=>s.wild("gold down",.5+.404*p.c,.044+.126*p.t),
    });
    // A pair of curved, shell-backed coverts flows down each shoulder.
    // Their tips lift with the wing instead of riding on the torso.
    for(let i=1;i>=0;i--){
        const leaf=(t,r)=>{
            const w=47*r;
            return [668-89*t-i*48,430+85*t+28*i,w,w*.391,
                sign*(164+61*t+17*i+11*Math.sin(t*Math.PI))];
        };
        const rows=[leaf(0,.34),leaf(.113,.79),leaf(.33,.931),leaf(.592,1.041),leaf(.83,.772),
            leaf(.926,.459),leaf(1,.044)];
        s.sweep("wing guard",sweepPath(rows),v=>bind(stays,.716+.48*i+v.t*.14),{
            sides:18,steps:3,
            split:(p,q)=>p.t>=4||Math.abs(p.c+q.c)>1.779,
            map:(p,rim)=>s.wild(rim?"gilt":i?"teal shell":"blue steel",.5+.454*p.c,.04+.153*p.t),
        });
    }
    clasp(s,u,[625,465,sign*224],28.2,"wind scroll","gilt",[sign,-.314,.486],.94,"wing clasp");
    for(let i=0;i<14;i++) {
        const high=i>=7;
        const k=i%7;
        const z=high?646-k*19:560-14*k;
        const y=high?434+k*15:491+k*17;
        const length=high?157+27*Math.sin(k*.77):282-k*5;
        const root=high?141+k*7:176+k*4;
        const bend=(t,w)=>{
            const dz=(k+1)*t;
            return [z-length*t+2.1*dz,y+34*Math.sin(3.9*t)+(high?36:19+7*k)*t,w,w*.442,
                sign*(root+42*Math.sin(t*3.021)+18*t)];
        };
        s.sweep("primary",sweepPath([bend(0,11),bend(.237,27),bend(.561,25),bend(.823,15),bend(1,.29)]),
            p=>bind(stays,(high?1:2.77)+k*.182+p.t*.71),{
                sides:14,steps:3,
                split:p=>!high&&p.t>=3&&k%3!==2,
                map:(p,wash)=>s.wild(wash?"ivory down":"gold down",.28+.061*k+.168*p.c,.048+.193*p.t),
                streak:[.61,k%3===1?.91:.36,.08,.94],
            });
    }
}

function foot(s,side,sign) {
    const u="hind_upper."+side,l="hind_lower."+side,f="hind_paw."+side;
    const x=95*sign;
    s.joint(u,"pelvis",511,581,x);
    s.joint(l,u,417,699,x);
    s.joint(f,l,483,773,x);
    const arc=(z,y,r,w)=>[z,y,r,w,x];
    s.sweep("haunch",sweepPath([arc(534,563,56,68),arc(494,608,83,78),arc(467,638,72,63),
        arc(431,673,54,51),arc(413,705,41,35),arc(421,721,33,29),arc(427,733,12,17)]),
        [[0,"pelvis"],[1.28,u],[3.134,u],[5.2,l]],{
            sides:24,steps:3,map:p=>s.wild("lemon down",.483+.327*p.c,.052+.138*p.t),
            groom:{count:224,style:t=>t>1&&t<4?{along:1,across:.13,length:34}:null},
        });
    s.sweep("shank",sweepPath([arc(417,670,25,22),arc(417,701,32,29),arc(431,720,28,26),
        arc(459,751,24,23),arc(487,778,34,31),arc(498,792,29,33),arc(512,802,12,18)]),[[0,u],[1.46,l],[3.63,l],[5,f]],{
        sides:22,steps:3,map:p=>s.wild("mandarin",.52+.31*p.c,.12+.124*p.t),
    });
    // Sweep the rolled hems along the shank, clear of the webbing.
    const band=(t,r)=>arc(428+31*t,717+34*t,r,r*.965);
    const loops=[band(0,21),band(.052,35),band(.239,35),band(.317,31),band(.716,30),
        band(.789,33),band(.941,32),band(1,18)];
    s.sweep("leg band",sweepPath(loops),l,{
        sides:20,steps:3,split:p=>p.t<2||p.t>=5,
        map:(p,rim)=>s.wild(rim?"gilt":"blue steel",.5+.454*p.c,.05+.127*p.t),
    });
    const web=(z,y,w,h)=>[z,y+h,z,y-h,w,x];
    s.sweep("web", [web(439,804,4,4),web(458,799,38,23),web(481,799,52,35),web(506,804,48,32),
        web(554,822,64,17),web(584,829,87,12),web(626,831,98,8),web(633,831,101,4)],f,{
            sides:30,steps:3,
            shape:p=>{p.z+=smooth((p.t-4)/3)*(15*Math.cos(2*Math.PI*p.s)-24*p.s*p.s);},
            map:p=>s.wild("mandarin",.514+.4*p.s,.114+.106*p.t),
        });
    for (const k of [-1,0,1]) {
        const toe=(t,r)=>[469+(201-33*Math.abs(k))*t,798+28*t+11*Math.sin(3.66*t),r,.903*r,x+k*(14+87*t)];
        s.sweep("web toe",sweepPath([toe(0,16),toe(.26,24),toe(.547,18),toe(.78,16),toe(.89,13),
            toe(.976,8),toe(1,.22)]),f,{
                sides:12,steps:3,map:p=>s.wild("mandarin",.542+.43*p.s,.114+.106*p.t),
                shape:p=>{p.y=Math.min(p.y,845);},
            });
    }
}

function shell(s) {
    // Overlap nine painted scutes on a continuous, domed carapace.
    const path=[[263,514,14,33],[296,489,44,83],[344,469,66,142],[399,452,91,171],
        [467,434,96,185],[522,417,84,174],[576,408,62,135],[617,411,29,91],[638,419,6,18]];
    const anchor=[[0,"pelvis"],[1.6,"pelvis"],[4,"spine"],[7,"chest"]];
    s.sweep("housing",sweepPath(path),anchor,{sides:36,steps:4,
        map:p=>s.wild("tide shell",.517+.4*p.c,.048+.109*p.t),
    });
    for(let i=0;i<3;i++)for(let k=-1;k<=1;k++){
        const radius=76-(i===1?0:13)-8*Math.abs(k);
        const z=349+101*i;
        const height=397-30*i+(i===2?18:0)+27*Math.abs(k);
        const row=(t,w)=>{
            const y=height-8*t+(i-1)*t*21;
            return [z+radius*t,y+37*w,z+radius*t,y-46*w,radius*1.078*w,k*(89+i*6)];
        };
        s.sweep("turtle tile",[row(-.929,.13),row(-.82,.64),row(-.61,.883),row(-.18,1),
            row(.36,.94),row(.633,.818),row(.905,.552),row(.963,.06)],
            p=>bind(anchor,2+2*i+(p.t-3.5)/4),{
                sides:20,steps:3,
                shape:p=>{p.y+=(p.d-91*k)*k*.44;},
                split:(p,q)=>p.t>=.99&&p.t<2||Math.abs(p.s+q.s)>1.908,
                map:(p,rim)=>s.wild(rim?"gilt":"teal shell",.514+.382*p.s,.037+.12*p.t),
            });
    }
}

function spray(s) {
    const curve=[[342,526,23],[252,508,46],[160,479,55],[102,418,49],[112,348,47],
        [169,300,39],[235,284,31],[291,301,26],[324,342,16],[312,373,9],[287,388,1]];
    s.joint("tail_1","pelvis",311,517);
    s.joint("tail_2","tail_1",152,463);
    s.joint("tail_3","tail_2",149,319);
    const anchors=[[0,"pelvis"],[1,"tail_1"],[3,"tail_2"],[5,"tail_3"]];
    for(let i=-2;i<=2;i++) {
        const k=Math.abs(i);
        const path=curve.slice(0,curve.length-k*2).map(([z,y,r],j)=>{
            const t=j/(10-k*2);
            const a=1-.205*k;
            const h=j===10-k*2?.66:r*a;
            return [z-t*37*k,y-i*t*57,h,.78*h,i*31+17*t*i];
        });
        s.sweep("plume",sweepPath(path),anchors,{
            sides:20,steps:3,
            map:p=>s.wild("gold down",.49+.407*p.c,.069+.826*p.t/(path.length-1)),
            streak:[.39+.054*i,i===0?.986:.531,.12,.941],
        });
    }
}

export function waterfowl(pet,low) {
    const s=sculpt(pet,low);
    s.joint("pelvis","root",487,573);
    s.joint("spine","pelvis",547,529);
    s.joint("chest","spine",638,486);
    s.joint("neck","chest",664,385);
    s.joint("head","neck",665,308);
    const trunk=[[247,540,31,24],[292,537,64,81],[344,559,99,117],
        [427,552,124,157],[521,543,137,170],[596,533,138,168],[679,523,129,156],
        [744,510,98,111],[783,497,49,72],[793,472,6,12]];
    s.sweep("breast",sweepPath(trunk),[[0,"pelvis"],[3,"pelvis"],[5,"spine"],[7,"chest"]],{
        sides:40,steps:4,
        map:p=>s.wild("lemon down",.487+.413*p.c,.072+.089*p.t),
        groom:{count:972,style:t=>t<8?{along:-1,across:.17,length:28,spread:.19,lift:.31}:null},
    });
    s.sweep("throat",sweepPath([[635,536,112],[648,463,106],[669,418,86],
        [670,370,73],[676,326,78],[686,306,52]]),[[0,"chest"],[2.5,"neck"],[4.61,"head"]],{
            sides:30,steps:3,map:p=>s.wild("ivory down",.52+.415*p.c,.932-.159*p.t),
            groom:{count:588,style:t=>t<4?{along:-1,across:.23,length:33}:null},
        });
    for(let i=-4;i<=4;i++) {
        const feather=(t,w)=>[708+(105-6*Math.abs(i))*t,386+171*t-29*Math.abs(i)+23*Math.sin(t*3.4),
            w,w*1.061,i*(17+6*t)];
        s.sweep("down",sweepPath([feather(0,14),feather(.22,27),feather(.56,27),feather(.77,21),feather(.91,8),feather(1,.41)]),
            [[0,"neck"],[3.31,"chest"]],{sides:12,steps:3,map:p=>s.wild("ivory down",.501+.321*p.c,.05+.168*p.t)});
    }
    head(s);
    shell(s);
    spray(s);
    for(const [side,sign] of sides) {
        foot(s,side,sign);
        wing(s,side,sign);
    }
    return s.finish();
}

export function waddle(pet,geometry) {
    const takes=fledge(pet,geometry);
    const floor=supportPlane(geometry);
    // Fit the actual web to the ground plane at each roll of the ankle.
    for(const take of takes)for(const frame of take.frames) {
        const p=poseJoints(geometry.joints);
        for(const [joint,{rotation,translation}] of frame)p.set(joint,rotation,translation);
        frame.set("root",floor(p).get("root"));
    }
    return takes;
}
