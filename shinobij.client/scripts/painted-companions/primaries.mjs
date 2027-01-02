import { petElements } from "./affinity.mjs";
import { mix, bind, curve } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { phoenixFan } from "./train.mjs";

// Length, upsweep, splay, breadth tail arch and extra clearance in units of the wing.
// A swift folds its long sickle tips high. Waders drape or fan them
// behind the legs. Keep the wrist attachment fixed in every posture.
const flightShape = {
    "standard-3": [1,.03,.12,1.02,.25],
    "rare-3": [1.19,.59,.19,.87,.79],
    "rare-27": [.97,-.08,.21,.93,.51],
    "rare-35": [1.19,1.04,.39,.88,1.26],
    "rare-36": [1.04,-.19,.22,1.16,.04],
    "rare-44": [.97,.19,.43,1.17,.67],
    "legendary-1": [1.15,.27,.38,1,.82],
    "legendary-21": [1,1.06,.59,1.26,.34],
    "starter-wind": [.83,-.15,.16,1.06,.44],
    "starter-wind-r": [1.07,.53,.24,1.08,.35],
    "starter-wind-l": [1.31,.602,.732,1.36,.352],
    "standard-7": [1.03,.52,.1,.92,.06],
    "rare-7": [1.07,-.12,.27,1.12,.24,.09],
    "legendary-10": [1.08,.36,.44,1.21,.69],
    "standard-38": [.97,.18,.28,.89,.64],
    "standard-10": [.82,-.18,.18,1.42,.39],
    "rare-10": [.95,.26,.49,1.19,.66],
    "standard-44": [.83,-.41,.14,1.15,.88],
    "standard-43": [1.03,.61,.16,.78,.38],
    "standard-35": [.84,.41,.12,.93,.71],
    "standard-36": [1.34,1.07,.25,.75,.14],
    "standard-37": [1.19,-.18,.45,.84,.62],
    "standard-39": [.87,.23,.13,1.37,1.01],
    "standard-14": [1.15,1.24,.39,.89,.04],
    "rare-14": [1.02,-.15,.15,1.17,.89],
    "legendary-14": [.89,.42,.61,1.42,1.24],
    "standard-33": [1.09,.06,.22,.72,.16],
    "standard-17": [1.09,.83,.38,.86,.56],
    "rare-17": [.91,-.2,.41,1.24,.14],
    "rare-33": [.96,-.04,.21,.94,.09],
    "rare-37": [1.31,.83,.31,.81,.46],
    "rare-38": [.89,.11,.11,1.05,.13],
    "rare-39": [1.17,.47,.76,1.23,.32],
    "legendary-6": [1.35,.829,.463,1.19],
    "legendary-16": [1.25,-.18,.53,1.39],
    "mythic-5": [1.17,-.017,.499,1.38],
    "mythic-10": [1.37,.83,.52,.95],
};

