import { jointGuard } from "./joint-guard.mjs";
import { clasp } from "./ironwork.mjs";
import { sealFace } from "./sea-face.mjs";
import { reefDress } from "./reef-dress.mjs";
import { reefFace } from "./reef-face.mjs";
import { whiskers } from "./feline.mjs";
import { paddle } from "./strand.mjs";
import { sweepPath } from "./trail.mjs";
import { bind, curve, mix } from "./sculpt.mjs";

export const bill=[
    [-103,-4,29,13],[-84,-22,41,37],[-62,-34,45,47],[-45,-38,42,42],[-28,-32,38,41],
    [-15,-26,36,34],[0,-21,33,29],[11,-12,32,26],[24,-6,32,21],[34,1,34,18],
    [42,3,35,17],[47,6,31,14],[50,9,23,9],[51,13,19,.7],
];

export function seaCrown(s,pet){
    const d=pet.design;
    if(d.seal){
        sealFace(s,pet);
        whiskers(s,pet);
    }else reefFace(s,d);
    for(const [side,sign] of [["L",1],["R",-1]]){
        if(d.seal)paddle(s,d,side,sign,true,"lagoon scales");
        if(d.claws)seaTalons(s,d,side,sign);
        if(d.antler)antlers(s,d,sign);
        streamers(s,d,sign,side);
        caudal(s,d,sign,side);
    }
}

// The two swept collars are fitted to the same moving surface as the
// throat scales. Their points dip at the sternum and climb over the arms.
export function tideMantle(s,row,skin){
    for(let i=1;i>=0;i--){
        const top=14.02-i*.743;
        const part=(t,r)=>row(top-1.114*t,r);
        const arc=1.754*Math.PI;
        const rows=[part(0,.922),part(.11,1.131),part(.214,1.186),part(.498,1.153),
            part(.753,1.209),part(.92,1.238),part(1,1.191),part(.971,.994)];
        s.sweep("tide mantle",rows,p=>skin(p.other[0]),{
            sides:40,steps:3,arc,start:Math.PI-arc*.5,
            shape(v) {
                const u=v.other[0],a=Math.abs(v.a-Math.PI);
                const peak=Math.max(0,1-a/1.593);
                const t=u-(.57+.046*v.t)*peak+.183*Math.sin(a*2.693);
                const ring=row(t,v.radius/row(u,1)[4]+.074*Math.sin(a*2));
                v.z=mix(ring[0],ring[2],(1+v.c)*.5);
                v.y=mix(ring[1],ring[3],(1+v.c)*.5);
                v.d=ring[4]*v.s;
                v.other=[t];
            },
            split:v=>v.t<1||v.t>=5,
            map:(v,rim)=>s.wild(rim?"gilt":i?"wave scroll":"blue steel",
                .044+.91*Math.abs(v.a-Math.PI)*2/arc,.049+.124*v.t),
        });
    }
    const u=12.831,[z,y]=row(u,1.216);
    clasp(s,()=>skin(u),[z,y,0],17.9,"sky crystal","gilt",[0,.568,1],.826);
}

export function tide(pet,p,turn,wave,t,move,run,hi){
    const d=pet.design;
    for(const [side,sign] of [["L",1],["R",-1]]){
        const beat=move?wave(t+.25*sign):wave(t-.139);
        const sweep=wave(t-.065+.25*sign);
        if(d.seal||d.claws){
            const spread=d.seal?.189:.038;
            p.set("front_upper."+side,turn((move?.274:.092)*beat+hi*.429,sign*(spread+.082*sweep),sign*(spread+hi*.31)));
            p.set("front_lower."+side,turn((run?-.233:-.098)*sweep+.33*hi,0,sign*.163*beat));
            p.set("front_paw."+side,turn((d.seal?.241:.119)*wave(t+.282*sign),sign*.071*beat));
        }
        p.set("ribbon."+side,turn(.074*beat,(move?.149:.061)*wave(t-.115),.138*sweep));
        p.set("ribbon_tip."+side,turn(.131*wave(t-.148),.183*wave(t-.361),.129*sweep));
        p.set("flipper."+side,turn(.183*wave(t+.238),sign*.138*beat,.111*wave(t+.197)));
    }
}

