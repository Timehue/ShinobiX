import { clasp } from "./ironwork.mjs";
import { bow, cloth, guard } from "./companion-silk.mjs";
import { sweepPath } from "./trail.mjs";
import { interpolate, smooth } from "./sculpt.mjs";

// Front painting coordinates on the seal sheet. Give the pup its rounder
// forehead and the adult a long bridge and a slight smile under the nose.
const faces = {
    "starter-water":   [190,186,119,234,276,321,1.076],
    "starter-water-r": [182,177,119,234,271,329,.986],
    "starter-water-l": [185,202,118,256,296,338,1.058],
    "rare-31":         [188,179,133,219,259,319,1.013],
};

export function sealFace(s, pet) {
    const [cx,level,pupil,nose,lip,chin,dome]=faces[pet.id];
    const ice=pet.id==="rare-31",young=pet.id==="starter-water";
    const last=pet.design.ocean;
    const lift=last?2.163:0;
    const skin=ice?"brine":"seal white";
    const profile=[[-52,46],[-19,level-58],[0,level],[12,nose],[31,lip],[55,chin]];
    const { eye:[ex, ey], scale:f } = pet.head;
    const build = rows => rows.map(([y,back,front,w])=>
        [ex+back*f,ey+y*f,ex+front*f,ey+y*f,w*f]);
    // Row 11 is the seam at the front of the lower lip. The cast socket
    // stays on that seam at either mesh density.
    const head = [
        [-49,-38,-36,1],[-46,-56,-17,18],[-39,-69,-4,31],
        [-29,-78,6,41],[-16,-85,14,48],[-5,-87,17,51],
        [2,-87,19,52],[7,-86,25,52],[13,-84,31,51],
        [20,-81,33,49],[26,-77,31,46],[31,-73,27,43.9],
        [33,-71.88,25,43.02],[38,-69,23,40.87],[45,-65,15,38],
        [52,-61,3,31],[61,-55,-8,23],[67,-41,-24,9],
    ].map(([y,b,z,r])=>[Math.min(0,y)*dome+Math.max(0,y), b, z, r*dome]);
    s.sweep("skull",build(head),"head",{
        sides:52, steps:4, distanceSteps:2, chart:"skull",
        shape(p) {
            const y=(p.y-ey)/f, x=Math.abs(p.d)/f;
            const lip=Math.exp(-(((y-20)/11)**2))*smooth((p.c-.42)/.5);
            const brow=Math.exp(-((y+10+.253*(x-22))**2/34+(x-24)**2/218));
            p.z+=f*(lip*(5.72*Math.sin(Math.min(1,x/31)*Math.PI)-1.21)+4.31*brow*smooth(p.c));
            // The adult grows into a flatter, longer, upturned muzzle. Keep the
            // pupils and lip UVs on their original rows and move the nose with it.
            if(last) {
                const reach=smooth((y+6)/18)*smooth(p.c)*smooth((63-y)/31);
                p.z+=f*9*reach;
                p.lift=lift*reach;
                p.y-=f*p.lift;
                p.d*=1-.097*smooth((y+9)/33);
            }
            if(young)p.z-=f*8.39*smooth((y-2)/14)*smooth(p.c)*smooth((52-y)/18);
        },
        map(p, nape) {
            const x=Math.abs(p.d)/f, y=(p.y-ey)/f+(p.lift??0);
            if(nape)return s.wild(skin,.46+.39*p.c,.051+.052*p.t);
            const arc=Math.acos(p.c);
            const span=(cx-pupil)/.484;
            const cap=158-46*smooth((y-36)/16)-91*smooth((-y-9)/26);
            const ratio=span*(1+.037*smooth((y-9)/19));
            return s.wild("en face",(cx-Math.min(cap,arc*ratio))/362,(interpolate(profile,last?y*(1-.17*smooth(1-Math.abs(y)/14)):y)+.053*x)/362);
        },
        blend(p) {
            const arc=Math.acos(p.c);
            const y=(p.y-ey)/f;
            return Math.max(smooth((arc-.8)/.271),smooth((p.t-13.7)/1.38),
                smooth((arc-.366)/.41)*smooth((y-29)/12),smooth((3.194-p.t)/1.34));
        },
        groom:{count:434, style:(t,c,x)=>t>3.8&&t<13.8&&c<.39
            ? {along:.61,across:.49*x,length:5.4*f,lift:.17} : null},
    });
    s.sweep("nose",build([
        [6.2,21,27,2],[7.8,22,32,8],[10.2,24,35,9.5],
        [13.7,26,36,8.1],[17.7,27,35,4],[19,28,33,.8],
    ].map(([y,z,b,r])=>[y-lift,z+(last?8:young?-5:0),b+(last?9:young?-6:0),r])),"head",{
        sides:24,steps:3,
        map:v=>s.wild("en face",(cx+v.d/f*(ice?1.46:2.025))/362,
            (nose+((v.y-ey)/f-(12-lift))*(ice?1.047:1.609))/362),
    });
    if(!ice) {
        const band=[[-39,-71,-1,32],[-38,-79,5,41],[-34,-84,9,46],
            [-30,-88,11,49],[-26,-90,11,51],[-23,-91,16,54],
            [-17,-93,18,55],[-14,-92,18,54],[-13,-81,9,48]];
        s.sweep("headband",build(band),"head",{
            sides:48,steps:3,distanceSteps:2,
            shape(v){
                v.y+=f*(3.45*(1-v.c)-2.62*v.s+1.86*Math.sin(v.a*3+v.t*.51));
                v.z+=f*(1.91*v.c+1.65*v.s*v.s);
                v.d*=young?1.108:1.044;
            },map:v=>s.wild("blue hem",.048+.911*Math.acos(v.c)/Math.PI,.031+.117*v.t),
        });
        guard(s,ex-4.443*f,ey+4.114*f,1.064*f,.529,"wave scroll",3.81);
        if(last)cheekFins(s,ex,ey,f);
        else bow(s,"head",[ex-f*74,ey-18*f,-f*(young?44:47)],f,["cobalt","cobalt"],young?53:72,young?-23:8,-1);
        return;
    }
    for(const sign of [-1,1]) {
        const at=(z,y,x,r)=>[ex+f*z,ey+f*y, f*r,f*r,sign*x*f];
        const tooth=[at(21,21,18,6.7),at(28,26,18,6.9),at(29,33,18,6.2),
            at(29,47,19,4.58),at(28,63,19,2.93),at(26,78,19,.09)];
        s.sweep("sabre",sweepPath(tooth),"head",{
            sides:16,steps:3,map:v=>s.wild("pack ice",.526+.237*v.s,.076+.143*v.t),
        });
        for(let i=0;i<4;i++){
            const blade=(u,w)=>at(-12-(79+i*7)*u,11+12*i+(13+3*i)*u-8*Math.sin(4.9*u),33-1.84*i+(36-i*4)*u,w);
            s.sweep("cheek fan",sweepPath([blade(0,9),blade(.234,12),blade(.514,14),blade(.692,11),blade(.896,4),blade(1,.17)]),
                "head",{sides:14,steps:3,map:v=>s.wild("brine",.539+.401*v.c,.051+.176*v.t)});
        }
    }
}

