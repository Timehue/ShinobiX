import { equipment } from "./regalia.mjs";
import { browClasp, clasp } from "./ironwork.mjs";
import { bind, curve, mix } from "./sculpt.mjs";

// Sheet metal is arched across the scapula. The top edge disappears
// beneath the preceding plate and the two corners curl back under it.
// Each plate bends with the front leg only at its free, lower edge.
export function lames(s,pet,frame){
    const kit=equipment[pet.id];
    if(!kit)return;
    const {plates,brow,trim="gilt",flare=.15,edge=trim}=kit;
    if(brow){
        const {eye:[z,h],scale:f}=pet.head;
        const patch=kit.raised;
        browClasp(s,{z,y:h-30.6*f,f,depth:patch?21.65:15.48,width:patch?20.3:23.8,
            height:patch?9.28:12,drop:patch?3.88:4.6,slope:patch?.125:.325,seat:patch?4.2:0},
            {iron:"blue steel",rim:trim,crest:brow});
    }
    if(kit.stamp){
        // Polished enamel inset into the curved, riveted plate. Reuse
        // the slope and camber of the steel between the rivet pairs.
        const {eye:[z,y],scale:f}=pet.head;
        const ring=(h,w,t)=>[z+(20.71-.19*h)*f,y+(h-29)*f,z+(22.24+t-.19*h)*f,y+(h-29)*f,w*f];
        const path=[ring(-8.5,4.6,.29),ring(-7,8,.85),ring(-3.9,11,1.18),
            ring(1,11.8,1.31),ring(5.98,9.2,.91),ring(8.88,3,.29)];
        s.sweep("enamel",path,"head",{
            sides:24,steps:2,
            shape(v){
                const x=v.d/f;
                v.z-=f*(.0096*x*x+.37*Math.sin(.11*x));
                v.y-=f*(.047*x+.52*(x/27)**2);
            },
            map:v=>s.wild(kit.stamp,.5+v.d/(f*25.6),.045+.181*v.t),
        });
    }
    if(!plates)return;
    const {shoulder:[z,y],chest:r,paw:[w],leg}=frame;
    const reach=Math.max(r*1.12,w+35*leg);
    for(const [side,sign] of [["L",1],["R",-1]]) {
        const upper="front_upper."+side;
        for(let i=plates.length-1;i>=0;i--){
            const layer=i/(plates.length-1);
            const step=plates.length===2?.787:.539;
            const row=(t,b)=>{
                const depth=layer+.966*step*t;
                const out=reach*(.488+.658*(1-(1-depth*.657)**4));
                const a=z-r*(.189+.12*layer+.146*t);
                const h=y+r*(-1.121+.666*layer+step*t);
                const length=r*(.582+.148*t+.053*layer)*b;
                return [a-length,h,a+length,h,r*b*.092,sign*out,t];
            };
            const rows=[row(0,.561),row(.079,.853),row(.182,1),row(.4,1),
                row(.687,.961),row(.819,1.007),row(.942,.953),row(1,.777),row(.941,.51)];
            const skin=[[0,"chest"],[1.577,upper]];
            s.sweep(kit.stone?"mineral":"lamellar guard",rows,v=>bind(skin,layer*.66+.536*v.other[0]),{
                sides:s.low?16:20,steps:2,
                shape(v){
                    const t=v.other[0];
                    v.d+=sign*r*(.11-.379*v.c*v.c);
                    v.y+=r*(.131*v.c*v.c+.096*v.c-.232*Math.max(0,-v.c)**3
                        +t*(.048-.074*Math.cos(5.76*v.c)));
                    v.z-=r*flare*(1-v.c)*(.341+.719*t);
                },
                split:(v,b)=>v.t>=5&&v.t<6||v.c+b.c>1.835||v.c+b.c< -1.883,
                map:(v,lip)=>s.wild(lip?(i===1?edge:trim):plates[i],.502+.463*v.c,.043+.902*v.other[0]),
            });
        }
    }
}