// Swept brow ridge and a branched pair of antlers. Branches taper
// inside the parent beam and share its head joint, including on a bow.
export function antlers(s,d,sign){
    const [ex,ey,,,f]=d.brow,[x,y,w,h]=d.antler;
    const profile=(z,b,r,l)=>{
        // The tidal horns rise like coral. The longer lunar pair cup the
        // open sky. Apply the bend equally to the main beam and its tines.
        const coral=d.ocean && d.claws;
        const arch=d.flowing ? Math.max(0,-z-88)/165 : 0;
        const span=coral?.73:1;
        const height=coral?1.57:1;
        return [ex+z*f*span,ey+(b*height-66*arch**3)*f,r*f*(coral?1.39:1),r*f*.859,f*l*sign];
    };
    const beam=[profile(-21,-10,6,18),profile(-29,-24,12,28),profile(-53,-39,14,38),
        profile(-86,-47,12,51),profile(-119,-52,9,67),profile(-156,-66,7,71),
        profile(-193,-67,6,73),profile(-223,-63,4,69),profile(-244,-71,2.8,61),profile(-253,-87,.31,52)];
    const prong=[profile(-90,-43,5,51),profile(-111,-58,9,58),profile(-122,-74,6,57),
        profile(-142,-85,5,56),profile(-181,-89,2.7,45),profile(-198,-98,.13,35)];
    const bud=[profile(-61,-32,5,38),profile(-75,-46,7,44),profile(-89,-54,5,43),profile(-104,-77,.24,38)];
    for(const points of [beam,prong,bud]){
        const span=points.length-1;
        s.sweep("antler",sweepPath(points),"head",{
            sides:18,steps:3,shape:p=>{
                p.y+=f*.863*Math.sin(6.217*p.t+1.24*p.c);
                p.d+=f*.65*Math.cos(4.17*p.t+2.723*p.a);
            },
            map:p=>s.wild("silver throat",.5+.42*p.c,.078+.856*p.t/span),
        });
    }
    for(let j=0;j<4;j++){
        const row=(t,r)=>profile(9-17*j-t*(54+j*9),-7-5*j-31*t,r,13+4*j+t*18);
        s.sweep("brow crest",sweepPath([row(0,3),row(.261,8),row(.578,6),row(1,.17)]),"head",{
            sides:10,steps:2,map:p=>s.wild(reefDress[d.id].skin,.5+.414*p.c,.067+.28*p.t),
        });
    }
}

function streamers(s,d,sign,side){
    const [ex,ey,,,f]=d.brow;
    const look=reefDress[d.id];
    const base="ribbon."+side,tip="ribbon_tip."+side;
    s.joint(base,"head",ex-83*f,ey,sign*36*f);
    s.joint(tip,base,ex-187*f,ey+12*f,sign*62*f);
    if(d.seal){
        const points=[[-27,1,8,24],[-46,-4,15,30],[-69,-14,29,41],[-88,-24,26,50],
            [-101,-37,17,55],[-110,-53,9,53],[-115,-75,.34,45]];
        const ear=sweepPath(points.map(([z,q,r,l])=>[ex+z*f,ey+q*f,r*f,r*.353*f,sign*f*(l-.292*z)]));
        s.sweep("ear",ear,[[0,"head"],[6,base]],{
            sides:24,steps:4,shape:p=>{p.z+=f*(2.12*Math.cos(p.c*14.1)*p.t/6);},
            map:p=>s.wild(look.skin,.553+.399*p.c,.073+.137*p.t),
        });
    }
    const count=d.seal?2:d.flowing?5:4;
    for(let i=0;i<count;i++){
        const z=ex-f*(d.seal?72:50+i*5),q=ey+f*(d.seal?-4-i*8:2+i*14);
        const len=d.seal?(i?196:253):d.flowing?261-14*i:206-24*i;
        const dy=d.seal?(i?-18:33):d.flowing?16+19*i:10+18*i;
        const ring=(t,r)=>{
            const wave=Math.sin(2.496*Math.PI*t+i*1.81);
            const curl=Math.sin(5.343*t-.667*i);
            const drift=d.flowing ? 61*Math.sin(3.57*t)*t - 84*t*t : d.claws ? (21*i-44)*t : 0;
            const width=d.claws ? 1.19 : d.flowing ? .911 : .817;
            return [z-f*len*t,q+f*(dy*t-19*curl+11*wave+drift),f*r*width,f*r*.49,
                sign*f*(29+5*i+62*t+curl*16*t)];
        };
        const rows=[ring(-.074,8),ring(.071,17),ring(.218,20),ring(.352,18),ring(.544,14),ring(.73,13),
            ring(.85,8),ring(.951,4),ring(1,.23)];
        s.sweep("streamer",sweepPath(rows),[[0,i<2?"head":"neck"],[3.037,base],[6.601,tip]],{
            sides:22,steps:3,
            shape:p=>{p.y+=f*2.126*Math.cos(p.c*7.66+p.t*.452);},
            map:p=>s.wild(d.seal ? i?"blue fold":"brine":i%3===1?look.mane:look.skin,
                .51+.414*p.c,.044+.112*p.t),
        });
    }
}

