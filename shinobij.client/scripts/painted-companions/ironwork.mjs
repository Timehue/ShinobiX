import { bind, curve, mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// Hammer the face of the clasp around the forehead before adding its
// raised lip. Light catches the bevel from the back seats of the arena.
export function browClasp(s, frame, paint) {
    const {z,y,f,depth,width,height,drop=4,slope=.46,bend=.01,seat=0}=frame;
    const {iron,rim,crest}=paint;
    const surface=(x,h)=>depth+h*slope-x*x*bend;
    const set=(name,w,b,back,image)=>{
        const strip=(t,k,l)=>{
            const h=height*t*b,a=surface(0,h)+back;
            return [z+(a-l)*f,y+h*f,z+(a+l)*f,y+h*f,width*w*k*f];
        };
        const rows=[strip(-1,.7,.33),strip(-.92,.93,1.6),strip(-.67,1,1.85),
            strip(.23,.965,2),strip(.74,.89,1.92),strip(.95,.75,1.7),strip(1,.58,.43)];
        s.sweep(name,rows,"head",{
            sides:22,steps:3,distanceSteps:1,
            shape(v) {
                const x=v.d/(f*width),t=(v.y-y)/(f*height);
                const dip=drop*Math.pow(1-x*x,2)*(t+.77)*.58;
                v.y+=f*dip;
                v.z+=f*(dip*slope-bend*(x*width)**2);
                if(seat&&name==="brow backing")v.z-=f*seat*Math.max(0,-v.c)**2;
            },
            map:v=>s.wild(image,.5+v.d*.47/(f*width*w),.053+.149*v.t),
        });
    };
    set("brow backing",1.1,1.07,-2.34,iron);
    set("brow frame",1,1,.18,rim);
    set("brow plate",.9,.82,1.75,crest);
}

// Two plates over a red silk liner, with a gilt return at the seam.
// The tapered cylinders follow the same bones and wrist arc as the leg.
export function ironSleeve(s,front,rings,roots) {
    const at=(u,k)=>{
        const station=mix(front?3.085:3.724,6.581,u);
        const [a,y,b,h,w,x]=curve(rings,station);
        const z=(a+b)*.5;
        return [z+(a-z)*k,y,z+(b-z)*k,h,w*k,x,station,u];
    };
    const sign=Math.sign(rings[1][5]);
    const row=(name,pts,paint,trim,split)=>{
        s.sweep(name,pts.map(([t,k])=>at(t,k)),v=>bind(roots,v.other[0]),{
            sides:24,steps:3,distanceSteps:1,
            shape(v){
                const u=v.other[1];
                v.y+=3.6*v.c-5*sign*v.s+3.19*Math.cos(4*v.a)*u;
                v.d+=v.s*2.6*Math.max(0,sign*v.s);
            },
            split,
            map(v,edge){
                return s.wild(edge?trim:paint,.5+.476*v.c,.07+.85*v.t/(pts.length-1));
            },
        });
    };
    row("cuff lining",[[0,.79],[.02,1.13],[.124,1.18],[.53,1.068],[.99,1.05],[1,.78]],"red braid");
    row("cuff",[[.41,1.019],[.517,1.177],[.691,1.139],[.856,1.11],[.921,1.18],[.973,1.164],[.97,.94]],
        "blue steel","gilt",v=>v.t>=4&&v.t<5);
    row("bracer",[[.128,1.075],[.14,1.235],[.204,1.237],[.396,1.17],[.564,1.264],[.605,1.259],[.568,1.085]],
        front?"cloud crest":"blue steel","gilt",v=>v.t>=4&&v.t<5);
}

// The iron straps flare back over the temples. Bind the metal to the
// skull and leave clearance for the independently moving tails of silk.
export function ironVisor(s,z,y,f) {
    browClasp(s,{z,y:y-32*f,f,depth:32,width:25,height:14,drop:6.8,slope:.467},
        {iron:"blue steel",rim:"gilt",crest:"thunder crest"});
    for(const side of [-1,1]){
        const shell=(a,h,w,d,r)=>[z+a*f,y+h*f,w*f,r*f,d*side*f];
        const strip=t=>{
            const d=51+18*Math.sin(t*2.624);
            const h=-27+6*Math.sin(t*2.7)-23*t*t;
            const w=1.86+8.526*Math.sin(t*2.64);
            return shell(8-96*t,h,w*(1-.98*t**8),d,.27+5.12*(1-t**5));
        };
        // The gilt edge shares its vertices with the plate all the way to
        // the point. A separate narrow wire can read as a detached sliver.
        const rows=[0,.169,.331,.515,.74,.88,1].map(strip);
        s.sweep("temple",sweepPath(rows),"head",{
            sides:16,steps:3,
            split:(v,u)=>v.c+u.c< -1.49,
            map:(v,edge)=>s.wild(edge?"gilt":"blue steel",.047+.893*v.t/6,.5+.412*v.c),
        });
    }
}

// Round clasps terminate a strap or catch the two trailing ends of a scarf.
// Local right and up follow the normal, so an inlay can sit on either flank.
export function clasp(s,bone,center,radius,face,rim,normal=[0,0,1],stretch=1,name="clasp"){
    const [z,y,d]=center;
    const [x,h,a]=normal, len=Math.hypot(x,h,a), run=Math.hypot(x,a);
    const u=[a/run,0,-x/run], n=[x/len,h/len,a/len];
    const v=[-n[1]*x/run,run/len,-n[1]*a/run];
    const ring=(t,k)=>[z,y+k*radius,z,y-k*radius,radius*k,d,t];
    const rows=[ring(-.74,.46),ring(-.46,.98),ring(.1,1),ring(.27,.946),
        ring(.245,.803),ring(.344,.691),ring(.38,.38),ring(.389,.07)];
    s.sweep(name,rows,bone,{
        sides:22,steps:2,distanceSteps:1,
        shape(p){
            const t=p.other[0], k=p.radius/radius;
            const at=i=>radius*(u[i]*p.s*k*stretch-v[i]*p.c*k+n[i]*t);
            p.z=z+at(2);
            p.d=d+at(0);
            p.y=y+at(1);
        },
        split:p=>p.t>=4,
        map:(p,inlay)=>{
            const k=p.radius/radius*(inlay?.56:.45);
            return s.wild(inlay?face:rim,.5+k*p.s,.5-k*p.c);
        },
    });
}

// The band keeps the transported section of a bent claw or tentacle,
// even as its axis turns out of the side plane.
export function tideBracer(s,rows,stops,shape,at,width=1) {
    const edge = [[-.53,.89],[-.52,1.14],[-.43,1.19],[-.34,1.108],
        [.01,1.095],[.33,1.115],[.41,1.195],[.5,1.17],[.54,.9]];
    const rings=edge.map(([t,k])=>{
        const station=at+t*width, row=[...curve(rows,station)];
        row[4]*=k;
        return [...row,station];
    });
    s.sweep("tide bracer",rings,p=>bind(stops,p.other.at(-1)),{
        shape,sides:24,steps:3,
        split:p=>(p.t>=1&&p.t<2)||(p.t>=6&&p.t<7),
        map:(p,rim)=>s.wild(rim?"gilt":"wave scroll",.5+.48*p.s,.5+.186*(p.t-4)),
    });
}