// On a short gait the paw flexes sharply below the cuff. Take the
// position and weights of the foreleg at every ring. The reflective
// rolled hem is part of the same sweep, including on the battle mesh.
export function bracer(s,id,side,limb,skin,wrap){
    const kit=equipment[id];
    if(!kit?.sleeve||kit.single&&side==="L")return;
    const sign=side==="L"?1:-1;
    const start=kit.star?6.001:wrap?6.707:6.412;
    const end=Math.min(kit.star?8.51:wrap?8.29:8.37,skin.at(-2)[0]);
    const shape=(t,k)=>{
        const at=mix(start,end,t);
        const [z,y,a,b,w,d]=curve(limb,at);
        const f=(wrap?1.193:1.009)*k;
        const m=(z+a)*.5;
        return [m+(z-m)*f,y,m+(a-m)*f,b,w*f,d,at];
    };
    const rows=[shape(0,.753),shape(.069,1.261),shape(.16,1.247),shape(.23,1.167),
        shape(.647,1.086),shape(.758,1.102),shape(.812,1.188),shape(.941,1.176),shape(1,.794)];
    // Tilt the gold edge along the limb, following the taper as well
    // as the height. An oblique ring can otherwise cut into the fur.
    function fit(v,t,c,l){
        const [z,y,a,,w,d,station]=curve(rows,t);
        const t0=Math.max(start-.512,station-.297);
        const lo=curve(limb,t0),hi=curve(limb,station+.297);
        const dy=(2.37*c-1.63*l*sign)/Math.max(5,hi[1]-lo[1]);
        const drift=(hi[0]+hi[2]-lo[0]-lo[2])*.5*dy;
        const k=1+(hi[4]-lo[4])*dy/((hi[4]+lo[4])*.5);
        v.z=(z+a)*.5+(a-z)*.5*c*k+drift;
        v.d=d+l*w*k;
        v.y=y+(hi[1]-lo[1])*dy;
    }
    s.sweep("forearm guard",rows,v=>bind(skin,v.other[0]),{
        sides:18,steps:2,
        shape(v){fit(v,v.t,v.c,v.s);},
        split:v=>v.t<2||v.t>=6&&v.t<7,
        map:(v,rim)=>s.wild(rim?kit.trim??"gilt":kit.sleeve,.506+.469*v.c,.061+.111*v.t),
    });
    if(kit.star){
        // A white five-pointed badge bends around the outside of the cuff.
        // Follow its thickness and turn the lower hem up between the points.
        const point=(t,k)=>[0,0,0,0,k,0,t];
        const star=[point(-1,.027),point(-.327,.306),point(-.264,1),point(.206,.469),
            point(.811,.672),point(.833,.659)];
        s.sweep("cuff star",star,"front_lower."+side,{
            sides:20,steps:3,
            shape(v){
                const a=.734+v.c*v.radius*.388;
                const h=v.other[0]-.513*Math.max(0,(v.t-3)/2)*(1-Math.abs(v.c));
                fit(v,3.89+.764*h,Math.sin(a),sign*Math.cos(a));
                const depth=1.49+1.92*v.s;
                v.z+=depth*Math.sin(a);
                v.d+=sign*depth*Math.cos(a);
            },
            map:v=>s.wild("quicksilver",.54+.28*v.c,.202+.112*v.t),
        });
    }
}

// Re-evaluate a station on the folded scarf. This keeps the brooch
// seated in the cloth as a muzzle length or collar size changes.
export function pinScarf(s,id,points,bend,size){
    const kit=equipment[id];
    if(!kit?.pin)return;
    const a=-.748,t=6;
    const c=Math.cos(a),side=Math.sin(a);
    const [z,y,x,,w]=points[t];
    const v={z:mix(z,x,.5+.5*c),y,d:side*w,c,s:side,t,a};
    bend(v);
    const radius=size*(kit.scale??.268);
    clasp(s,"scarf",[v.z,v.y,v.d],radius,kit.pin,kit.trim??"gilt",[-.688,.343,.779]);
}