function caudal(s,d,sign,side){
    const [z,y,r]=d.line[0];
    const name="flipper."+side;
    s.joint(name,"tail_flex_9",z,y,r*.249*sign);
    const section=(t,a,b,l)=>{
        const dz=(d.flowing?126:d.seal?93:152)*t*t;
        return [z-r+dz,y+(1-t)*r-(d.seal?63:94)*t+21*t*t*t,
            a,b,sign*(r*.484+l*t)];
    };
    const rows=[section(-.119,13,9,12),section(.078,21,13,21),section(.294,27,17,37),
        section(.492,29,16,49),section(.677,24,13,68),section(.857,13,8,79),
        section(.943,6,4,82),section(1,.3,.4,83)];
    s.sweep("fluke",sweepPath(rows),[[0,"tail_flex_9"],[3.871,name]],{
        sides:32,steps:4,
        shape:p=>{
            const fin=Math.sin(15.33*p.c+1.316*p.t)*Math.sin(p.t*.44);
            p.y+=4.937*fin;
            p.d+=2.464*fin*p.s;
        },
        map:p=>s.wild(reefDress[d.id].mane,.509+.434*p.c,.042+.127*p.t),
    });
}

export function seaTalons(s,d,side,sign){
    const [x,y,l,k,b,z,q,r]=d.forearm??[463,790,54,453,827,512,857,25];
    const upper="front_upper."+side,lower="front_lower."+side,hand="front_paw."+side;
    s.joint(upper,"chest",x,y,sign*l);
    s.joint(lower,upper,k,b,sign*l*1.348);
    s.joint(hand,lower,z,q,sign*l*1.44);
    const ring=(x,y,w,o)=>[x,y,w*r,r*w*.944,l*o*sign];
    const arm=[ring(x+5,y-4,.696,.391),ring(x,y,1.129,1),ring(mix(x,k,.45),mix(y,b,.548),1.212,1.176),
        ring(k,b,.831,1.348),ring(mix(z,k,.57),mix(b,q,.48),.771,1.388),ring(z,q,.532,1.44),
        ring(z+r*.127,q+r*.49,.629,1.435),ring(z+r*.14,q+r*.712,.178,1.436)];
    const line=sweepPath(arm);
    const bones=[[0,"chest"],[1.414,upper],[3.441,lower],[5.531,hand]];
    const ice=reefDress[d.id].bracer;
    if(ice)jointGuard(s,"tide sleeve",line,bones,ice,3.299,4.624);
    if(d.claws){
        const rim=(t,k)=>{
            const [a,h,b,v,w,l]=curve(line,t),u=.5*(1-k);
            return [mix(a,b,u),mix(h,v,u),mix(b,a,u),mix(v,h,u),w*k,l,t];
        };
        const rows=[rim(3.283,.89),rim(3.346,1.432),rim(3.47,1.471),rim(3.907,1.213),
            rim(4.37,1.202),rim(4.41,1.42),rim(4.61,1.396),rim(4.673,.921)];
        s.sweep("tide sleeve",rows,p=>bind(bones,p.other[0]),{
            sides:18,steps:3,
            split:p=>p.t<2||p.t>=5,
            map:(p,edge)=>s.wild(edge?"gilt":"wave scroll",.5+.456*p.c,.057+.121*p.t),
        });
    }
    s.sweep("forelimb",line,bones,{
        sides:22,steps:4,map:p=>s.wild(reefDress[d.id].skin,.517+.447*p.c,.062+.126*p.t),
    });
    for(let j=-1;j<=1;j++){
        const digit=(x,y,w,u)=>{
            const arc=d.frost?Math.sin(y*1.318):0;
            return [z+r*(x+.371*arc),q+r*(y+.123*Math.abs(j)),r*w,r*w,sign*(l*1.442+j*r*u*(1+.28*arc))];
        };
        const palm=[digit(.033,.221,.119,.293),digit(.217,.561,.28,.403),digit(.251,1.115,.219,.55),
            digit(.174,1.344,.174,.602),digit(.119,1.442,.141,.626)];
        const nail=[digit(.191,1.319,.131,.59),digit(.123,1.481,.169,.628),digit(-.119,1.699,.094,.641),
            digit(-.34,1.744,.007,.634)];
        s.sweep("digit",sweepPath(palm),hand,{sides:16,steps:2,map:p=>s.wild(reefDress[d.id].skin,.517+.447*p.c,.062+.126*p.t)});
        s.sweep("talon",sweepPath(nail),hand,{sides:12,steps:2,map:p=>s.wild(reefDress[d.id].nail??"silver throat",.497+.428*p.c,.069+.178*p.t)});
    }
}
