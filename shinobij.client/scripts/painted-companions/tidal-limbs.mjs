import { sweepPath } from "./trail.mjs";

// A continuous pair of painted pinions fans out from the thorax. The two
// nearly planar surfaces have their own axillary bones, curvature and camber.
export function pinions(s,side,sign){
    const upper=[[398,399,411],[366,354,422],[328,291,419],[267,225,405],[212,181,389],
        [172,156,379],[118,138,369],[86,140,326],[68,151,252],[58,166,202],[59,172,175]];
    const lower=[[348,425,433],[305,418,456],[256,407,483],[216,395,500],[172,389,503],
        [119,390,495],[74,405,479],[49,421,462],[28,436,451],[20,443,446]];
    for(const high of [true,false]){
        const path=high?upper:lower;
        const wing=(high?"wing_high.":"wing_low.")+side;
        const [z,a,b]=path[0];
        s.joint(wing,"thorax",z,(a+b)*.5,sign*37);
        const panels=path.map(([x,y,b],j)=>{
            const t=j/(path.length-1);
            return [x,b,x,y,2+4*Math.sin(Math.PI*t),sign*(37+t*(high?182:136))];
        });
        s.sweep(wing,panels,[[0,"thorax"],[.847,wing]],{
            sides:32,steps:4,shape:p=>{
                const t=p.t/(panels.length-1);
                p.d+=sign*((high?47:33)*Math.sin(t*Math.PI)+.196*(p.cy-p.y));
                p.y+=.962*Math.cos(5*p.t);
            },
            // Leave a dark, singed border around the tongues of gold.
            split:(p,q)=>Math.abs(p.c+q.c)>1.823,
            map:(p,rim)=>{
                const t=p.t/(path.length-1);
                const u=.49+(high?.494:-.418)*p.c+.079*Math.sin(t*5.365);
                return s.wild(rim?"cinder silk":"flame wing",u,.956-.921*t);
            },
        });
    }
    const feeler="antenna."+side;
    s.joint(feeler,"head",491,344,sign*31);
    const path=[[493,355,6,24],[484,315,11,49],[450,286,16,69],[407,268,22,86],
        [381,239,24,98],[380,209,15,106],[396,195,9,114],[430,193,.119,125]];
    const plume=path.map(([x,y,r,z])=>[x,y,r,r*.544,z*sign]);
    s.sweep("antenna",sweepPath(plume),[[0,"head"],[1.43,feeler]],{
        sides:16,steps:4,map:p=>s.wild("velvet ash",.517+.392*p.s,.057+.122*p.t),
        groom:{count:849,style:(t,c,l)=>t>1.184&&t<5.644?
            {along:1,across:l*.472,length:26,lift:.573,spread:.084}:null},
    });
    for(let i=0;i<10;i++){
        const t=i/9;
        const x=374+101*t,y=406+32*t;
        const lock=(q,r)=>[x-q*(79-91*t),y+q*(49+27*t+11*Math.sin(2.391*i))-Math.sin(q*3.14)*15,r,r*.765,
            sign*(43+q*(42+11*Math.sin(i*.89))-6*Math.cos(7*t))];
        const locks=[lock(-.15,6),lock(.27,24),lock(.44,22),lock(.76,13),lock(1,.111)];
        s.sweep("hackles",sweepPath(locks),"thorax",{
            sides:16,steps:2,
            map:p=>s.wild("ember down",.464+.312*p.c+.128*t,.059+.217*p.t),
            groom:{count:91,style:(u,c,l)=>u>.96&&u<3.25?{along:1,across:.319*l,length:21,lift:.359}:null},
        });
    }
}