// White mask framed by fins that flare away from the jaw into the
// streamers. Seat each ray on the cheek to keep the whiskers free.
function cheekFins(s,ex,ey,f){
    for(const sign of [-1,1])for(let i=0;i<3;i++){
        const ray=(t,r)=>[ex+f*(-19-i*4-(81-i*13)*t),
            ey+f*(4+i*14+(21+i*9)*t+7*Math.sin(Math.PI*t)),
            f*r,f*r*.544,sign*f*(42-i*3.3+15*t+7*Math.sin(Math.PI*t))];
        const blade=[ray(0,5),ray(.22,13),ray(.427,15),ray(.672,11),ray(.89,5.4),ray(1,.16)];
        s.sweep("gill fan",sweepPath(blade),"head",{
            sides:16,steps:3,
            map:v=>s.wild(i===0?"surf fins":i===2?"blue fold":"lagoon scales",.504+.433*v.c,.064+.17*v.t),
        });
    }
}

export function sealCollar(s,pet){
    const [z,y,r,slope]=pet.design.collar;
    if(pet.id==="rare-31") {
        // A short pair of ice blades protects the throat beneath the
        // whiskers. They meet just below the lower ends of the sabres.
        for(const sign of [-1,1]) {
            const arc=(t,w)=>[z+r*(1.051-1.52*t),y+r*(1.011-.936*t),
                .197*r*w,.172*r*w,sign*r*(.09+1.134*t+.25*Math.sin(t*Math.PI))];
            const ridge=[arc(0,.69),arc(.257,1),arc(.521,1.343),arc(.71,1.167),
                arc(.935,.948),arc(1.136,.021)];
            s.sweep("frost collar",sweepPath(ridge),"neck",{
                sides:18,steps:3,
                split:(p,q)=>p.c+q.c< -1.66||p.t>=4,
                map:(p,rim)=>s.wild(rim?"quicksilver":"pattern steel",.46+.391*p.c,.05+.179*p.t),
            });
        }
        clasp(s,"neck",[z+1.062*r,y+1.038*r,0],.269*r,"sky crystal","quicksilver",[0,.631,1]);
        return;
    }
    s.joint("scarf","neck",z,y);
    const at=(h,w)=>[z-r*(w+h*slope),y+r*(h-w*slope),
        z+r*(w-h*slope),y+r*(h+w*slope),r*w];
    const folds=[at(-.374,.947),at(-.308,1.155),at(-.163,1.224),at(-.059,1.167),
        at(.021,1.248),at(.163,1.221),at(.244,1.179),at(.285,1.233),at(.394,1.182),at(.402,.979)];
    s.sweep("kerchief",folds,[[0,"neck"],[5.37,"scarf"]],{
        sides:44,steps:3,distanceSteps:2,
        shape(v) {
            const t=v.t/9, point=(1-Math.abs(v.s))*Math.max(0,v.c);
            v.y+=r*(.631*t*point+.048*Math.sin(5*v.a+v.t*.727)-.046*v.s);
            v.z+=r*(.114*t*point-.018*v.c);
            v.d+=v.s*r*(.044*Math.sin(v.t*1.61+v.s*3));
        },
        split:v=>v.t>7&&v.t<8,
        map:(v,rim)=>rim?s.wild("blue hem",.048+.896*Math.acos(v.c)/Math.PI,.51+.39*v.s):cloth(s,"cobalt",9)(v),
    });
    const pup=pet.id==="starter-water";
    clasp(s,"scarf",[z+.892*r,y+r*(.376+.983*slope),-.76*r],r*(pup?.196:.264),
        pup?"moonstone":"sky crystal",pup?"quicksilver":"gilt",[-.63,.327,.834]);
}
