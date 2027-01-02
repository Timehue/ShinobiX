import { bind, curve, mix } from "./sculpt.mjs";
import { clasp } from "./ironwork.mjs";
import { summitDress } from "./summit-dress.mjs";

// Slip overlapping caps down the outer arm. Let the shorter inside
// edge die into the skin before the elbow reaches the torso.
export function summitShoulder(s,plates,sign,path,bones){
    const turn=sign*Math.PI*.5,arc=3.798;
    const stages=[[0,.83],[.119,1.114],[.306,1.254],[.501,1.305],[.781,1.345],
        [.872,1.384],[.969,1.324],[.987,.864]];
    for(const i of [1,0]){
        const rows=stages.map(([t,k])=>{
            const u=.739+i*1.401+1.975*t;
            return [...curve(path,u),u,k,t];
        });
        s.sweep("summit plate",rows,p=>bind(bones,p.other[0]),{
            sides:24,steps:3,start:turn-arc*.5,arc,
            shape(p){
                const [u,k,t]=p.other;
                const angle=(p.a-turn)*2/arc;
                const reach=1-Math.abs(angle);
                const station=u+.528*t*reach*reach-.306*t*angle*angle;
                const lift=k-i*.061-.518*angle**6;
                const [z,y,b,h,w,x]=curve(path,station);
                p.z=mix(z,b,.5+.5*lift*p.c);
                p.y=mix(y,h,.5+.5*lift*p.c);
                p.d=x+w*lift*p.s;
                p.other=[station];
            },
            split:p=>p.t>=5||p.t<1,
            map:(p,rim)=>s.wild(plates[rim?0:1+i],.5+.915*(p.a-turn)/arc,.056+.127*p.t),
        });
    }
}

export function titanBelt(s,d,path,bones){
    const trim=summitDress[d.id].belt;
    const slash=d.treant;
    const [rim,body,seal]=trim??["navy braid","blue weave","sun coin"];
    const center=slash?3.44:4.952;
    const section=(t,k)=>[...curve(path,center+t),0,t,k];
    const rows=[section(-.611,.894),section(-.519,1.129),section(-.432,1.161),
        section(-.26,1.149),section(-.047,1.139),section(.301,1.135),
        section(.423,1.189),section(.506,1.128),section(.512,.88)];
    const offset=(p,t)=>slash?1.333*p.s-.194*t:.171*p.s+Math.max(0,p.c)**5*(d.ancient?.668:.338);
    s.sweep(slash?"baldric":"waist guard",rows,p=>bind(bones,p.other[0]),{
        sides:44,steps:3,distanceSteps:2,
        shape(p){
            const [t,k]=p.other;
            const station=center+t+offset(p,t);
            const [a,y,b,,r]=curve(path,station);
            const curveWidth=k+.029*Math.cos(5*p.a+.76*p.t);
            p.z=mix(a,b,.5+.5*curveWidth*p.c);
            p.d=r*curveWidth*p.s;
            p.y=y;
            p.other=[station];
        },
        split:p=>p.t<2||p.t>=6,
        map:(p,border)=>s.wild(border?rim:body,.051+.912*Math.acos(p.c)/Math.PI,.042+.114*p.t),
    });
    const station=center+offset({c:1,s:0},0);
    const [a,y,b]=curve(path,station);
    const scale=(b-a)*.5;
    clasp(s,()=>bind(bones,station),[a+2.178*scale,y,0],
        scale*(slash?.217:.29),seal,slash?"gilt":rim,[0,-.128,1],slash?1:1.187,"belt buckle");
}
