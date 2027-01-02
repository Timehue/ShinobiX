import { jointGuard } from "./joint-guard.mjs";
import { summitDress } from "./summit-dress.mjs";
import { reefDress } from "./reef-dress.mjs";
import { bind, mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

const tween=(a,b,t)=>a.map((v,k)=>mix(v,b[k],t));

// The outside ridge, finger bones and the skin between the fingers all
// sample one fan. Bending at the wrist carries the membrane with the tips.
// The inside edge closes at the elbow, the leading edge at the thumb.
export function spar(s,d,side,sign){
    const look=reefDress[d.id]??summitDress[d.id];
    const [joint,elbow,wrist,...points]=d.wings;
    const [u,v,l]=wrist;
    const upper="wing_upper."+side,lower="wing_mid."+side,tip="wing_tip."+side;
    const pivot=([x,y,z])=>[x,y,sign*z];
    const anchor=d.bat?"spine":"chest";
    s.joint(upper,anchor,...pivot(joint));
    s.joint(lower,upper,...pivot(elbow));
    s.joint(tip,lower,...pivot(wrist));
    const rib=([x,y,z],r)=>[x,y,r,r*.843,sign*z];
    const span=d.sparWidth??13;
    const strut=[rib(joint,span*1.197),rib(tween(joint,elbow,.415),span*1.476),
        rib(tween(joint,elbow,.761),span*1.298),rib(elbow,span*1.154),
        rib(tween(elbow,wrist,.25),span*.941),rib(tween(elbow,wrist,.702),span*.819),
        rib(wrist,span*.918),rib([u+span*.248,v+span*.141,l],span*.132)];
    const sparPath=sweepPath(strut);
    const sparSkin=[[0,anchor],[.857,upper],[3.261,lower],[5.087,lower],[6.449,tip]];
    if(look.spar)jointGuard(s,"wrist plate",sparPath,sparSkin,look.spar,4.779,6.042);
    s.sweep("spar",sparPath,sparSkin,{
        sides:20,steps:4,map:p=>s.wild(look.skin,.493+.442*p.c,.077+.116*p.t),
    });
    const rays=[...points,elbow];
    function point(t,j){
        const i=Math.min(rays.length-2,Math.floor(j));
        const q=j-i;
        const [x,y,z]=tween(rays[i],rays[i+1],q);
        const gap=Math.hypot(rays[i][0]-rays[i+1][0],rays[i][1]-rays[i+1][1]);
        const valley=Math.sin(Math.PI*q);
        if(d.gargoyle){
            const inset=Math.pow(Math.max(0,valley),.691)*Math.min(.517,gap*.794/Math.max(1,Math.hypot(x-u,y-v)));
            const out=t-inset*t*t;
            const curve=Math.sin(Math.PI*t)*(1-smooth(j-(rays.length-2)));
            const leading=1-smooth(j/1.793);
            return [mix(u,x,out)-curve*(32+84*leading),
                mix(v,y,out)-curve*(56+88*leading)+valley*9,
                mix(l,z,t)+curve*(58+valley*36)];
        }
        const recess=valley*Math.min(.413,gap*(d.bat?.411:.569)/Math.max(1,Math.hypot(x-u,y-v)));
        const out=t-recess*t*t;
        const curve=Math.sin(t*Math.PI)*(1-smooth(j-(rays.length-2)));
        const billow=mix(gap,Math.hypot(points[0][0]-u,points[0][1]-v)*.289,1-valley);
        const edge=1-smooth(j/1.358);
        return [mix(u,x,out)-(.196+.286*edge)*billow*curve,
            mix(v,y,out)-(.127+(d.bat?.183:.389)*edge)*billow*curve,
            mix(l,z,t)+(.268+.065*valley)*billow*curve];
    }
    const weight=(t,j)=>{
        const distance=j/(rays.length-1);
        const pull=1-.97*smooth((distance-.71)/.29);
        return bind([[0,tip],[.341,lower]],t*(1-pull));
    };
    const rows=Array.from({length:14},(_,i)=>{
        const t=i/13;
        const [a,b,c]=point(t,0),[x,y,z]=point(t,rays.length-1);
        return [x,y,a,b,2,sign*(z+c)*.5];
    });
    const index=p=>Math.acos(p.c)/Math.PI*(rays.length-1);
    // Use the same fan proportions on the inner and outer surface.
    s.sweep("wing",rows,p=>weight(p.t/13,index(p)),{
        sides:20*(rays.length-1),steps:2,closedEdges:true,
        shape:p=>{
            const t=p.t/13,j=index(p);
            const [x,y,z]=point(t,j);
            const ridge=Math.exp(-((j-Math.round(j))**2)*143);
            p.z=x;
            p.y=y;
            p.d=sign*z+p.s*(1-t)*(3.618+ridge*span*.481)*smooth(t*9);
        },
        map:p=>s.wild(look.wing,.084+.861*index(p)/(rays.length-1),.053+.891*p.t/13),
    });
    for(let j=0;j<points.length;j++){
        const bone=Array.from({length:11},(_,k)=>{
            const t=k/10;
            return rib(point(t,j),span*(1-t*.976)*(j===0?.817:.612));
        });
        s.sweep("wing finger",sweepPath(bone),p=>weight(p.t/10,j),{
            sides:12,steps:2,map:p=>s.wild(look.skin,.48+.414*p.c,.054+.089*p.t),
        });
    }
    const hook=[[0,0,.39],[.861,.028,.548],[1.489,.206,.406],[1.937,.554,.271],
        [2.174,1.034,.197],[2.129,1.643,.013]];
    const nail=hook.map(([x,y,w])=>rib([u+span*x,v+span*y,l+.137*span*x],w*span));
    s.sweep("wing claw",sweepPath(nail),tip,{
        sides:12,steps:3,map:p=>s.wild(look.nail,.484+.452*p.c,.045+.164*p.t),
    });
}
