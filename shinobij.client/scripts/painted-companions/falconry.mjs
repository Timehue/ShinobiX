import { browClasp, clasp } from "./ironwork.mjs";
import { mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The leading row pivots on the humerus. The shorter overlapping leaves
// have a common root so the bright edges do not separate on the upstroke.
export function wingMantle(s,d,side,sign,trim) {
    if (!trim?.leaves) return;
    const {leaves, length=1, lift=0, rim="gilt", boss}=trim;
    const [z,y,w,,hy,,wy]=d.wing;
    const h=mix(y,wy,.44), upper="wing_upper."+side;
    const layers=leaves.length;
    for(let i=0;i<layers;i++){
        const lane=layers===1?.353:layers===2?.189+.479*i:i/(layers-1);
        const reach=length*(1.051-.297*lane);
        const point=(t,r)=>{
            const arch=Math.sin(Math.PI*t);
            const depth=.74+1.015*(1-(1-t)**3)+.207*arch+.102*(1-lane);
            const a=.217+.102*lane-reach*t;
            const rise=.404-.388*lane+.13*arch+lift*t*t;
            const b=-rise+t*(lane*.76-.145+.201*(hy-y)/w-.16*t*t);
            return [z+w*a,h+w*b,w*r*(layers===2?.391:layers===3?.351:.368),w*r*.103,w*sign*depth];
        };
        const rows=[point(0,.167),point(.198,.735),point(.37,1),
            point(.591,.927),point(.769,.662),point(.893,.391),point(1,.017)];
        s.sweep("wing guard",sweepPath(rows),[[0,"chest"],[1.24,upper]],{
            sides:14,steps:3,distanceSteps:1,
            shape(v){
                const t=v.t/6;
                v.d+=w*sign*(.045-.152*v.c*v.c)*Math.sin(Math.PI*t);
                v.z+=w*(.117*v.c*v.c-.054*Math.abs(v.c))*t;
            },
            split:(v,b)=>v.c+b.c< -1.626||v.t>=5,
            map:(v,edge)=>s.wild(edge?rim:leaves[i],.031+.93*v.t/6,.5+.461*v.c),
        });
    }
    if(boss)clasp(s,upper,[z-.103*w,h-.203*w,sign*1.73*w],w*.273,boss,rim,
        [sign*.682,-.25,.732]);
}

// Waders wear a single ring well above the long toes. Broad greaves
// taper into the lifted heel on the heavier birds of prey.
function jess(s,d,side,sign,band,rim){
    const [,,z,y,a,x,,claw]=d.leg;
    const sole=d.ground-1.125*claw;
    const ring=(t,r)=>{
        const f=d.crane?.46+.153*t:.296+.43*t;
        const w=claw*r;
        return [mix(z,a,f)-w,mix(y,sole,f),mix(z,a,f)+w,mix(y,sole,f),w,x*sign];
    };
    const profile=[ring(0,.59),ring(.024,1.39),ring(.137,1.475),ring(.25,1.304),
        ring(.761,1.192),ring(.874,1.306),ring(.963,1.283),ring(1,.715)];
    s.sweep("jess",profile,"hind_lower."+side,{
        sides:16,steps:2,
        shape(v){v.y+=claw*(.282*v.s*sign-.154*v.c);},
        split:v=>v.t<2||v.t>=5,
        map:(v,edge)=>s.wild(edge?rim:band,.509+.457*v.c,.061+.123*v.t),
    });
}

export function regalia(s,d,trim) {
    if(!trim)return;
    const {pin,rim="gilt",brow,band}=trim;
    if(pin){
        const [z,y,r,a]=d.collar;
        clasp(s,"scarf",[z+.925*r,y+r*(.42+.831*a),-r*.81],r*(trim.scale??.303),
            pin,rim,[-.687,.319,.78]);
    }
    if(brow){
        const [z,h,,,f]=d.skull;
        browClasp(s,{z,y:h-24*f,f,depth:19.6,width:23,height:11.7,drop:3.9,slope:.49},
            {iron:"blue steel",rim,crest:brow});
    }
    if(band){
        jess(s,d,"R",-1,band,rim);
        if(!trim.single)jess(s,d,"L",1,band,rim);
    }
}

// Each line follows a diagonal around the keel and continues beneath
// the shoulder feathers. Stations are measured on the unposed breast
// and neck together. The second strap follows the opposite diagonal.
const harnesses={
    "rare-33":[[373,1187,-42],[399,1187,-61],[428,1194,-62],[460,1207,-49],[480,1225,-18],
        [482,1234,0],[480,1243,19],[455,1261,45],[425,1274,65],[401,1274,82],[375,1260,94],[349,1238,95],[344,1220,66]],
    "rare-36":[[370,145,-45],[400,145,-73],[432,150,-69],[461,160,-50],[481,174,-19],
        [481,181,0],[478,188,18],[453,202,45],[424,212,61],[397,212,72],[377,204,79],[356,185,83],[351,162,53]],
    "standard-37":[[386,909,-49],[414,909,-71],[445,914,-68],[475,924,-50],[494,937,-19],
        [496,944,0],[484,951,17],[459,964,40],[435,974,58],[412,978,70],[387,968,76],[369,949,77],[357,931,48]],
};

export function crossBelts(s,d){
    const straps=harnesses[d.id];
    const silk=!!d.plumes.stole;
    const height=silk?14:8.2;
    for(const side of [-1,1]){
        const rows=straps.map(([z,y,x],i)=>{
            const ease=1-.21*Math.abs(i-5)/5;
            const h=height*ease;
            return [z-.42*h,y+h,z+.42*h,y-h,4.52,x*side];
        });
        s.sweep("harness",rows,"chest",{
            sides:12,steps:3,distanceSteps:2,
            shape(v){
                const a=(v.t-5)*.343,shift=5*v.s+(.157+side)*1.94;
                v.d+=side*(Math.sin(a)*shift+v.c*height*.41);
                v.z+=Math.cos(a)*shift;
            },
            map:v=>s.wild(silk?"navy braid":"leather trim",.5+.47*v.c,.042+.092*v.t),
        });
    }
    const [z,y]=straps[5];
    clasp(s,"chest",[z+5,y+1,0],silk?12.4:11.36,d.id==="rare-36"?"sun coin":"wave scroll",
        silk?"quicksilver":"gilt",[0,.389,1]);
}

// The gull wears a short sheathed blade threaded through the outer
// waist fold, below the path of its wing. Bind the hilt and blade
// to the same joint as the waist fold.
export function beltKnife(s){
    const part=(lo,hi,r,paint)=>{
        const at=(t,b)=>{
            const p=mix(lo,hi,t);
            return [355+161*p,285-37*p-34*p*p,r*b,r*b,-82-11*p*p];
        };
        s.sweep("scabbard",sweepPath([at(0,.81),at(.14,1),at(.89,1),at(1,.903)]),"chest",{
            sides:16,steps:2,map:v=>s.wild(paint,.5+.45*v.c,.045+.301*v.t),
        });
    };
    part(.018,.703,8.44,"blue steel");
    part(.008,.082,8.93,"gilt");
    part(.667,.723,9.45,"gilt");
    part(.712,.761,16.2,"gilt");
    part(.748,1.055,7.2,"night satin");
    part(1.025,1.093,8.37,"pattern steel");
    for(let j=0;j<4;j++)part(.782+.058*j,.801+.058*j,7.69,"stained leather");
}
