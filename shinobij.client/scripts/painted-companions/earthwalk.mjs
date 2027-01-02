import { bind, curve, mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// Rings run from the nape through the widest point of the cheek to the
// nostrils. Each length has its own dorsal and ventral outline, keeping
// the full depth of the lower jaw where it passes under the eye.
const profile = {
    armadillo: {
        upper:[-6,-28,-43,-49,-51,-49,-41,-28,-14,-5,4,12,17,20,24,26],
        lower:[7,24,34,39,42,43,42,40,38,36,36,36,36,35,33,29],
        width:[4,28,38,45,47,46,42,35,28,23,19,15,11,8.6,5.7,1.61],
        tip:77,eye:[102,208],end:[182,333], side:[212,214,51,272],
    },
    pangolin: {
        upper:[-9,-31,-44,-50,-51,-48,-42,-31,-16,-6,4,12,17,21,24,26],
        lower:[8,23,33,39,42,43,42,40,38,36,36,37,38,37,34,30],
        width:[4,28,38,45,47,46,43,37,30,24,20,16,13,10,7,1.63],
        tip:64,eye:[112,207],end:[183,335],side:[214,212,64,262],
    },
    aardvark: {
        upper:[-9,-29,-42,-48,-50,-47,-40,-29,-14,-4,7,14,17,14,15,24],
        lower:[7,23,32,40,43,43,42,41,38,37,37,39,39,41,39,31],
        width:[4,27,39,45,47,46,43,37,30,24,19,15,13.4,14.8,14,3.7],
        tip:78,eye:[98,176],end:[183,335],side:[190,177,61,256],
    },
};
const bridge=[-89,-82,-70,-56,-42,-29,-17,-6,6,.27,.519,.736,.87,.954,.993,1];
const farSide=(v,z,f)=>Math.max(-90,(v.z-z)/f);
export function slenderSkull(s,pet,look) {
    const { eye:[z,y],scale:f }=pet.head;
    const { upper,lower,width,tip,eye:[pupil,eyeY],end:[cx,chin],side:[temple,lid,back,jaw] }=profile[look.reach];
    const disc=look.reach==="aardvark", leafy=look.reach==="pangolin";
    const rows=bridge.map((a,i)=>{
        const at=z+f*(i<9?a:tip*a);
        return [at,y+f*lower[i],at,y+f*upper[i],width[i]*f*look.width];
    });
    s.sweep("skull",rows,"head",{
        chart:"skull",sides:56,steps:4,distanceSteps:2,
        shape(v){
            const a=farSide(v,z,f),h=(v.y-y)/f;
            const orbit=(a+3)/17, fold=(h+.285*(a+6))/9;
            const lid=Math.exp(-orbit*orbit-fold*fold);
            const brow=Math.exp(-orbit*orbit-(fold+1.36)**2);
            v.d*=1+.056*lid+.023*brow;
            v.y-=2.86*f*brow;
            v.z+=f*(2.94*lid+.84*brow);
        },
        map(v,side){
            const a=farSide(v,z,f),h=(v.y-y)/f,t=v.t;
            if(side) {
                const u=mix(back,temple-52,smooth((a+85)/69));
                const level=mix(lid-.51*(jaw-lid),jaw,Math.max(0,Math.min(1,(h+28)/61)));
                return s.wild("profile",u/362,level/362);
            }
            const snout=smooth((t-8.24)/4.39);
            const spread=(cx-pupil)*Math.max(.048,1-(a+1.7)/(leafy?32.6:34.8));
            const x=mix(spread,Math.abs(v.d)/f*(disc?1.94:1.39),snout);
            const crown=eyeY+(disc?2.865:2.848)*h+.28*(a+2);
            const nasal=mix(eyeY+20,disc?302:chin-23,smooth((t-7.68)/5.75));
            const line=mix(crown,nasal+Math.acos(v.c)*4.63,snout);
            const ceiling=chin-25-.476*x;
            return s.wild("en face",Math.max(cx-122,cx-x)/362,Math.max(38,Math.min(ceiling,line))/362);
        },
        blend:v=>smooth((6.17-v.t)/1.618),
        overlay(v) {
            if(disc&&v.t>12.18) {
                const u=.505+.00618*v.d/f;
                const w=.918+.00264*((v.y-y)/f-27);
                return [...s.wild("en face",u,w),smooth((v.t-12.96)/.383)];
            }
            const mark=leafy?"agate":look.locks;
            const cap=smooth((v.c-.491)/.369)*smooth((8.45-v.t)/1.21);
            return [...s.wild(mark,.04+.91*v.t/15,.076+.846*Math.acos(v.c)/Math.PI),
                Math.max(smooth((3.03-v.t)/1.86),cap)];
        },
    });
    for(const side of [-1,1]){
        const [a,h,r,w]=disc?[.997,27,3.39,6.44]:[.985,26.4,1.77,4.57];
        const rim=(u,k)=>[z+f*(tip*a-r*k),y+f*(h+r*u),z+f*(tip*a+r*.62*k),y+f*(h+r*u),
            f*r*.85*k,side*f*(w-.45*u)];
        s.sweep("nostril",[rim(-1.29,.11),rim(-.59,.86),rim(.13,1),rim(.94,.74),rim(1.23,.11)],"head",
            {sides:12,steps:2,map:v=>s.wild(look.nostril,.52+.163*v.s,.22+.142*v.t)});
    }
}

// Unlike a rigid tapered muzzle, the tapir's short trunk curls below its
// chin. Move the tip on the lip joint while its bridge stays on the skull.
export function trunk(s,pet,look) {
    const {eye:[z,y],scale:f}=pet.head;
    const rows=[[-19,6,29,26],[2,6,26,25],[22,8,23,22],[41,14,20,20],
        [56,24,17,18],[65,38,14,15],[67,49,11,13],[65,54,7,10],[64,56,.6,4]];
    const line=rows.map(([a,h,d,w],i)=>{
        const base=1-smooth((i-1)/4);
        return [z+a*f,y+f*(h+base*9),f*d*(1-.121*base),f*w*(1-.27*base)];
    });
    s.joint("lip","head",z+f*18,y+f*8);
    s.sweep("trunk",sweepPath(line),[[1,"head"],[5.4,"lip"]],{
        sides:28,steps:4,distanceSteps:2,
        map:v=>s.wild("profile",.059+v.t/8*.318,.352+.25*Math.acos(v.c)/Math.PI),
        shape:v=>{v.y+=v.s*v.s*f*1.32*Math.sin(v.t*.74);},
    });
    for(const side of [-1,1]){
        const row=(d,r)=>[z+f*(67-r),y+f*(51+d),z+f*(67+r),y+f*(51+d),f*r*.933,side*f*5.3];
        s.sweep("nostril",[row(-2.31,.4),row(-1,2.11),row(.64,2.39),row(2.43,.52)],"lip",
            {sides:10,steps:3,map:v=>s.wild(look.nostril,.52+.163*v.s,.24+.141*v.t)});
    }
}

// Fit the segmented mantle to the same elliptical ribs and bones as the
// torso. An armadillo flexes between bands, while each pangolin scale
// overlaps its neighbour towards the rump.
export function earthMantle(s,look,frame,profile) {
    const {hip:[a],shoulder:[b]}=frame;
    const spine=z=>bind([[a,"pelvis"],[(a+b)*.5,"spine"],[b,"chest"]],z);
    if(look.plates==="rings"){
        const gaps=[.71,3.56,4.41,5.15,5.82,6.55,7.29,8.14,10.171];
        for(let i=1;i<gaps.length;i++){
            const from=gaps[i-1],to=gaps[i];
            const shell=(u,k)=>{
                const [z,y,r,w]=curve(profile,mix(from,to,u));
                return [z,y+r*k,z,y-r*k,w*1.179*k];
            };
            const cut=1.488;
            const stations=[[0,.89],[.033,1.112],[.091,1.186],[.202,1.217],[.5,1.244],
                [.821,1.247],[.965,1.208],[1,1.173],[1,1.118]];
            s.sweep("mantle",stations.map(([u,k])=>shell(u,k)),v=>spine(v.z),{
                sides:22,steps:2,distanceSteps:1,start:-cut,arc:cut*2,
                shape(v){
                    v.z-=v.c*v.c*13+4;
                    v.y-=3.11*v.c;
                    const edge=smooth((Math.abs(v.a)-cut+.187)/.187);
                    v.d*=1-.284*edge;
                    v.y+=4.12*edge;
                },
                split:v=>v.t<1||v.t>=7,
                map:(v,edge)=>s.wild(edge?"gold":"sand shell",
                    .05+.892*v.t/8,.052+.884*Math.abs(v.a)/cut),
            });
        }
    }else if(look.plates==="leaves"){
        for(let row=0;row<7;row++){
            const rib=1.67+row*1.268;
            for(let col=-3;col<=3;col++){
                const angle=col*.435+(row%2?.084:-.084);
                const [z,y,r,w]=curve(profile,rib-.163*Math.abs(col));
                const arc=Math.cos(angle), d=Math.sin(angle);
                const scale=(u,k)=>{
                    const a=z+27-75*u;
                    const extent=.97+u*.24+.163*Math.sin(u*2.74);
                    const b=y-arc*r*extent;
                    return [a-4*k,b+9*k,a+5*k,b-9*k,k*(21+7*arc),d*w*extent*1.08];
                };
                s.sweep("mantle",[scale(0,.55),scale(.287,.967),scale(.534,1.033),
                    scale(.76,.708),scale(.928,.286),scale(1,.044)],v=>spine(v.z),{
                    sides:10,steps:2,distanceSteps:1,
                    shape(v){
                        const l=v.d-v.lateral;
                        v.d=v.lateral+l*arc;
                        v.y+=l*d;
                        v.z+=.25*Math.abs(l);
                    },
                    map:v=>s.wild((row+col)%4===0?"gilt scale":"agate",.45+.21*v.s+.091*d,.115+.139*v.t),
                });
            }
        }
    }else if(look.crystal||look.saddle){
        // Low slate ridges and the little amethysts at their roots sit
        // above the back only. The side panels remain visible in profile.
        for(let i=0;i<6;i++){
            const [z,y,r]=curve(profile,2.45+i*1.12);
            const h=look.saddle?26+8*Math.sin(i*.81):16+9*Math.cos(i*1.25);
            const line=(u,d)=>[z-u*18,y-r-h*u,d,d*1.46,0];
            s.sweep("mantle",sweepPath([line(-.611,12),line(.21,21),line(.47,17),line(.91,10),line(1,1)]),
                v=>spine(v.z),{sides:10,steps:3,map:v=>s.wild(look.crystal?"frost":"stone",.5+.41*v.s,.048+.228*v.t)});
        }
    }
}

// Each ring continues the taper and takes its own set of tail weights.
export function scaleTail(s,rows,skin,look){
    const n=rows.length-1, rings=look.plates==="rings";
    const count=rings?9:11;
    for(let i=0;i<count;i++){
        const t=mix(.951,n-.58,i/(count-1));
        const path=(u,k)=>{
            const [a,h,w]=curve(rows,Math.max(.14,Math.min(n,t+(u-.42)*n/(count-1))));
            return [a,h,w*k,w*k,0];
        };
        s.sweep("tail_scale",sweepPath([path(0,.89),path(.12,1.125),path(.472,1.14),
            path(.842,rings?1.101:1.163),path(.973,.831)]),v=>bind(skin,t+(v.t/4-.42)*n/(count-1)),{
            sides:16,steps:2,distanceSteps:1,
            shape(v){
                if(!rings) {
                    const rise=(.42+.58*Math.cos(6*v.a+Math.PI*i))*(v.t/4)**2;
                    v.z-=rise*(12-8*i/count);
                    v.y-=rise*v.c*4;
                }
            },
            split:rings?v=>v.t<1:null,
            map:(v,edge)=>s.wild(rings?edge?"gold":"sand shell":i%2?"gilt scale":"agate",
                .1+.79*Math.acos(v.c)/Math.PI,.083+.189*v.t),
        });
    }
}
