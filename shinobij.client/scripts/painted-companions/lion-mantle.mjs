import { bind, interpolate, mix } from "./sculpt.mjs";
import { clasp } from "./ironwork.mjs";
import { sweepPath } from "./trail.mjs";

// The outer silhouette has a clear arc over the brow, then a cascade of
// long locks to the brisket. The skin under them turns with the neck.
export function lionMantle(s, pet, white, dy) {
    const {eye:[z,y],scale:f}=pet.head;
    const path=(points,sign=1)=>sweepPath(points.map(([a,b,d,r,w=r])=>
        [z+a*f,y+b*f,r*f,w*f,d*sign*f]));
    const paint=white?"ivory locks":"fire locks";
    const gold=white?"sun horn":"horn core";
    const mane=[[355,87,199,22],[388,46,211,55],[410,23,198,68],[426,11,181,73],
        [441,12,169,71],[455,12,151,68],[466,20,140,60],[482,30,126,53],[498,43,98,34]];
    s.sweep("lion_ruff",mane.map(([a,h,b,r])=>[a,dy+b+(white?0:21),a,dy+h+(white?0:21),r]),
        [[.61,"chest"],[2.8,"neck"],[5.19,"head"]],{
            sides:32,steps:4,distanceSteps:2,
            map:v=>s.wild(paint,.044+.91*Math.acos(v.c)/Math.PI,.95-.111*v.t),
            groom:{count:s.low?275:932,style:(t,c,l)=>t>1.4&&t<5.38?{
                along:-1,across:.31*l,length:17*f,lift:.211,spread:.166}:null},
        });
    const curl=white?
        [[-19,-23,23,9],[-21,-34,26,11],[-24,-46,32,10.6],[-33,-57,41,9.3],
            [-46,-68,49,7],[-53,-79,51,5.1],[-53,-90,48,3],[-47,-100,38,.18]]:
        [[-27,-19,21,12],[-31,-31,34,17],[-36,-43,47,15.8],[-36,-56,58,13.2],
            [-30,-68,61,10],[-24,-82,56,7],[-20,-94,49,4.1],[-21,-109,37,.24]];
    for(const sign of [-1,1]){
        s.sweep("horn",path(curl,sign),"head",{
            sides:18,steps:4,distanceSteps:2,
            shape(v){
                const k=1+.042*Math.cos(12*v.t)*Math.max(0,1-v.t/6);
                v.y=v.cy+(v.y-v.cy)*k;
                v.z=v.cz+(v.z-v.cz)*k;
                v.d=v.lateral+(v.d-v.lateral)*k;
            },
            map:v=>s.wild(gold,.05+.876*Math.acos(v.c)/Math.PI,.93-.124*v.t),
        });
        for(let i=0;i<9;i++){
            const u=i/8, angle=u*2.22-.08;
            const high=-Math.cos(angle), out=Math.sin(angle);
            // Cover the neck to either side of the ears, leaving their
            // centres visible. Each blade bows and curls back at its tip.
            const strand=(t,r)=>{
                const under=white?1:.61;
                const fall=t*t*(19+69*u)*under;
                const length=white?86+18*Math.cos(i*2.75)-54*u:72+13*Math.cos(i*1.78)-41*u;
                const center=2+high*(29+31*t)+fall-12*Math.sin(t*4);
                const side=out*(32+32*t+15*Math.sin(3*t))*(1-.19*u);
                return [-35-8*u-length*t+4*t*t,center,side,r,r*.94];
            };
            const rows=[strand(0,10),strand(.3,22),strand(.49,19),strand(.69,13),strand(.88,6),strand(1,.15)];
            s.sweep("cheek fan",path(rows,sign),i>6?[[0,"head"],[3,"neck"]]:"head",{
                sides:10,steps:3,
                map:v=>s.wild(i%3===0?(white?"ivory mane":"red mane"):paint,.5+.146*v.s+.164*v.c,.096+.158*v.t),
                groom:{count:46,style:(t,c,l)=>t>1.46&&t<4.2
                    ?{along:1,across:l*.31,length:12,lift:.24}:null},
            });
        }
        for(let i=0;i<5;i++){
            const q=i/4;
            const strand=(t,r)=>{
                const bend=Math.sin(t*Math.PI), arc=Math.sin(5*t-2*q), wave=Math.cos(2.48*i);
                if (white) return [-18-2*i-t*(52+11*wave)+14*q*bend,
                    -19+45*q+t*(28+54*q+12*wave)+7*arc,
                    29+17*t+16*bend+8*arc,r*1.07,r*.79];
                return [-12-3*i-t*(25+13*wave)+16*q*bend,
                    -13+37*q+t*(-38+96*q+9*wave)+8*arc,
                    28+(54-17*q+7*wave)*t+13*bend+6*Math.sin(7*t+4*q),r,r*.81];
            };
            const rows=[strand(0,7),strand(.26,11),strand(.51,13),strand(.77,7),strand(.9,3),strand(1,.12)];
            s.sweep("cheek fan",path(rows,sign),"head",{
                sides:12,steps:3,map:v=>s.wild(white?i%2?paint:"ivory mane":i<3?"fire locks":"red mane",
                    .46+.178*Math.sin(2.17*i)+.201*v.c,.1+.158*v.t),
                groom:{count:s.low?58:108,style:(t,c,l)=>t>1.33&&t<4.12
                    ? {along:1,across:.366*l,length:14,spread:.087,lift:.24}:null},
            });
        }
    }
    // Ribbons of flame or wind fold over the top of the sagittal crest.
    for(let i=-3;i<=3;i++){
        const u=i/3, wave=Math.sin(i*1.56);
        const rows=white?
            [[-13,-22,i*4,7],[-24,-37,i*5,12],[-44+5*wave,-52-6*wave,i*8+3,13],
                [-69,-61+9*wave,i*11+7,11],[-94,-60+11*wave,i*14,6],[-126+15*wave,-47+9*wave,i*17,.26]]:
            [[-16,-24,i*4,6],[-18,-39,i*6,11],[-23+13*u,-57,i*8+7,15],[-41+17*u,-76+9*wave,i*9+11,14],
                [-36+13*u,-99+21*u*u+12*wave,i*9-3,10],[-39,-116+34*u*u+13*wave,i*11-12,5],
                [-56+11*wave,-129+62*u*u+12*wave,i*14+10,.21]];
        s.sweep(white?"crown lock":"spirit crest",path(rows),"head",{
            sides:10,steps:3,map:v=>s.wild(white?"ivory mane":"sunfire",
                .51+.222*v.c+.22*wave,.93-.87*v.t/(rows.length-1)),
        });
    }
    const bib=white?[[428,128,36,47],[450,162,41,63],[449,191,39,68],[439,220,29,55],
        [444,246,21,34],[456,267,1,6]]:[[424,152,46,55],[453,166,45,67],
        [455,195,41,61],[454,221,36,48],[450,239,26,34],[457,264,2,3]];
    s.sweep("mantle",sweepPath(bib.map(([a,b,r,w])=>[a,dy+b,r,w])),
        [[1,"neck"],[3,"chest"]],{
            sides:28,steps:white?3:5,
            shape:white?undefined:v=>{
                // Raise the centre of each overlapping chest scale.
                // The chevron curves around both flanks of the gorget.
                const ridge=.5+.5*Math.cos(14.52*v.t+6.06*Math.abs(v.s));
                v.z+=Math.max(0,v.c)*(.72+2.46*ridge)*Math.min(1,5-v.t);
            },
            map:v=>s.wild(white?"ivory locks":"scarlet scales",.5+.47*v.s,.026+.185*v.t),
        });
    if(!white){
        clasp(s,()=>bind([[1,"neck"],[3,"chest"]],2),[498,dy+195,0],16.9,
            "topaz","gilt",[0,.264,.953],.906,"heartstone");
    }
    if(white) {
        for(let i=-3;i<=3;i++){
            const e=Math.abs(i)/3;
            const lock=(t,r)=>[469+12*Math.sin(t*4)-24*e-22*t*t,dy+126+t*(143-22*e),r,r*.95,i*(10+13*t)];
            s.sweep("beard",sweepPath([lock(0,8),lock(.24,15),lock(.49,22),lock(.76,13),lock(1,.19)]),
                [[.3,"neck"],[2.55,"chest"]],{sides:10,steps:3,map:v=>s.wild(paint,.5+.41*v.s,.044+.225*v.t)});
        }
        // Four-pointed gold chest star. The long drop follows the sternum.
        const star=[[170,.5],[190,5],[196,8],[199,26],[201,9],[206,5],[237,.23]];
        s.sweep("lodestar",star.map(([h,w])=>{
            const a=502-(h-190)*.37;
            return [a-10,dy+h,a+Math.min(8,w),dy+h,w];
        }),"chest",{sides:12,steps:1,map:v=>s.wild("sun horn",.5+.39*v.s,.071+.141*v.t)});
    }
}
// Three independently hinged bones carry both the fold and the flight
// feathers. A separated second bank overlaps each vane on the way down.
export function skyWings(s,dy) {
    for(const [side,sign] of [["L",1],["R",-1]]){
        const upper="wing_upper."+side, mid="wing_mid."+side, tip="wing_tip."+side;
        s.joint(upper,"chest",402,dy+132,sign*32);
        s.joint(mid,upper,343,dy-34,sign*71);
        s.joint(tip,mid,224,dy+70,sign*122);
        const joint=[[0,"chest"],[1.5,upper],[5,mid]];
        const arm=[[401,141,22,17,32],[379,117,34,23,51],[373,80,40,21,57],
            [364,6,34,21,67],[349,-30,27,21,78],[328,-46,18,18,82],[291,-31,8,7,89]];
        s.sweep("wing_arm",sweepPath(arm.map(([a,b,r,w,x])=>[a,dy+b,r,w,sign*x])),joint,{
            sides:16,steps:3,distanceSteps:2,
            map:v=>s.wild("wing covert",.12+.76*Math.acos(v.c)/Math.PI,.925-.132*v.t),
        });
        for(let layer=0;layer<2;layer++)for(let i=0;i<9;i++){
            const q=i/8;
            const width=(layer?17:22)*(1.06-.14*q);
            const length=(layer?.62:1)*(162+130*Math.sin(q*1.92+.12)+14*q);
            const vane=(t,r)=>{
                const z=359-39*q-length*t;
                const y=dy+99-143*q+(layer?.49:1)*t*(86-19*q)-17*Math.sin(t*2.95)*q+41*t*t;
                const x=58+26*q+layer*11+(42+80*q)*t+26*Math.sin(t*Math.PI);
                return [z,y+r*width,z,y-r*width,r*width*.293,sign*x];
            };
            const points=[vane(0,.35),vane(.24,.932),vane(.51,1.07),vane(.73,.83),vane(.93,.34),vane(1,.012)];
            s.sweep("primary",points,v=>bind([[0,upper],[.31,mid],[.87,tip]],mix(.019+.27*q,1-layer*.271,v.t/5)),{
                sides:10,steps:2,
                map:v=>s.wild("golden feather",.5+.47*v.c,.026+.951*(v.t/5)**.53),
            });
        }
        for(let i=0;i<9;i++){
            const q=i/8;
            const plume=(t,r)=>[367-37*q-(98+28*q)*t,dy+118-164*q+(46+3*q)*t,18*r,7*r,sign*(69+14*q+61*t)];
            const path=[plume(0,.3),plume(.22,1),plume(.6,1.09),plume(.88,.62),plume(1,.045)];
            s.sweep("lesser coverts",sweepPath(path),v=>bind([[0,upper],[.66,mid]],q*.61+.069*v.t),{
                sides:8,steps:2,map:v=>s.wild("wing covert",.5+.46*v.c,.033+.23*v.t),
            });
        }
    }
}

