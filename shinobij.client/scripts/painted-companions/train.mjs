import { smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The ribbon is thickest through its rachis. The barbs share the skin
// and pigment at the surface beneath them and follow the moving vane.
function ribbon(s, points, skin, map, crest) {
    const end=points.length-1;
    s.sweep(crest?"crest streamer":"tail",sweepPath(points),skin,{
        sides:12,steps:2,
        shape:p=>{
            const t=p.t/end;
            p.d+=p.radius*.248*(1-Math.abs(p.c))*Math.cos(t*2.7);
            p.y+=.733*Math.sin(t*33.12)*p.c;
        },
        map:p=>map(p,p.t/end),
        groom:{count:crest?41:96,style:(t,c,l)=>t>1.07&&t<end-1.33&&Math.abs(c)>.49?
            {along:1.53,across:.413*l,length:crest?8:15,spread:.143,lift:.302}:null},
    });
}

export function phoenixFan(s,d,skin) {
    const [a,b,z,y,w,spread,height]=d.fan;
    const {arc,curl,spread:extent,eyespot}=d.fire;
    const length=a-z;
    const ember=d.id==="legendary-6", sun=d.id==="mythic-5", ash=d.id==="mythic-10";
    for(let layer=0;layer<3;layer++)for(let j=layer-3;j<=3-layer;j++){
        const lane=j/(3-layer);
        const outer=Math.abs(lane);
        const seed=layer*.212+Math.sin(j*2.3)*.074;
        const reach=(ember?.827:sun?1.104:ash?1.173:1)*(1.111-.129*layer-.19*outer**2+.067*Math.sin(seed*11))*length;
        const rise=(sun?.397:ash?.623:1)*height*(1.031-layer*.433+seed*.262-outer*.381)*arc;
        const down=(sun?1.235:ash?1.127:1)*(y-b)*(.264+layer*.228)+w*(1.04*outer+seed);
        const spreadAtTip=lane*spread*extent*(1.14-.137*layer);
        const roll=(sun?.221:ash?.56:1)*curl*(1-.092*layer+.18*outer);
        const points=Array.from({length:19},(_,i)=>{
            const t=i/18;
            const bow=Math.sin(t*Math.PI*1.24);
            const lobe=(1-Math.pow(Math.abs(2*t-1),2.43))**.826;
            const tip=Math.max(0,(t-.678)/.322);
            const r=w*(.021+.876*lobe+.636*(1-smooth(t/.44)))*(.941-.161*layer)*(1-.809*tip);
            const turn=roll*tip*tip;
            const x=(1.349*t-.317*t*t-.378*turn)*reach;
            const h=down*t-rise*bow*(1.02-.352*t)+height*turn*(1.572-1.843*tip)+layer*w*(.21+.309*t);
            const lateral=lane*w*.63+spreadAtTip*(t+.247*Math.sin(3.4*t))+.379*w*bow*Math.sin(7*t+seed);
            const depth=r*(.53+.415*(1-outer))+.141;
            return [a-x,b+h,r,depth,lateral];
        });
        const look=d.plumes;
        // Present the painted centre of the vane on both flanks. Keep a
        // single line of eye spots across the longest train, above the
        // alternating shorter feathers.
        const paint=(eyespot ? layer===0 : (layer+j)%2===0)?look.train:look.tail;
        ribbon(s,points,p=>skin(p.t/18),(p,t)=>
            s.wild(paint,.5+.468*p.c,.039+.924*t),false);
    }
}

export function phoenixCrest(s,d,study) {
    const [ex,ey,,,f]=d.skull;
    const {crest,eyespot}=d.fire;
    // The primaries carry the high silhouette. Shorter feathers cover the
    // turn from the back of the skull to the neck when viewed from behind.
    const half=s.low?2:3;
    if(d.plumes)for(let i=-half;i<=half;i++){
        const lane=i/half, edge=Math.abs(lane);
        const plume=(t,w)=>{
            const arch=Math.sin(Math.PI*t);
            return [ex-f*(66+(51+crest*6)*t+9*arch-22*edge*edge),
                ey+f*(-26+(85-38*edge)*t-2*arch-11*t**4),
                f*w*.607,f*w*(s.low?1.309:1),lane*f*(26+29*t+1.4*arch)];
        };
        const color=i%2===0?d.plumes.tail:d.plumes.wing;
        s.sweep("nape vane",sweepPath([plume(0,5),plume(.193,13),plume(.398,14.3),
            plume(.621,12.6),plume(.809,8.9),plume(.943,3.4),plume(1,.11)]),
            [[0,"head"],[3,"head"],[6,"crest"]],{
                sides:10,steps:3,
                map:v=>s.wild(color,.493+.438*v.s,.071+.142*v.t),
            });
    }
    for(let j=-2;j<=2;j++){
        const lane=j*.5;
        const spans=s.low?6:12;
        const points=Array.from({length:spans+1},(_,i)=>{
            const t=i/spans;
            const width=(.17+f*(6.734+5.16*Math.sin(t*Math.PI))*(1-t**5))*(eyespot?1.146:.792);
            const length=f*crest*(158-22*lane*lane+9*Math.sin(1.7*j));
            const reach=t*length;
            const drop=f*(57*lane*lane-9+5*Math.sin(j))*t;
            const bend=Math.sin(3.598*t)*(1-.313*lane*lane)*f*crest*37;
            if (study === "mythic-10" || study === "mythic-5") {
                // A raised flame down the centre, or a broad fan of swept outer quills.
                const fan = study === "mythic-5";
                const lift = fan ? 34 + 47 * lane ** 2 : 104 - 63 * Math.abs(lane);
                const spread = fan ? 105 : 54;
                return [ex - 35*f - reach * (fan ? 1 : .79),
                    ey - 19*f - bend + drop - f*lift*t**1.55, width, .874*width, lane*f*(18 + spread*t)];
            }
            return [ex-35*f-reach,ey-19*f-bend+drop,width,.874*width,lane*f*(18+63*t)];
        });
        const key=j%2===0?d.plumes.crest:d.plumes.tail;
        ribbon(s,points,[[0,"head"],[spans/3,"crest"]],(p,t)=>
            s.wild(key,.5+.441*p.c,.033+.927*t),true);
    }
}