// Each wing has a return fold. The elbow sits behind the shoulder,
// the wrist folds forward, and the primaries sweep back from the wrist.
// The first ring of each feather shares the coverts' skin at its root.
export function flightFeathers(s,d,side,sign) {
    const [shoulder,cy,width,elbow,hy,wrist,wy,tip,end]=d.wing;
    const upper="wing_upper."+side, lower="wing_mid."+side, hand="wing_tip."+side;
    const w=sign*width, reach=wrist-tip, drop=end-wy;
    s.joint(upper,"chest",shoulder,cy,w*.586);
    s.joint(lower,upper,elbow,hy,w*.926);
    s.joint(hand,lower,wrist,wy,w*1.078);
    const wing=(z,y,r,x,b=.52)=>[z,y,r*width*.759,b*r*width*.781,w*x];
    const humerus=[wing(shoulder+9,cy,.174,.454),wing(shoulder,cy,.488,.626),
        wing(mix(shoulder,elbow,.48),mix(cy,hy,.4),.753,.831),wing(elbow+16,hy,.681,.927),
        wing(elbow,hy,.51,.989),wing(elbow-13,hy,.125,1.003)];
    const arm=sweepPath(humerus);
    const look=d.plumes;
    const wingPaint=look&&(side==="L"&&look.far||look.wing);
    const shoulderPaint=p=>s.wild(wingPaint,.501+.434*p.c,.068+.123*p.t);
    const armBend=[[0,"chest"],[1.241,upper],[3.713,upper],[5.2,lower]];
    s.sweep("upper",arm,armBend,{
        sides:22,steps:3,map:look?shoulderPaint:p=>s.cloth(4,.078+.134*p.t,.5+.43*p.c),
    });
    const cover=[[0,-.17,.182,1],[.201,-.089,.67,1.016],[.458,.007,.701,1.087],
        [.77,.012,.627,1.104],[1,.047,.546,1.106],[1.21,.115,.304,1.053],[1.3,.111,.074,1.042]];
    const folded=cover.map(([t,y,r,x])=>wing(mix(elbow,wrist,t),mix(hy,wy,t)+y*width,r,x,.464));
    const wristBend=[[0,upper],[1.31,lower],[3.11,lower],[5.38,hand]];
    s.sweep("forearm",sweepPath(folded),wristBend,{
        sides:18,steps:3,map:look?shoulderPaint:p=>s.cloth(4,.677-.089*p.t,.5+.459*p.c),
    });
    const [length,rise,splay,breadth,,clearance=0]=flightShape[d.id];
    // Leave clearance below the last primary for its painted edge, the
    // folded wrist on the downbeat and the secondary swing at its tip.
    // Keep both roots and the wrist in place. Fan the return
    // toward the tail on short-legged birds instead of brushing the road.
    const lastTip = wy + .957*drop + width*(1.08 - .453*rise - .123*(rise+.23));
    const margin = petElements.get(d.id) === "Earth" ? .28 : .51 + .61*breadth;
    const gather = Math.max(0, lastTip + width*(margin+clearance) - d.ground);
    const tuck=look?.tuck??0;
    // Three interlocking fans run from the hand up to the scapula.
    // Anchor each root to the same part of the arm underneath it. Stagger
    // tips in profile and in depth so rear views read as a folded wing.
    const chord=shoulder-elbow;
    const lengthwise=Math.max(width*1.07,chord);
    const upperEdge=mix(cy,wy,.44);
    for(let layer=0;layer<3;layer++)for(let i=0;i<7;i++){
        const lane=i/6;
        const scallop=Math.sin(2.54*i+layer*1.142);
        const fan=Math.sin(Math.PI*lane);
        const attached=layer===2;
        const distal=layer===0;
        const start=distal?mix(elbow,wrist,.81+lane*.29)
            : attached?shoulder+width*(.048+.21*fan+.02*scallop)
            : mix(wrist,shoulder,.482+.256*lane);
        const y0=distal?wy+width*(lane*.827-.337):upperEdge+width*(lane*.607-.384);
        const len=distal?reach*length*(1.026-.416*lane+.04*scallop)
            :attached?lengthwise*(.824+.141*fan-.327*lane+.089*scallop)
            :Math.max(reach*.817,lengthwise*1.22)*(.964+.104*fan-.364*lane+.084*scallop);
        const fall=distal?drop*(.736+.221*lane)+width*(.938*lane-.348-rise*(1-.547*lane))
            :attached?(hy-cy)*.349+width*(.053+.776*lane-.196*rise)
            :(hy-wy)*.72+width*(.165+.781*lane-.431*rise);
        const plumage=(t,r)=>{
            const bend=Math.sin(t*Math.PI);
            const tip=Math.max(0,t-.58)/.42;
            const outer=distal&&d.plumage ? (1-.78*lane)*t*t : 0;
            const z=start-len*t+width*.132*lane*bend-len*outer*(d.plumage?.sweep??0)
                +tuck*len*t*(attached?.159:.31);
            const sweep = distal ? gather * (.32 + .68*lane) * t : 0;
            const y=y0+t*fall-sweep+tuck*len*t*(attached?.341:distal?.126:.257)-width*((.021+.127*layer+.126*scallop)*bend+.123*tip*tip*(rise+.23)
                + outer * (d.plumage?.upturn??0));
            const root=distal?1.077:attached?.788:1.032;
            const spread=distal?1.048+splay:attached?1.66:1.49;
            const depth=mix(root,spread,1-(1-t)**3)+(.191-.088*layer)*bend
                +.157*fan+.063*lane-(distal?.164:.062)*tip*tip;
            const radius=r*width*(distal?.213*breadth:attached?.183:.204);
            return [z,y,radius,radius*(attached?.439:.326),w*depth];
        };
        // Sink the quill into the same ring on both meshes. It must stay
        // inside the arm even when every adjacent feather fans open.
        const seat=distal?3.26+.81*lane:attached?1.13+.16*lane:1.92+.65*lane;
        const [z,y,r,b,x]=curve(distal?folded:humerus,seat);
        const quill=plumage(-.044,.136);
        quill[0]=z;
        quill[1]=y+r*(lane-.5)*.94;
        quill[4]=x+sign*b*.38;
        const rows=[quill,plumage(.169,.742),plumage(.362,1),
            plumage(.581,.962),plumage(.794,.688),plumage(.923,.352),plumage(1,.013)];
        if(s.low && !distal) rows.splice(5,1);
        const skin=distal?v=>bind(wristBend,mix(seat,5.38,Math.min(1,v.t/1.31)))
            :attached?v=>bind(armBend,seat+Math.min(.5,v.t)):[[0,upper],[2.319,lower]];
        s.sweep("primary",sweepPath(rows),skin,{
            sides:12,steps:2,
            shape:p=>{
                const t=p.t/(rows.length-1);
                // Fold around the rachis, then open the tips. The narrow
                // clefts along the trailing edge interrupt the silhouette.
                p.d+=sign*p.radius*(.121-.519*Math.abs(p.c));
                p.y+=width*.023*Math.sin(6.318*t+lane)*p.c*Math.min(1,p.t);
                if(p.t>2)p.z+=width*.078*Math.abs(p.c)**4*Math.sin(6*p.t+lane);
            },
            map:p=>{
                const u=p.t/(rows.length-1);
                const tone=.904-.079*layer+.077*scallop;
                if(look){
                    const key=distal?look.pinion:attached?look.cover:undefined;
                    return s.wild(key??wingPaint,.5+.457*p.c,.063+(.872+.023*scallop)*u);
                }
                return s.cloth(4,.035+tone*u,.496+.478*p.c);
            },
            groom:layer===2?{count:31,style:(t,c,l)=>t>1.8&&t<5.81&&Math.abs(c)>.613?
                {along:1.31,across:l*.42,lift:.2,spread:.128,length:.129*width}:null}:null,
        });
    }
    if(look)return;
    // A compact brass-edged wing binding leaves the trailing edge clear.
    const attachment=(t,r)=>[shoulder+width*(.204-.791*t),upperEdge+width*(-.241-.173*Math.sin(3*t)+.091*t),
        width*r,width*r*.659,w*(.619+1.071*Math.sin(1.49*t))];
    const band=[attachment(-.091,.114),attachment(.136,.279),attachment(.356,.349),
        attachment(.61,.329),attachment(.863,.193),attachment(1,.014)];
    s.sweep("wing binding",sweepPath(band),[[0,"chest"],[3.51,upper]],{
        sides:16,steps:3,
        shape:p=>{p.d+=sign*width*.044*Math.cos(3*p.a);},
        map:p=>s.cloth(8,.131+.709*p.t/5,.217+.259*(1-p.c)),
    });
}
export function tailFan(s,d){
    const [root,y,z,tip,w,spread,bend=0]=d.fan;
    const length=(root-z)*(1-(d.plumes?.tuck??0)*.27);
    const arch=flightShape[d.id][4]-(d.plumes?.tuck??0)*.129;
    for(let i=1;i<=3;i++) {
        const t=.061+.274*(i-1);
        s.joint("tail_"+i,i===1?"pelvis":"tail_"+(i-1),root-length*t,mix(y,tip,t));
    }
    const skin=t=>bind([[0,"pelvis"],[.13,"tail_1"],[.363,"tail_2"],[.694,"tail_3"]],t);
    if(d.fire)return phoenixFan(s,d,skin);
    for(let i=-4;i<=4;i++){
        const lane=i/4;
        const flow=d.train??0;
        const flight=d.fork
            ?1-d.fork*(1-Math.abs(lane)**1.711)
            :1-.119*lane*lane-(.043+.054*flow)*Math.cos(3.9*i);
        const arc=(t,a)=>{
            const reach=d.plumage?mix(d.plumage.middle,d.plumage.outer,Math.abs(lane)**1.6):1;
            // Extend the free part only. Sample the same area of the paint
            // even on a long streamer that passes beyond the plate.
            const f=t*flight;
            const extension=length*(reach-1)*f*Math.max(0,t);
            const y0=mix(y,tip,f)-Math.sin(3.73*f)*bend*(1+flow*(.293*Math.sin(i*1.51)-.271*lane*lane))+(Math.sin(i*4)*.148+lane*lane*.21)*w*t
                - d.wing[2] * arch * f*f*(1-.25*lane*lane);
            const curl=flow*Math.max(0,t-.65)**2;
            const rake=d.fork?Math.sin(t*2.29)*Math.abs(lane)**3*length*.043:0;
            const fork=d.fork?t*lane*d.fork:0;
            const quill=d.id==="standard-37"?fork*Math.abs(lane)**6:0;
            // The two long streamers diverge across the back. A little
            // vertical stagger keeps both visible in profile without
            // hiding one behind the folded wing on the rear view.
            return [root-f*length+length*curl*1.526-fork*6-extension-Math.abs(quill)*length*.381,
                y0-rake+fork*w*.916-extension*.21+quill*w*1.967,
                a*w*(1-.813*Math.abs(fork)),a*w*.469,lane*(w*.79+spread*t)+fork*length*.247+quill*length*.447];
        };
        const plume=[arc(-.076,.251),arc(.118,.831),arc(.35,1.134),arc(.66,1.057),
            arc(.854,.827),arc(.964,.456),arc(1,.016)];
        s.sweep("tail",sweepPath(plume),p=>skin(p.t/6),{
            sides:12,steps:3,
            shape:p=>{p.y-=p.radius*.18*(1-Math.abs(p.c));},
            map:p=>{
                if(d.plumes)return s.wild(d.plumes.tail??d.plumes.wing,.501+.437*p.s,.077+.146*p.t);
                const f=flight*p.t/6;
                const back=d.plumage?root-length*f:p.z;
                return d.fork?s.flank(back,mix(y,tip,(root-back)/length)+lane*(root-back)/length*42+p.c*w*.438)
                    :s.flank(back,p.y);
            },
            groom:{count:47,style:(t,c,l)=>t>2.3&&t<5.89?{along:1.13,across:.26*l,
                length:.51*w,spread:.151,lift:.26}:null},
        });
    }
}