// A single serpentine shoulder and its own skull, looking forward along
// the lion's flank. Both anchors take the wind-up and recoil separately.
export function fireDragon(s,dy){
    const neck="flow_watch_C_1_1_0", skull="flow_watch_L_0_2_0";
    const x=166, z=432, y=dy+99;
    s.joint(neck,"chest",360,dy+132,54);
    s.joint(skull,neck,z-36,y-8,x);
    const arch=[[369,159,39,41,21],[337,108,48,42,48],[328,70,43,39,82],
        [344,46,40,39,119],[373,43,36,34,148],[398,68,31,31,164],[414,94,13,14,182]];
    s.sweep("dragon neck",sweepPath(arch.map(([a,b,r,w,d])=>[a,dy+b,r,w,d])),
        [[.78,"chest"],[2.66,neck],[4.28,neck],[5.83,skull]],{
            sides:24,steps:4,distanceSteps:2,
            map:v=>s.wild("shield scales",.5+.442*v.s,.049+.143*v.t),
        });
    const head=[[-54,-21,5,8,26,46,237],[-43,-32,11,20,49,34,240],[-27,-37,20,29,91,29,244],
        [-9,-36,26,34,151,64,246],[2,-27,28,32,172,89,247],[13,-16,29,25,193,116,249],
        [26,-7,31,20,222,148,258],[44,5,34,15,258,182,269],[51,11,33,13,280,201,269],
        [56,18,29,8,287,210,252],[57,20,25,2,289,213,243]];
    const key=i=>head.map((row,j)=>[j,row[i]]);
    const [u,hi,lo]=[4,5,6].map(key);
    s.sweep("dragon face",head.map(([a,b,c,w])=>[z+a,y+c,z+a,y+b,w,x]),skull,{
        sides:32,steps:4,distanceSteps:2,
        shape(v){
            const orbit=Math.exp(-(((v.t-4.11)/1.49)**2));
            const ridge=Math.exp(-(((v.c-.64)/.219)**2));
            v.d+=v.s*orbit*(5.32*ridge-1.73);
            v.z+=orbit*(8.12*v.s*v.s+5.41*ridge);
            v.y-=4.5*orbit*ridge;
        },
        map:v=>s.wild("wyrm side",(interpolate(u,v.t)-8)/297,
            (mix(interpolate(lo,v.t),interpolate(hi,v.t),.5+.498*v.c)-8)/297),
    });
    // The central sweep continues the nose up over the forehead.
    // The two outer banks fan clear of the eyes and lower jaw.
    const crest=(a,b,r,w)=>[z+a,y+b,r,w,x];
    s.sweep("dragon crest",sweepPath([crest(19,-9,2,5),crest(8,-19,9,16),crest(-7,-29,13,18),
        crest(-22,-45,9,14),crest(-32,-63,4,7),crest(-36,-78,.3,.3)]),skull,{
        sides:12,steps:3,map:v=>s.wild("horn core",.49+.377*v.s,.969-.172*v.t),
    });
    for(const sign of [-1,1]) for(let i=0;i<3;i++){
        const horn=(t,r)=>[z+2-t*(47+11*i),y-14+12*i-(88-23*i)*t+9*Math.sin(3*t),r,r*.85,
            x+sign*(14+(23+9*i)*t+4*i)];
        const path=[horn(0,8),horn(.21,13),horn(.44,12),horn(.82,5),horn(1,.15)];
        s.sweep("dragon horn",sweepPath(path),skull,{
            sides:10,steps:3,map:v=>s.wild("horn core",.5+.445*v.s,.914-.207*v.t),
        });
    }
    for(let i=0;i<5;i++){
        const [a,b,r,,d]=arch[i+1];
        const flare=(t,w)=>[a-6-36*t,dy+b-r*.37-t*(32+i*2),w,.8*w,d+22*t];
        s.sweep("scale",sweepPath([flare(0,8),flare(.28,14),flare(.69,11),flare(1,.15)]),
            ()=>bind([[.78,"chest"],[2.66,neck],[4.28,neck],[5.83,skull]],i+1),{
                sides:10,map:v=>s.wild("horn core",.52+.412*v.c,.1+.27*v.t),
            });
    }
}
