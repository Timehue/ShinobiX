import { bind, mix, smooth } from "./sculpt.mjs";
import { clasp } from "./ironwork.mjs";
import { curvedSkin } from "./curved-skin.mjs";

// The fan is a single skin. Its four finger ridges and the wrist fold use
// the same radii, joints and angular weights as the adjacent membrane.
const between = (a,b,t) => a.map((x,i)=>mix(x,b[i],t));
const lerpArray = (rows, t) => {
    const i = Math.min(rows.length-2,Math.floor(t));
    return between(rows[i],rows[i+1],t-i);
};

export function flightWeb(s,d,side,sign) {
    const joint = (name,parent,[x,y,z])=>s.joint(name,parent,z,y,sign*x);
    const upper="bat_wing_upper."+side, lower="bat_wing_mid."+side, carpal="bat_wing_tip."+side;
    const ray = i => "digit_"+i+"."+side;
    const shoulder=[45,472,85], elbow=[150,435,-3], wrist=[239,327,98];
    const ends=d.storm ? [[550,278,92],[484,328,-97],[351,418,-183],[196,486,-161]]
        : [[543,323,61],[472,367,-98],[365,427,-192],[245,471,-178]];
    const root="chest";
    joint(upper,root,shoulder); joint(lower,upper,elbow); joint(carpal,lower,wrist);
    const ridgeTex=(t,w)=>s.wild(d.storm?"smoky violet":"denim",.49+.437*w,.048+.891*t);
    const mirror = ([x,y,z,r])=>[sign*x,y,z,r];
    const row = (a,b,t,r)=>[...between(a,b,t),r];
    const strut = (name,path,skin,paint,detail=18) => {
        const {rows,shape} = curvedSkin(path.map(mirror),[0,0,1]);
        s.sweep(name,rows,skin,{shape,sides:detail,steps:3,map:paint});
    };
    strut("upper spar",[row(shoulder,elbow,-.16,20),row(shoulder,elbow,.17,24),
        row(shoulder,elbow,.53,20),row(shoulder,elbow,.91,17),[...elbow,18],
        row(elbow,wrist,.18,15),row(elbow,wrist,.65,12),[...wrist,17],row(elbow,wrist,1.08,7)],
        [[0,root],[1,upper],[3,upper],[5,lower],[6,lower],[8,carpal]],p=>ridgeTex(p.t/8,p.c),26);
    strut("thumb",[[232,336,91,13],[240,324,106,15],[243,310,118,11],[234,298,124,6],[219,290,128,.5]],carpal,
        p=>s.wild(d.storm?"peach":"denim",.482+.391*p.c,.068+.197*p.t),16);

    // The thumb points forward of the membrane. Seat the ring on the
    // wrist itself so the fan can open without taking the metal with it.
    const band=[[220,349,79,13],[225,344,83,20],[230,338,89,23],[237,329,96,23],
        [242,325,101,19],[244,319,107,18],[243,314,112,12]];
    const cuff=curvedSkin(band.map(mirror),[0,0,1]);
    const rim=d.storm?"gilt":"quicksilver";
    s.sweep("carpal",cuff.rows,carpal,{
        shape:cuff.shape,sides:18,steps:2,
        split:p=>p.t<2||p.t>=4,
        map:(p,lip)=>s.wild(lip?rim:d.storm?"pattern steel":"night satin",.51+.427*p.c,.044+.152*p.t),
    });
    if(d.storm)clasp(s,carpal,[112,334,232*sign],15.28,"cloud crest",rim,[0,.572,1],1,"wing clasp");

    function position(t,a) {
        const e=lerpArray(ends,a);
        const bend=Math.sin(t*Math.PI);
        const valley=Math.sin((a%1)*Math.PI);
        const round=t-.24*valley*t*t;
        const [x,y,z]=between(wrist,e,round);
        return [x+(36*a/3+12)*bend,y-(38-7*a)*bend-18*valley*bend,z+(27-9*a)*bend];
    }
    function weight(t,a) {
        const f=smooth((t-.13)/.52);
        const i=Math.min(2,Math.floor(a)),v=smooth(a-i);
        return [[carpal,1-f],[ray(i),f*(1-v)],[ray(i+1),f*v]];
    }
    for (let i=0;i<4;i++) {
        joint(ray(i),carpal,position(.28,i));
        const points=Array.from({length:14},(_,k)=>{
            const t=k/13;
            return [...position(t,i),(.85+9*(1-t)**.84)*(i===0?1.33:.87)];
        });
        strut("wing finger",points,p=>weight(p.t/13,i),p=>ridgeTex(p.t/13,p.c),13);
    }

    // Run veins down the fingers, converging at the wrist, and carry
    // the same ink position across the last rib into the trailing web.
    const web=d.storm?"mulberry":"ink silk";
    const ink=(t,u)=>s.wild(web,.932-.893*t,.083+.564*u*(.158+.842*t));
    function membrane(name,n,point,skin,paint) {
        const along=13;
        const a=p=>Math.acos(p.c)/Math.PI;
        const ribs=Array.from({length:along+1},(_,i)=>{
            const [x,y,z]=point(i/along,.5);
            return [z,y,z,y,.1,sign*x];
        });
        s.sweep(name,ribs,p=>skin(p.t/along,a(p)), {
            closedEdges:true, sides:n,steps:2,shape:p=>{
                const t=p.t/along;
                const [x,y,z]=point(t,a(p));
                p.d=sign*x;
                p.y=y+2.65*p.s*Math.sin(t*Math.PI);
                p.z=z+1.39*p.s*Math.sin(t*Math.PI);
            },
            map:p=>paint(p.t/along,a(p)),
        });
    }
    membrane("flight skin",72,(t,u)=>position(t,3*u),(t,u)=>weight(t,3*u),ink);
    const flank=[39,525,-58];
    // The trailing web meets the back at the ankle. Its first edge shares
    // every weight with the final finger. The second follows the forearm.
    const other=(t,u)=>{
        const inboard=lerpArray([wrist,elbow,flank],t*2);
        if (u<.68) {
            const p=between(position(t,3),inboard,u/.68);
            p[1]-=31*Math.sin(u/.68*Math.PI)*t;
            p[2]+=52*Math.sin(u/.68*Math.PI)*t*t;
            return p;
        }
        const v=(u-.68)/.32;
        const leading=between(elbow,shoulder,v);
        const last=between(leading,flank,(t-.5)*2);
        const first=between(between(wrist,shoulder,v),leading,2*t);
        return t<.5?first:last;
    };
    const connections=(t,u)=>{
        const w = new Map();
        const add=(parts,f)=>{for(const [k,v] of parts)if(v*f>1e-6)w.set(k,(w.get(k)??0)+v*f);};
        const v = Math.min(1,u/.68), fore = Math.max(0,(u-.68)/.32);
        add(weight(t,3),1-v);
        const back = bind([[0,carpal],[.201,lower],[.44,lower],[.55,upper],[.954,"pelvis"]],t);
        add(back,v*(1-fore));
        add(bind([[.62,root],[1,"pelvis"]],t),fore);
        return [...w];
    };
    const panel=(t,u)=>s.wild(web,.932-.893*t,.083+(.564+.323*u)*(.158+.842*t));
    membrane("trailing skin",48,other,connections,panel);
}
