import { Euler, Quaternion, Vector3 } from "three";
import { bow, cloth, guard } from "./companion-silk.mjs";
import { interpolate, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { poseJoints, take } from "./performance.mjs";
import { browClasp, clasp } from "./ironwork.mjs";
import { flightWeb } from "./flight-web.mjs";

const pair=[["L",1],["R",-1]];
export const nightwatch=[
    {id:"standard-18",frame:[0,0,1100,0,887],bat:true},
    {id:"rare-18",frame:[0,0,994,0,887],bat:true,storm:true},
].map(d=>({...study({...d,width:1774}),origin:[63,826],charts:{skull:[580,408]}}));

function face(s,d) {
    const fur=d.storm?"smoky violet":"denim";
    const center=d.storm?183:189;
    const profileV=[[301,54],[351,119],[381,171],[405,211],[432,246],[447,276],[470,312]];
    const profile=[[301,122,4,4],[308,122,36,44],[325,123,61,67],[345,123,74,85],
        [363,128,79,92],[374,131,82,95],[384,135,79,91],[400,138,74,86],[414,143,73,86],
        [425,152,74,83],[435,161,70,74],[443,164,63,65],[452,170,51,52],[460,174,36,36],
        [467,176,18,20],[470,177,3,4]];
    const head=profile.map(([y,z,r,w])=>[z-r,y,z+r,y,w]);
    s.sweep("skull",head,"head",{
        chart:"skull",sides:72,steps:4,distanceSteps:2,
        shape:p=>{
            const a=Math.abs(p.d);
            const eye=Math.exp(-((a-42)**2/287+(p.y-405)**2/174));
            const snout=Math.exp(-(a*a/446+(p.y-432)**2/212));
            const brow=Math.exp(-((p.y-380)**2/145));
            p.z+=smooth(p.c)*((d.storm?12:19)*snout-5*eye+5*brow);
        },
        map(p,back){
            const x=Math.abs(p.d);
            if(back)return s.wild(fur,.508+.413*p.c,.068+.057*p.t);
            const arc=127-72*smooth((p.y-420)/41);
            const u=center-Math.min(arc,Math.acos(p.c)*(d.storm?116:119));
            return s.wild("en face",u/362,(interpolate(profileV,p.y)+.051*x)/362);
        },
        blend:p=>Math.max(smooth((.543-p.c)/.324),smooth((3.978-p.t)/2.121),smooth((p.t-12.141)/2.618)),
    });
    const band=(h,r,b)=>[124-r,h-7,b,h+7,r*1.186];
    const folds=[band(335,73,187),band(337,82,201),band(342,85,207),
        band(350,88,212),band(355,88,210),band(359,91,217),band(366,91,220),
        band(371,88,217),band(373,83,201)];
    s.sweep("forehead",folds,"head",{
        sides:46, steps:3,
        shape:p=>{
            p.y+=(1.98*Math.sin(p.a*3+.41*p.t)+.87*p.s-1.91*p.s*p.s);
            p.z+=4.3*p.c;
        },
        map:cloth(s,d.storm?"pitch":"ruby",8),
    });
    if(d.storm) {
        guard(s,183.73,416,1.912,.49,"thunder crest",4.1);
        // Keep the fold tight under the lower eyelid. A small rise in
        // the middle catches the nose. The free point drops to the chest.
        const fold=(a,h,b,k,w)=>[a,h,b,k,w];
        const mask=[fold(67,382,230,414,74),fold(51,382,240,414,86),
            fold(49,388,243,417,92),fold(52,398,244,423,92),
            fold(55,409,246,434,88),fold(58,414,244,442,89),
            fold(61,421,236,449,91),fold(64,429,226,462,88),
            fold(75,436,223,469,81),fold(79,437,216,474,72),
            fold(90,439,207,481,66)];
        s.sweep("face wrap",mask,"head",{
            sides:48,steps:4,distanceSteps:2,
            shape(v){
                const t=v.t/10;
                const ridge=Math.pow(Math.max(0,v.c),14);
                v.y+=(1-t)*(19.8-17.99*ridge)+t*t*22*ridge+3.1*v.s*Math.cos(1.6*v.t);
                v.z+=8*ridge*Math.sin(3.1*t)+3.84*Math.cos(2.9*v.s+.559*v.t)*v.c;
            },
            split:(p,q)=>p.t>=8||p.t<1&&p.c+q.c<1.14,
            map:(p,hem)=>hem?s.wild("gilt",.5+.441*p.s,.053+.09*p.t):cloth(s,"indigo",10)(p),
        });
    } else {
        browClasp(s,{z:217,y:357,f:1.602,depth:6.81,width:20.3,height:10.31,drop:4.9,slope:.205,seat:4.09},
            {iron:"blue steel",rim:"quicksilver",crest:"wind scroll"});
        bow(s,"head",[61,348,-71],1.577,["ruby","ruby"],141,16,-1);
    }
    for(const [side,sign] of pair) {
        const ear="ear."+side;
        s.joint(ear,"head",108,343,sign*61);
        const axis=d.storm?[[354,58,14,21],[320,72,19,43],[286,89,21,53],[240,103,22,51],
            [194,118,17,34],[158,133,13,19],[131,149,1,1]]
            :[[354,58,12,21],[323,74,21,41],[288,87,26,55],[244,92,24,51],
                [193,93,18,34],[156,95,14,18],[122,100,1,1]];
        const rings=axis.map(([y,n,r,w],i)=>[111-r-i*7,y,111+r-i*7,y,w,sign*n]);
        s.sweep("ear",rings,[[0,"head"],[1.28,ear]],{
            sides:32, steps:4,
            shape:p=>{
                const t=p.t/6;
                const opening=smooth(p.c)*Math.sin(Math.PI*t);
                p.z+=.29*sign*(p.d-p.lateral)-opening*27*(1-p.s*p.s);
                p.y+=p.radius*.118*p.s*sign;
            },
            split:(p,q)=>p.c+q.c<(d.storm?1.32:0),
            map:(p,back)=>{
                return s.wild(back?fur:d.storm?"peach":"ink silk",.49+.429*p.s,.053+.147*p.t);
            },
        });
        for(let i=0;i<3;i++) {
            const row=(t,w)=>[143-92*t,402+13*i+(i-1)*34*t+7*Math.sin(t*4.5),w,.67*w,sign*(55+69*t-6*i)];
            s.sweep("cheek",sweepPath([row(0,17),row(.25,19),row(.53,14),row(.79,8),row(1,.45)]),
                "head",{sides:16,steps:3,map:p=>s.wild(fur,.5+.42*p.c,.036+.224*p.t)});
        }
    }
    for (let i=-3;i<=3;i++) {
        const length=(1-.161*Math.abs(i)+.098*Math.sin(1.86*i))*(d.storm?.792:.903);
        const row=(u,w)=>[187-(125*u+45*u*u)*length-15*Math.abs(i),349-161*length*u-16*Math.sin(5.9*u),
            w,w*1.07,17*i+(14+10*i)*Math.sin(4.6*u)+28*length*u];
        s.sweep("forelock",sweepPath([row(0,12),row(.18,19),row(.43,21),row(.61,14),row(.79,8),row(1,.32)]),
            "head",{sides:14,steps:3,map:p=>s.wild(fur,.497+.36*p.s+.029*i,.066+.169*p.t),streak:[.44,d.storm?.415:.769,.178,.934]});
    }
}

function breast(s,d) {
    s.joint("pelvis","root",-39,512);
    s.joint("spine","pelvis",15,497);
    s.joint("chest","spine",71,472);
    s.joint("neck","chest",110,448);
    s.joint("head","neck",121,423);
    const body=[[-105,520,6],[-83,517,29],[-42,514,44],[6,507,54],[46,494,64],
        [81,476,68],[114,454,61],[141,433,59],[161,418,30]];
    const coat=p=>s.wild(d.storm?"smoky violet":"denim",.499+.396*p.c,.058+.109*p.t);
    s.sweep("breast",sweepPath(body),[[0,"pelvis"],[2,"pelvis"],[3.44,"spine"],
        [5.3,"chest"],[7,"neck"],[8,"head"]],{
        sides:40,steps:4,map:coat,
        groom:{count:2145,style:(t,c,l)=>t>0&&t<7?{along:-1,across:l*.237,length:29,lift:.288}:null},
    });
    const scarf=(a,w)=>[128-w,a-23,128+w,a+(d.storm?19:38),w*.941];
    s.sweep("shawl",[scarf(427,54),scarf(430,76),scarf(440,85),scarf(448,83),
        scarf(456,87),scarf(470,82),scarf(478,81),scarf(485,69),scarf(486,41)],
        [[0,"head"],[4,"neck"],[8,"chest"]],{
            sides:42,steps:3,
            shape(v){
                v.y+=16*Math.max(0,v.c)**6*v.t/8+2.81*Math.sin(v.a*3+v.t*.671);
                v.d+=v.s*2.71*Math.sin(1.221*v.t+.45*v.c);
            },
            map:cloth(s,d.storm?"indigo":"ruby",8),
        });
    if(!d.storm)clasp(s,"neck",[194,485,-51],19.4,"wind scroll","quicksilver",[-.657,.38,.76]);
    for(const [side,sign] of pair) {
        const ankle="ankle."+side;
        s.joint(ankle,"pelvis",-61,517,sign*34);
        const row=(z,y,w,x)=>[z,y,w,w*.83,sign*x];
        s.sweep("haunch",sweepPath([row(-18,491,17,18),row(-38,509,26,34),row(-62,520,21,37),
            row(-80,536,13,44),row(-115,546,12,43),row(-128,551,7,42)]),
            [[0,"pelvis"],[2,"pelvis"],[4,ankle]],{sides:16,steps:3,map:coat});
        for (let i=-2;i<=2;i++) {
            const x=43+i*3.77, z=-139-(2-Math.abs(i))*2.6;
            s.sweep("hind claw",sweepPath([row(-117,546,4.3,x),row(z+8,552,4.1,x),row(z,546,3,x),row(z-1,536,.3,x)]),
                ankle,{sides:10,steps:2,map:p=>s.wild(d.storm?"chalk":"denim",.532+.376*p.c,.077+.278*p.t)});
        }
        for(let i=0;i<4;i++) {
            const end=(t,w)=>[107-32*i-82*t,499+i*6+8*t+17*Math.sin(t*4.92),w,w*.79,sign*(32+i+27*t)];
            s.sweep("ruff",sweepPath([end(0,11),end(.23,19),end(.53,22),end(.73,13),end(1,.47)]),
                i<2?"chest":i<4?"spine":"pelvis",{
                    sides:14,steps:3,map:coat,streak:[.27+.061*i,.78],
                });
        }
    }
}

export function bat(pet,low) {
    const s=sculpt(pet,low);
    const d=pet.design;
    breast(s,d);
    face(s,d);
    for(const [side,sign] of pair) flightWeb(s,d,side,sign);
    return s.finish();
}

const wave=t=>Math.sin(2*Math.PI*t);
const turn=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x,y,z,"ZXY"));

