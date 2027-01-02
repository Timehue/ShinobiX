import { mix, bind, curve, interpolate, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { equipment } from "./regalia.mjs";
import { shortSleeve } from "./tunic.mjs";

// A long, tapering cannon below the carpus or hock. The pastern ends
// at the coronet so the two toes and hoof wall rotate as one hard foot.
export function hartLeg(s, pet, pair, side, sign, coat, hip) {
    const fore = pair === "front", parent = fore ? "chest" : "pelvis";
    const limb = fore ? pet.fore : pet.hind;
    const { joint: [uz, uy, kz, , pz, py], x, paw } = limb;
    const depth = x * sign;
    const high = pair + "_upper." + side, low = pair + "_lower." + side, foot = pair + "_paw." + side;
    const hock = fore ? low : "hock." + side;
    const dy = py - uy, width = (paw[1] - paw[0]) * .35;
    const mark = (t, z, half, rad) => [z - half, uy + dy * t, z + half, uy + dy * t, rad, depth];
    const stock = pet.design.stocky;
    const boar = coat?.boar || pet.trim && pet.design.muzzle === "boar";
    const shin = pz - width * (stock ? .21 : .63);
    const knee = fore ? kz : mix(uz, pz, .37) + dy * .055;
    const ankle = fore ? kz : mix(uz,pz,stock ? .76 : .84);
    const kneeAt = fore ? .54 : .328;
    s.joint(high, parent, uz, uy, depth);
    s.joint(low, high, knee, uy + kneeAt * dy, depth);
    if (!fore) s.joint(hock, low, ankle, uy + dy * .671, depth);
    s.joint(foot,hock,pz,py,depth);
    // Bury the proximal cap inside the slim rump of the fawn.
    const root = pet.design.slender ? mark(-.116,uz,x*.746,.317*x) : mark(-.23,uz,x*1.03,.44*x);
    const rings = [root, mark(.014,uz,1.25*x,.95*x),
        mark(.222, mix(uz, knee, .29), x * 1.22, .95*x),
        mark(.347, fore ? mix(uz, knee, .76) : knee - .39*x, x * (fore ? .76 : 1.04), x * .73),
        mark(.497, fore ? kz : mix(knee, ankle, .57), width * (fore ? 1.1 : 1.87), width*1.11),
        mark(.583, fore ? mix(kz, shin, .22) : mix(knee, ankle, .82), width*1.4, width*1.09),
        mark(.664, fore ? mix(kz, shin, .47) : ankle, width*1.15, width*.97),
        mark(.772, fore ? mix(kz, shin, .85) : mix(ankle, shin, .68), width*.89, width*.77),
        mark(.886, shin, width*.88, width*.87),
        mark(.916, shin, width*1.02, width*.94), mark(.983, pz, width*.82, width*.76),
        mark(1.04, pz, width*.68, width*.68)];
    if(stock) for(let i=4;i<rings.length;i++){
        const r = rings[i];
        const w = width * (boar ? [.19,.34,.39,.29,.27,.22,.214,.19][i-4]
            : i < 6 ? .61 : i < 10 ? .41 : .32);
        r[0] -= w;
        r[2] += w;
        r[4] += w*.81;
    }
    if(coat){
        // Round the top of the thigh inside the moving haunch and let
        // the upper tendon emerge gradually below the fold of the flank.
        for(let i=0;i<=3;i++){
            const k=[.53,.79,.941,1][i];
            const row=rings[i];
            row[4]*=k;
            row[5]*=i===0?.57:i===1?.91:1;
            if(i<2)row[1]=row[3]=uy-(i?.057:.192)*dy;
            if(i===2) {
                row[1]=uy+dy*(fore?.114:.196);
                row[3]=uy+dy*(fore?.194:.112);
                row[4]*=1.022;
            }
            if(i===3) {
                row[1]=uy+dy*(fore?.273:.319);
                row[3]=uy+dy*(fore?.355:.256);
                row[4]*=1.141;
            }
        }
    }
    if(hip&&!boar){
        // From the forward stifle the shin slopes back to a high hock.
        // Set the cannon just ahead of the point of the hock so that the
        // leg loads in a shallow S, even in a straight standing pose.
        const heel=shin-.174*width;
        const stifle=uz+x*.146;
        rings[3]=mark(.317,stifle,x*1.094,x*.829);
        rings[4]=mark(.461,mix(stifle,heel,.419),width*2.053,width*1.372);
        rings[5]=mark(.571,mix(stifle,heel,.768),width*1.58,width*1.119);
        rings[6]=mark(.66,heel,width*1.288,width*1.021);
        rings[7]=mark(.771,heel+.12*width,width*.883,width*.777);
    }
    if(coat?.boar){
        // The stifle is close to the belly on the short-legged boars.
        // Taper the inner thigh over the joint instead of pinching the
        // whole width into a single fold at the knee.
        const stifle=fore?kz:knee;
        const curve=[
            [-.463,uz,x*.737,.352,.581],[-.231,uz,x*1.198,.866,.782],
            [.048,uz-2,x*1.352,1.014,.939],[.27,mix(uz,stifle,.68),x*1.163,.927,.979],
            [.457,fore?kz:mix(stifle,ankle,.37),x*.894,.717,.976],
            [.585,fore?mix(kz,shin,.225):mix(stifle,ankle,.82),width*1.61,.657,1],
        ];
        for (let i=0;i<curve.length;i++){
            const [u,z,h,w,d]=curve[i];
            const row=mark(u,z,h,x*w);
            const slope=(fore?1:-1)*x*[.037,.213,.341,.339,.246,.058][i];
            row[1]-=slope;
            row[3]+=slope;
            row[5]*=d;
            rings[i]=row;
        }
    }
    const stops = coat?.boar ? [[-.41,parent],[.15,high],[kneeAt+.167,low],
        ...(fore?[]:[[.743,hock]]),[.9,hock],[1.017,foot]] : [[-.22, parent], [.16, high], [kneeAt - .116, high], [kneeAt + .08,low],
        ...(fore ? [] : [[.55,low], [.72,hock]]), [.91,hock], [1.016,foot]];
    const sample = (k, y) => interpolate(limb.path.map(r => [r[1], r[k]]), y);
    const calf = coat?.shank??coat?.coat;
    const legPanel = fore?"fore":"hind";
    const legMap = (v,lower) => {
        const a=Math.acos(v.c)/Math.PI;
        const l=v.t/(rings.length-1);
        if (side==="R") return s.chart(legPanel,a,l);
        if(lower && v.anchor){
            const [u,t]=v.anchor.paint;
            return s.chart("coat",Math.min(.974,u+v.t*.071),t);
        }
        const fabric = lower ? calf : coat.coat;
        if(coat.equine)return s.wild(fabric,.04+.902*(.067+.839*a-.106*Math.sin(4.28*l)),.062+.88*((v.y-uy)/dy+.164)/1.196);
        return s.wild(fabric,.04+.907*a,.047+.904*l);
    };
    const wallMap=v=>s.wild(coat.hoof,.059+.87*Math.acos(v.c)/Math.PI,.091+.82*(v.y-top)/(ground-top));
    if(fore&&coat?.surcoat){
        // Bind the cap under the armhole, ending above the elbow.
        shortSleeve(s,coat,rings,[[0,parent],[2.28,high]]);
    }
    const kit=coat&&equipment[pet.id];
    if(kit?.greave) {
        // Flared metal lip below the knee, over a tapered section of
        // cannon. Leave the heel open for the long fetlock feathers.
        const plate=(t,k)=>{
            const j=mix(fore?6.37:6.79,coat.deer?8.89:8.317,t);
            const [a,y,b,h,r,d]=curve(rings,j);
            const m=(a+b)*.5;
            return [m+(a-m)*k,y,m+(b-m)*k,h,k*r,d,j];
        };
        const path=[plate(0,.914),plate(.043,1.48),plate(.129,1.479),plate(.204,1.282),
            plate(.618,1.195),plate(.818,1.227),plate(.836,1.387),plate(.959,1.337),plate(1,.856)];
        s.sweep("greave",path,v=>bind(stops,(v.y-uy)/dy),{
            sides:16,steps:3,distanceSteps:1,
            shape(v) {
                const lift=.083*(v.c+.397*Math.cos(4*v.a));
                const [a,y,b,,r,d]=curve(rings,v.other[0]-lift);
                v.z+=(a+b)*.5-v.cz;
                v.y=y;
                v.d=d+(v.d-d)*r/curve(rings,v.other[0])[4];
            },
            split:p=>p.t<=1||p.t>=6&&p.t<7,
            map:(v,rim)=>s.wild(rim?kit.trim:kit.greave,.503+.466*v.c,.045+.112*v.t),
        });
    }
    if(coat?.wrap||coat?.gilt) {
        const start=6.497, finish=9.319;
        const hem = (t,k) => {
            const u=mix(start,finish,t), [l,y,r,h,d,x]=curve(rings,u);
            const mid=(l+r)*.5;
            return [mid+(l-mid)*k,y,mid+(r-mid)*k,h,d*k,x];
        };
        const band=[hem(0,.93),hem(.047,1.137),hem(.26,1.161),hem(.375,1.122),
            hem(.412,1.2),hem(.641,1.132),hem(.678,1.19),hem(.916,1.144),hem(1,.911)];
        s.sweep("wrap",band,v=>bind(stops,(v.y-uy)/dy),{
            sides:18,steps:3,map:v=>s.wild(coat.wrap??"gilt cloud",.052+.892*Math.acos(v.c)/Math.PI,.047+.11*v.t),
            shape(v) {v.y+=width*v.c*(coat.gilt?.64:.18);},
        });
    }
    // At a joined hip the pelvis weights come from the opened
    // flank. Avoid counting them a second time on the leg side.
    const segments=hip?stops.slice(1):stops;
    const weights=v=>bind(segments,(v.y-uy)/dy*(hip&&v.t<2.5?smooth(v.t/2.5):1));
    const upper=hip?.join.leg(side,rings,null,{boar,weights});
    const joint=s.sweep(high,rings,upper?.weight??weights,{
        openStart:!!upper,shape:upper?.shape,
        unroll:upper?{key:legPanel,reverse:side==="R"}:undefined,
        sides: coat?24:16, steps:coat?4:2,distanceSteps:coat?2:1,
        chart:coat && side==="L" ? legPanel : undefined,
        blend:v=>v.anchor?smooth((3.86-v.t)/3.44):coat?.shank?Math.min(1,Math.max(0,(v.t-4.6+Math.sin(9*v.a+.7*v.t)*.43)/1.29)):0,
        tone:hip && coat.body==="meadow spots"?(u,t)=>
            1-smooth((u-.448)*6)*smooth((1-u)*8)*smooth((.548-t)*5)*smooth(t*12)*.404:undefined,
        overlay:!fore && coat?.body==="meadow spots"?v=>{
            const spot=(c,t,w,h)=>smooth(3.12*(1-((v.c-c)/w)**2-((v.t-t)/h)**2));
            const value=Math.max(spot(.05,1.11,.196,.216),spot(.43,1.53,.162,.227),
                spot(-.32,1.241,.204,.173),spot(-.56,1.845,.184,.187),
                spot(-.13,1.906,.213,.243),spot(.22,2.268,.179,.197));
            return [...s.wild("chalk",.5+.31*v.c,.04+.068*v.t),value];
        }:undefined,
        groom:coat?{count:s.low?83:223,style:(t,c,d)=>c<.59&&t>.51&&t<(kit?.greave?5.992:coat.equine?9:4.181)?
            {along:1,across:d*.359,length:hip&&t<2.94?9:t>5?14:19,spread:.132,lift:hip&&t<2.94?.17:.272}:null}:undefined,
        map: coat ? legMap : v => s.flank(mix(sample(0, v.y), sample(2, v.y), .5 + .395 * v.c), v.y),
    });
    upper?.stitch(joint,hip.torso);
    if(coat?.glass||coat?.waterMane||coat?.gilt){
        // Pastern fans turn with the fetlock. Start each tuft below the
        // coat, using the very same taper as the leg above the hoof.
        for(let i=-1;i<=1;i++){
            const p=coat.gilt?9.36:9.94;
            const [a,y,b,,r,d]=curve(rings,p);
            const leaf=(t,w)=>{
                const rise=coat.gilt?53:coat.glass?48:42;
                return [mix(a,b,.24)-t*(.839*r+11)-8*Math.sin(t*4.83),
                    y-rise*t+i*i*8*t,w,w*.83,d+i*(r*.28+12*t)];
            };
            const curvelet=[leaf(0,5),leaf(.32,9),leaf(.691,6),leaf(1,.29)];
            s.sweep("fetlock",sweepPath(curvelet),()=>bind(stops,(y-uy)/dy),{
                sides:8,steps:2,distanceSteps:1,
                map:v=>s.wild(coat.glass?"snow lock":coat.gilt?"lilac curls":"jade curls",
                    .493+.381*v.c,.925-.286*v.t)});
        }
    }
    const [a,b,top,ground] = paw;
    if (boar) return splitHoof(s,foot,paw,depth,width,coat&&wallMap);
    const level = (t, left, right, w) => [mix(a,b,left), mix(top,ground,t), mix(a,b,right), mix(top,ground,t), width*w, depth];
    if ((pet.trim||coat) && pet.id === "mythic-12") {
        // Fluted crystal walls. Carry the facets up to the fetlock but
        // keep the sole flat, including where the two toes meet.
        const wall = [level(-.41,.12,.48,.48),level(-.03,.041,.63,.87),level(.18,.01,.79,1.02),
            level(.58,.018,.932,1.115),level(.89,.04,1.031,1.19),level(1,.097,1,1.16)];
        s.sweep(foot,wall,foot,{
            sides:22, steps:3, distanceSteps:2,
            shape(v) {
                const facet = 1 + .052*Math.cos(6*v.a);
                v.d=depth+(v.d-depth)*facet;
                v.z=v.cz+(v.z-v.cz)*facet-Math.exp(-(v.s*v.s)/.076)*Math.max(v.c,0)*width*.4;
            },
            map:v=>s.wild(coat?"sky crystal":"moonstone",.5+.449*v.c+.043*v.s,.082+.166*v.t),
        });
        s.sweep("frost rim",[level(-.14,.054,.58,.86),level(.008,.002,.693,1.023),level(.11,.069,.72,.979)],
            foot,{sides:14,map:v=>s.wild("steel",.5+.468*v.c,.23+.311*v.t)});
        return;
    }
    if (coat?.equine || pet.trim && pet.design.muzzle === "horse") {
        const wall = [level(-.43,.081,.492,.72),level(-.21,.018,.62,.85),level(.064,-.014,.69,1.01),
            level(.31,.01,.792,1.08),level(.719,.058,.934,1.19),level(.88,.091,.999,1.21),
            level(.972,.115,.996,1.19),level(1,.14,.916,1.095)];
        return s.sweep(foot,wall,foot,{sides:24,steps:2,distanceSteps:2,
            map:coat?wallMap:v=>s.flank(mix(a,b,.477+.326*v.c+.065*v.s),mix(top,ground,.088+v.t*.109)),
            streak:[.46,.52,.05,.94],
        });
    }
    s.sweep(foot, [level(-.25,.07,.58,.56),level(.11,.05,.67,.86),
        level(.27,.04,.76,1),level(.92,.071,.997,1.12),level(1,.1,1,1.13)],foot,{
        sides: 22, steps: 1,
        map: coat ? wallMap : v => s.flank(mix(a,b,.48 + v.c*.37), mix(top,ground,.26 + v.t*.16)),
        shape(v) {
            const gap = Math.exp(-(((v.d-depth)/width)**2)/.03);
            v.z -= gap * Math.max(0,v.c) * width*.29;
        },
    });
}

// The rounded heel carries the weight into the paired toes. The two
// shorter claws point back and stop above the ground on the same bone.
function splitHoof(s, foot, [a,b,top,floor], depth, width, leather) {
    const section = ([t,back,front,rad,side=0])=>
        [mix(a,b,back),mix(top,floor,t),mix(a,b,front),mix(top,floor,t),width*rad,depth+width*side];
    const paint = leather || (v=>s.flank(mix(a,b,.44+.29*v.c+.107*v.s),mix(top,floor,.15+.69*(v.y-top)/(floor-top))));
    const heel = [[-.42,.106,.46,.58],[-.18,.041,.557,.86],[.15,.028,.66,1.03],
        [.43,.061,.691,1.09],[.76,.099,.636,1],[.93,.175,.587,.918],[1,.218,.553,.79]];
    s.sweep(foot,heel.map(section),foot,{sides:18,steps:3,map:paint});
    for (const sign of [-1,1]) {
        const toe = [[-.013,.27,.57,.31,.37],[.117,.212,.723,.46,.433],[.36,.18,.822,.547,.49],
            [.639,.18,.935,.578,.562],[.818,.22,1,.562,.574],[.937,.267,1.01,.51,.596],
            [1,.32,.948,.453,.582]];
        s.sweep("toe",toe.map(([t,l,r,w,d])=>section([t,l,r,w,d*sign])),foot,{
            sides:16,steps:2,distanceSteps:2,map:paint,
        });
        const small = [[-.55,.036,.44,.14,.56],[-.41,-.014,.29,.263,.73],
            [-.18,-.087,.24,.248,.797],[.07,-.089,.137,.181,.836],[.197,-.049,.014,.052,.866]];
        s.sweep("dewclaw",small.map(([t,l,r,w,d])=>section([t,l,r,w,d*sign])),foot,{
            sides:10,map:leather || (v=>s.flank(mix(a,b,.35+.177*v.c),mix(top,floor,.18+.138*v.t))),
        });
    }
}

export function tine(s, bone, line, texture, solar = false) {
    const horn = sweepPath(line);
    s.sweep("antler", horn, bone, {
        sides: solar ? 16 : 12,
        steps: solar ? 7 : 4,
        distanceSteps: solar ? 4 : 1,
        streak: solar && [.43,.852,.041,.984],
        map: v => texture(.5 + .44 * v.c, v.t/(horn.length-1)),
        shape(v) {
            const mul = 1 + (solar ? .013 : .051) * Math.cos(v.t*15.4);
            v.z = v.cz + (v.z - v.cz)*mul;
            v.y = v.cy + (v.y - v.cy)*mul;
            v.d = v.lateral + (v.d - v.lateral)*mul;
        },
    });
}

// Overlapping wavy locks grow out of the nape. Stagger their lengths,
// curl and depth so the silhouette changes as the neck turns.
export function flowingMane(s, pet) {
    const { eye: [x, y], scale } = pet.head;
    const { mane, manePaint: [u, v, w, h] } = pet.design;
    s.joint("mane","neck",x - scale*93, y);
    // Separate locks start beneath the poll and overlap the neck mane.
    // Keep their roots on the skull during a head turn. Only their ends
    // trail the moving mane and part outside the ears.
    if (pet.trim && (pet.design.tine || pet.design.muzzle === "horse")) {
        const gust = pet.id === "mythic-12", bolt = pet.id === "mythic-13";
        for (let i=-2; i<=2; i++) {
            const across = Math.abs(i);
            const run = (gust ? 255 : bolt ? 228 : 267) - 12*across + 7*i;
            const lift = bolt ? 31 - across*7 : gust ? 23 - across*6 : 13;
            const tuft = (t,r) => {
                const side = i*(9 + 13*t) + 9*Math.sin(6*t+i*.59);
                const height = -26+6*across - 26*Math.sin(t*4.35)
                    - lift*(t+.29*Math.sin(8*t)) + (28-12*across+9*i)*t*t*t;
                return [x-scale*(21+run*t),y+scale*height,scale*r,scale*r*1.46,scale*side];
            };
            const locks = [tuft(0,4),tuft(.15,9),tuft(.31,11),tuft(.54,10),
                tuft(.69,9),tuft(.8,6),tuft(.92,3),tuft(1,.15)];
            s.sweep("forelock",sweepPath(locks),[[0,"head"],[3,"head"],[6.8,"mane"]],{
                sides:12,steps:3,distanceSteps:2,streak:[.49+.105*i,.96,.12,.96],
                map:p=>s.flank(u+w*(.97-p.t*.124),v+h*(.34+.08*i+p.c*.12)),
                groom:{count:102,style:(t,c,l)=>t>.9 && t<5.97
                    ? {along:1,across:l*.11,length:24*scale,lift:.21,spread:.105} : null},
            });
        }
    }
    for (const sign of [-1,0,1]) for (let i = 0; i < 10; i++) {
        const f = i / 9;
        const len = (166 - f*32 + 21 * Math.sin(i*2.41) + (sign ? 0 : 29)) * mane/2;
        const lane = (t,r) => {
            const a = x - scale*(36 + 35*f + len*t);
            const b = y + scale*(-34 + 109*f + 26*t - 15 * Math.sin(7*t+f*4.5)
                - 14*Math.sin(t*11 + .61*i) * t);
            const d = scale * sign * (16 + 9 * Math.sin(f*3.1) + 20*Math.sin(2.7*t) + 6*Math.sin(i*3+t));
            return [a,b,scale*r,scale*r*(sign ? .8 : 1.96),d];
        };
        const curve = sweepPath([lane(0, 4),lane(.18, 14),lane(.36,18),lane(.57,18),
            lane(.73, 14),lane(.86,9),lane(.94,3),lane(1,.16)]);
        s.sweep("forelock",curve,[[0,"head"],[1.3,"neck"],[4,"mane"]],{
            sides: 12, steps: 3, map: p => s.flank(u+w*(.98-p.t*.13),v+h*(.18 + f*.6 + p.c*.14)),
            groom: {count: 77, style: (t,c,a) => t > 1 && t < 6.2 ? {
                along: 1, across: .31*a, length: 26*scale, spread:.11, lift:.19,
            } : null },
        });
    }
}

// Carry the parting of the Kirin's mane down its plume. The flowing
// tips share the weights of the dock all the way round the bend.
export function kirinTail(s, pet, bones) {
    const gust = pet.id === "mythic-12", bolt = pet.id === "mythic-13";
    if (!gust && !bolt && pet.id !== "legendary-5") return;
    const [x,y,w,h] = pet.design.manePaint;
    const radius = Math.max(...pet.tail.map(p=>p[4]));
    for (const side of [0,-1,1]) for (let lane=0;lane<3;lane++) {
        const start = .71 + lane*1.26 + Math.abs(side)*.42;
        const span = gust ? 3.86 : bolt ? 3.34 : 3.53;
        const size = side ? .212 : .254;
        const locks = [[0,.47,.65],[.16,.85,.94],[.33,1.02,1],[.51,1.058,.966],
            [.68,1.127,.74],[.84,1.153,.51],[.936,1.18,.24],[1,1.253,.018]];
        const rows = locks.map(([t,out,r]) => {
            const at = start+t*span;
            const [a,b,c,d,e] = curve(pet.tail,at);
            const angle = side * (.84+.273*lane+.14*Math.sin(6*t));
            const offset = -out * Math.cos(angle);
            const crest = t*t*radius;
            const wave = Math.sin(t*8.1+lane*.71-.522);
            const rise = gust ? .87+.21*lane+.48*wave : bolt ? (lane === 1 ? .04 : .98)+.18*wave : .43*wave;
            const drift = (gust ? .39 : bolt ? .52 : .16) + .26*(lane === 1 ? 1 : 0);
            const z = (a+c)/2 + (c-a)*.5*offset - crest*drift;
            const level = (b+d)/2 + (d-b)*.5*offset - crest*rise;
            return [z,level,radius*r*size,radius*r*size*.93,out*Math.sin(angle)*e+side*.22*crest];
        });
        // The normal of the heavy underlying plume turns quickly near
        // its widest point. Fair the guide curve before deriving normals.
        for (let pass=0;pass<3;pass++) {
            const before = rows.slice();
            for (let i=1;i<rows.length-1;i++) {
                rows[i] = before[i].map((a,j)=>j===2 || j===3 ? a :
                    a*.52 + .24*(before[i-1][j]+before[i+1][j]));
            }
        }
        const knots = sweepPath(rows).map((row,i)=>[...row,start+span*locks[i][0]]);
        s.sweep("brush",knots,v=>bind(bones,v.other[0]),{
            sides:10, steps:3, distanceSteps:2, streak:[.26+.168*lane,.944,.12,.97],
            map:v=>s.flank(x+w*(.94-.122*v.t),y+h*(.24+.2*lane+.12*v.c)),
            groom:{count:66,style:(t,c,l)=>t>.63 && t<5.6
                ? {along:1,across:l*.19,length:.37*radius,lift:.24,spread:.14} : null},
        });
    }
}

// Beams are in head space. Each branch starts on a numbered station of
// its beam. Keep the pedicle short so it remains seated behind the ear.
const racks = {
    "standard-16":{
        beam:[[-39,-28,8,18],[-41,-54,8,26],[-66,-77,6,38],[-76,-101,5,39],[-65,-122,.37,36]],
        branches:[[1,[-23,-65,5,26],[-23,-87,.35,28]],[2,[-55,-93,4,34],[-46,-99,.26,31]]],
    },
    // Short hooked thorns, carried low and wide.
    "rare-16": {
        beam: [[-27,-22,14,18],[-43,-52,13,33],[-79,-62,11,49],[-117,-61,10,74],
            [-166,-77,8,96],[-199,-109,5,105],[-201,-149,.2,102]],
        branches: [[1,[-16,-68,8,32],[-9,-88,5,37],[-17,-110,.2,38]],
            [2,[-84,-96,8,53],[-70,-131,.2,44]],
            [3,[-151,-46,6,82],[-193,-38,.2,101]],
            [4,[-182,-106,6,85],[-173,-138,.2,84]]],
    },
    // A high open lyre with a small inward-facing fork on each tip.
    "legendary-3": {
        beam: [[-27,-22,13,18],[-47,-59,12,41],[-95,-77,11,76],[-147,-91,10,107],
            [-192,-125,9,139],[-211,-163,7,146],[-204,-199,4,135],[-182,-223,.15,108]],
        branches: [[1,[-12,-83,8,25],[1,-112,5,24],[-14,-138,.15,32]],
            [2,[-84,-114,8,61],[-81,-148,5,52],[-101,-182,.15,41]],
            [3,[-148,-131,8,98],[-136,-166,5,84],[-112,-191,.15,67]],
            [4,[-232,-123,7,157],[-261,-142,4,151],[-275,-166,.15,138]],
            [5,[-240,-196,5,151],[-245,-224,.15,137]],
            [6,[-198,-222,3,143],[-204,-238,.15,147]]],
    },
    // The crown curls forward over an opening like a rising sun. Leave
    // space inside the arc for the head to read against the flame tips.
    "mythic-3": {
        beam: [[-27,-22,16,18],[-43,-63,15,37],[-91,-85,14,61],[-153,-92,13,82],
            [-213,-118,12,91],[-243,-163,11,95],[-230,-207,9,87],[-197,-235,7,80],
            [-151,-243,5,68],[-117,-225,.16,58]],
        branches: [[1,[-12,-86,9,29],[4,-119,6,19],[-8,-158,.2,17]],
            [2,[-73,-119,9,44],[-57,-152,6,38],[-68,-195,.2,34]],
            [3,[-205,-76,8,101],[-254,-79,5,114],[-288,-108,.2,127]],
            [4,[-257,-126,8,108],[-279,-150,6,118],[-311,-161,.2,126]],
            [5,[-274,-196,8,104],[-284,-225,5,117],[-315,-247,.2,130]],
            [6,[-234,-241,7,95],[-245,-270,4,101],[-242,-286,.2,112]],
            [7,[-182,-263,6,81],[-170,-292,.2,64]]],
    },
    // Slender swept glass flutes above the flowing mane.
    "mythic-12": {
        beam: [[-27,-22,13,18],[-52,-57,11,35],[-98,-84,9,53],[-151,-99,8,69],
            [-213,-119,6,71],[-262,-152,4,55],[-285,-198,.2,36]],
        branches: [[1,[-24,-95,7,23],[-36,-136,.2,17]],
            [2,[-112,-125,7,55],[-143,-152,5,49],[-181,-169,.2,28]],
            [3,[-197,-87,7,92],[-234,-91,4,104],[-273,-111,.2,112]],
            [5,[-292,-158,4,68],[-320,-179,.2,78]]],
    },
    // Lightning splits in opposing directions from a broad central crook.
    "mythic-13": {
        beam: [[-27,-22,15,18],[-43,-57,13,36],[-109,-64,12,58],[-91,-108,10,68],
            [-172,-125,9,102],[-148,-174,7,123],[-225,-210,.16,144]],
        branches: [[1,[-12,-82,8,27],[-28,-108,6,21],[5,-145,.14,14]],
            [2,[-154,-57,9,91],[-162,-87,6,114],[-233,-98,.14,132]],
            [3,[-67,-157,7,61],[-88,-170,4,59],[-77,-206,.2,47]],
            [4,[-214,-162,7,113],[-252,-146,5,123],[-305,-174,.2,138]],
            [5,[-129,-201,5,122],[-144,-235,.14,105]]],
    },
};

// The flowers sit on the outside of the lightning forks. A short
// turned calyx holds the five cupped petals against the antler.
function kirinBloom(s, [z,y,,,d], sign, radius, cant) {
    // The flower faces out from the side of the tine. Revolve its
    // gold cup around the transverse axis so it cups every petal root.
    const center = (u,w) => [z-radius*w,y,z+radius*w,y,radius*w,d+sign*u*radius];
    const stem = [center(-.23,.183),center(.02,.359),center(.46,.23),center(.57,.066)];
    s.sweep("calyx",stem,"head",{sides:12,steps:2,
        shape(v) {
            v.y += v.s * v.radius;
            v.d = v.lateral;
        },
        map:v=>s.wild("gold",.5+.42*v.s,.103+.249*v.t)});
    for(let j=0;j<5;j++) {
        const a=cant+j*Math.PI*.4;
        const petal=(u,w)=>[z+radius*u*Math.cos(a),y+radius*u*Math.sin(a),
            radius*w,radius*w*.28,d+sign*radius*(.202+u*u*.154)];
        const blade=[petal(.02,.06),petal(.42,.257),petal(.83,.355),petal(1,.08)];
        s.sweep("petal",sweepPath(blade),"head",{sides:8,steps:2,
            map:v=>s.wild("petal",.5+.438*v.c,.941-.294*v.t)});
    }
}

export function antlers(s, pet, coat) {
    const d = pet.design, h = pet.head, f = h.scale;
    const [z, y] = h.eye;
    const [x0,y0,w,height] = d.tine??[];
    const map = (u,v) => coat ? s.wild(coat.antler,u,v) : pet.trim && pet.id === "mythic-12" ? s.wild("frost",u,v)
        : s.face(x0 + u*w, y0 + v*height);
    if (coat?.racer){
        if(coat.glass){
            const spire=[[-9,-25,13],[1,-53,11],[14,-83,9],[21,-121,5],[19,-159,.2]];
            return tine(s,"head",spire.map(([a,b,r])=>[z+f*a,y+f*b,r*f,r*f,0]),map);
        }
        for(const sign of [-1,1]){
            const place=([a,b,r,d])=>[z+f*a,y+f*b,r*f,r*f,sign*d*f];
            if(coat.deer){
                // Each ray sweeps back and then hooks into the light.
                const crown=[[-33,-13,13,19],[-57,-57,16,31],[-89,-92,15,48],
                    [-96,-129,10.6,56],[-78,-159,6.34,52],[-67,-181,.35,41]];
                tine(s,"head",crown.map(place),map,true);
                for(const line of [
                    [[-51,-50,13,28],[-36,-75,11,27],[-38,-98,7,21],[-53,-126,.21,17]],
                    [[-78,-84,12,45],[-110,-93,11,63],[-135,-112,7,79],[-145,-146,.21,83]],
                    [[-93,-120,8,55],[-117,-146,6,62],[-121,-164,4,69],[-118,-181,.21,70]],
                ])tine(s,"head",line.map(place),map,true);
                continue;
            }
            if(coat.gilt){
                const arch=[[-16,-15,14,13],[-30,-78,19,24],[-74,-131,18,32],
                    [-99,-174,14,38],[-128,-212,7,45],[-151,-234,.13,57]];
                const tip=(u,v)=>s.wild("lilac curls",u,v);
                tine(s,"head",arch.map(place),tip);
                for(const [i,x] of [[1,36],[2,45],[3,51]]){
                    const [a,b]=arch[i];
                    tine(s,"head",[[a,b,10,x-9],[a-26,b-15,8,x],[a-37,b-29,.16,x+4]].map(place),tip);
                }
                const comb=[[3,-21,3,22],[-21,-41,6,27],[-62,-68,6,38],[-89,-91,.16,41]];
                tine(s,"head",comb.map(place),map);
                continue;
            }
            const arc=[[-26,-16,14,21],[-42,-65,13,31],[-68,-87,11,42],
                [-109,-105,9,52],[-137,-144,6,51],[-146,-188,.16,47]];
            tine(s,"head",arc.map(place),map);
        }
        return;
    }
    if (d.unicorn) {
        const spire = [[-16,-16,10],[-7,-30,9],[19,-48,7],[55,-65,4],[85,-83,.09]]
            .map(([a,b,r])=>[z+f*a, y+f*b, f*r, f*r, 0]);
        return tine(s,"head",spire,map);
    }
    const {beam,branches} = ((pet.trim||coat) && racks[pet.id]) || d.antlers;
    const span=coat?.rack??1;
    for (const sign of [-1,1]) {
        const at = ([a,b,r,x]) => [z + (a*span-27*(1-span))*f, y + (b*span-22*(1-span))*f, r*f, r*f, x*f*sign];
        const spine = beam.map(at);
        tine(s,"head",spine,map,pet.trim && pet.id === "mythic-3");
        if (pet.trim && pet.id === "mythic-13") {
            kirinBloom(s,spine[2],sign,f*30,.266);
            kirinBloom(s,spine[4],sign,f*21,.59);
        }
        for (const [base, ...twig] of branches) {
            const [az, ay, , ax] = beam[base];
            tine(s,"head",[[az,ay,twig[0][2]*1.21,ax],...twig].map(at),map);
        }
    }
}