export function flight(pet,{joints}) {
    const frame=(time,mode)=>{
        const t=time===1?0:time;
        const run=mode==="run",move=run||mode==="walk";
        const hi=mode==="greeting"?wave(t*.5)**2:0;
        const p=poseJoints(joints);
        const cycles=move?1:mode==="greeting"?3:1;
        const beat=cycles*t;
        const glide=wave(beat-.19);
        const amplitude=run?.74:move?.61:.47;
        const lean=run?.26:move?.13:-.146;
        const fan=run?.197:move?.417:.743;
        const bank=(move?.057:.112)*wave(t);
        p.set("root",turn(0,0,bank),new Vector3(0,(run?.162:move?.121:.085)+.042*glide+.071*hi,0));
        p.set("pelvis",turn(lean-.056*glide,.034*wave(t+.17)));
        p.set("spine",turn(.032*wave(beat+.11)));
        p.set("chest",turn(.036*glide));
        p.orient("head",turn((run?.091:.017)+.066*wave(beat-.29)-.141*hi,
            (move?.027:.149)*wave(t+.18),.047*wave(beat-.16)+hi*.27*wave(t)));
        for (const [side,sign] of pair) {
            const a=beat+.008*sign;
            // The wrists trail the leading edge, and the fingers fold in
            // slightly on recovery to let air through the returning wing.
            const b=wave(a),w=wave(a-.109);
            const fold=(1+wave(a+.225))*.5;
            const world=(key,pitch,yaw,roll)=>p.orient(key+"."+side,turn(pitch,sign*yaw,sign*roll+bank));
            world("bat_wing_upper",lean*.83,.11*fold,amplitude*b-.161);
            world("bat_wing_mid",lean*.63,-.18*fold,amplitude*wave(a-.056)-.421);
            world("bat_wing_tip",lean*.52+.118*w-fan,.23*fold+(run?.164:0),amplitude*w-.361+hi*.38);
            for(let i=0;i<4;i++) {
                world("digit_"+i,lean*.48+.116*wave(a-.21)-fan,.21*fold+(run?.165:0)+.06*i*fold,
                    amplitude*1.24*wave(a-.143-.012*i)-.379+hi*.44);
            }
            p.set("ear."+side,turn(.139*wave(a-.13)-(run?.42:move?.24:.054),0,sign*.117*wave(t+.18*sign)));
            p.set("ankle."+side,turn(.15*glide,0,sign*.124*wave(t)));
        }
        return p.frame;
    };
    const rate=pet.design.storm?1.086:1;
    return [
        take("trail_idle",.807*rate,24,t=>frame(t,"idle")),
        take("trail_walk",.626*rate,24,t=>frame(t,"walk")),
        take("trail_gallop",.414*rate,24,t=>frame(t,"run")),
        take("greeting",1.86*rate,42,t=>frame(t,"greeting")),
    ];
}
