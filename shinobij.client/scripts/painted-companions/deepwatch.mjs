import { Euler, Quaternion, Vector3 } from "three";
import { browClasp, tideBracer } from "./ironwork.mjs";
import { bind, curve, mix, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { curvedSkin } from "./curved-skin.mjs";
import { poseJoints, take } from "./performance.mjs";
import { supportPlane } from "./grounding.mjs";

const sides = [["L",1],["R",-1]];
const design = {
    id: "legendary-20", frame: [0,0,732,0,887,887], width: 1774, kraken: true,
    // Two lifting arms carry the old attack accents. Nothing on the animal
    // is weighted to a leg, hand or foot track in the source motion bank.
    bindings: Object.fromEntries(sides.flatMap(([side]) => [
        ["curl_2_1." + side, "upper_arm." + side],
        ["curl_2_3." + side, "forearm." + side],
    ])),
};
export const deepwatch = [{ ...study(design), side: [0,0,1774,887], origin: [0,759], charts: { skull: [704,476] } }];

function mantle(s) {
    // Dome, brow folds, eye sockets and web form a single closed surface.
    // The painted eye follows the recessed area below the cloth ridge.
    const profile = [
        [185,-24,2,2],[189,-24,33,32],[203,-24,72,71],[226,-21,106,103],
        [257,-19,131,125],[278,-16,145,138],[294,-15,149,145],
        [309,-15,151,148],[333,-11,145,144],[354,-6,142,137],
        [366,0,138,133],[384,9,130,130],[405,11,124,125],
        [426,9,118,119],[450,3,112,114],[488,3,119,126],
        [517,1,119,130],[546,0,103,109],[570,0,78,84],[579,0,24,23],[580,0,.7,.7],
    ];
    s.sweep("skull", profile.map(([y,z,r,w]) => [z-r,y,z+r,y,w]), "head", {
        chart: "skull", sides: 84, steps: 3, distanceSteps: 2,
        shape: p => {
            const x = Math.abs(p.d);
            const ridge = Math.exp(-((p.y-365)**2/800))*smooth(p.c);
            const lid = Math.exp(-((p.y-398)**2/313 + (x-55)**2/789))*smooth(p.c);
            p.y += (11-x*.176)*ridge;
            p.z += 4*ridge-7*lid;
        },
        map: (p, back) => {
            const side = Math.acos(p.c);
            if (back) return s.wild("deep tide", .053+.87*side/Math.PI, .057+.042*p.t);
            const reach = Math.min(124, side*155);
            return s.wild("en face", (182-reach)/362, (243+(p.y-399)*(p.y<399?1.12:1.23))/362);
        },
        blend: p => Math.max(smooth((.696-p.c)/.201), smooth((5.1-p.t)/2.68), smooth((p.y-423)/27)),
    });
    // Cloth passes around the entire head, sloping down to meet the eyes.
    const band = [[-7,-8],[0,1],[5,5],[14,6],[21,4],[25,7],[39,6],[45,4],[49,7],[57,6],[63,2],[69,-8]];
    s.sweep("forehead wrap",band.map(([dy,dr]) => {
        const y = 284 + dy, z = -13+dy*.12, r = 150+dr-dy*.077;
        return [z-r,y-24,z+r,y+21,r*.994,0,dy];
    }),"head",{
        sides: 70,steps: 3,
        shape: p => {
            const tip = smooth((p.other[0]-9)/57);
            p.y += (9+17*tip)*smooth(p.c)**2*(1-smooth(Math.abs(p.d)/105)) + 3.6*p.s*Math.cos(p.t*.97+p.a);
            p.z += 5*tip*smooth(p.c);
        },
        map: p => s.wild("abyss silk",.453+.314*p.s+.179*p.c,.387+.053*p.t),
    });
    browClasp(s,{z:0,y:342,f:1,depth:145,width:47,height:21,drop:8,slope:.075,bend:.0034,seat:12},
        {iron:"blue steel",rim:"gilt",crest:"cloud crest"});
    s.sweep("knot",sweepPath([[-145,276,19],[-162,288,27],[-179,300,29],[-193,309,21],[-195,313,4]]),
        "head",{sides:22,steps:3,map:p=>s.wild("abyss silk",.49+.418*p.c,.081+.21*p.t)});
    for (const [,sign] of sides) {
        const rows = [[-164,296,13,11,sign*4],[-195,293,17,12,sign*10],[-225,302,21,9,sign*29],
            [-254,318,19,6,sign*42],[-283,323,16,4,sign*48],[-312,338,1,1,sign*57]];
        if (sign < 0) for (const [i,row] of rows.entries()) { row[1]+=14*i; row[0]+=6*i; }
        // Sweep the two headband ends back in a trailing curve. The knot
        // and first ring stay embedded in the mantle as the tips flex.
        for (const [i, row] of rows.entries()) {
            const t = i / (rows.length - 1);
            row[0] -= 88 * t;
            row[1] -= (sign > 0 ? 53 : 36) * smooth(t) + 21 * Math.sin(t * Math.PI * 2);
            row[2] *= 1 + .47 * Math.sin(t * Math.PI);
            row[4] += sign * 128 * t;
        }
        s.sweep("ribbon",sweepPath(rows),"head",{sides:18,steps:4,
            map:p=>s.wild("abyss silk",.055+.175*p.t,.466+.401*p.c)});
    }
}

// Transverse placement, elevation, fore/aft reach and radius. The anterior
// pair curl forward from the face. The posterior pair trail on the ground.
const paths = [
    [[44,428,53,32],[50,479,75,52],[58,535,109,64],[79,577,146,58],
        [105,597,207,54],[133,615,273,49],[145,648,331,45],[134,694,356,41],
        [94,727,364,32],[54,736,355,23],[33,717,336,14],[34,698,322,9],[52,691,321,4],[61,699,329,.9]],
    [[78,441,16,28],[102,479,47,46],[143,525,71,58],[187,541,84,53],
        [249,526,92,51],[309,521,110,48],[353,554,137,43],[369,605,153,36],
        [360,666,158,32],[361,705,175,27],[389,735,194,22],[427,740,199,16],
        [451,721,196,12],[448,696,189,8],[428,686,186,4],[418,695,184,.9]],
    [[78,439,-20,25],[105,469,-42,46],[168,479,-68,53],[231,478,-84,50],
        [304,444,-82,46],[355,403,-79,42],[372,343,-75,37],[361,285,-49,32],
        [328,250,-20,27],[297,237,11,22],[276,209,22,18],[287,169,32,14],
        [322,158,34,11],[347,182,26,7],[336,211,21,4],[315,211,19,.9]],
    [[41,452,-57,30],[50,484,-95,54],[63,509,-140,56],[76,544,-187,51],
        [93,595,-210,46],[124,634,-226,43],[178,652,-246,39],[218,660,-279,34],
        [227,683,-319,31],[203,715,-347,27],[166,738,-355,21],[131,741,-350,16],
        [112,720,-342,12],[117,700,-330,8],[134,691,-319,4],[148,700,-318,.8]],
];

const pivots = [1,3,5,7,9,11,13];
const curl = (i,k,side) => "curl_"+i+"_"+k+"."+side;

function cups(s,rows,binds,sign,bracer) {
    for (let i=2; i<rows.length-2; i++) {
        if(i===bracer) continue;
        const [z,y,,,r,x,a,b,c,d,e,f,g,h,k] = rows[i];
        const radial = new Vector3(a,b,c).negate();
        const axis = new Vector3(d,e,f).multiplyScalar(sign);
        const tangent = new Vector3(g,h,k);
        const center = new Vector3(x,y,z);
        const cup = s.low ? [[.77,.21],[1.075,.36],[1.108,.243],[1.021,.02]]
            : [[.7,.21],[.944,.338],[1.058,.361],[1.115,.287],[1.071,.176],[1.021,.02]];
        s.sweep("sucker",cup
            .map(([u,w])=>{
                const p=center.clone().addScaledVector(radial,r*u);
                return [p.z,p.y,p.z,p.y,w*r,p.x];
            }),()=>bind(binds,i), {
            sides:12, steps:2,
            shape: p => {
                const v = new Vector3(p.lateral,p.cy,p.cz).addScaledVector(axis,p.radius*p.c)
                    .addScaledVector(tangent,p.radius*p.s*1.29);
                p.d=v.x; p.y=v.y; p.z=v.z;
            },
            map: p => s.wild("shell pink",.469+.312*p.c,.27+.104*p.t+.106*p.s),
        });
    }
}

function tendril(s,index,side,sign) {
    const path = paths[index].map(([x,y,z,r],i)=>{
        const sway = smooth((i-2)/8)*sign;
        return [x*sign, y+sway*[6,0,41,0][index], z+sway*[15,-34,-30,27][index], r];
    });
    const {rows,shape} = curvedSkin(path, index === 2 ? [-sign*.05,-1,.04] : [sign*.1,-.53,.85]);
    let parent = "head";
    const stops = [[.13,parent]];
    for (const [k,t] of pivots.entries()) {
        if (t >= path.length-1) break;
        const [x,y,z] = path[t], name = curl(index,k,side);
        s.joint(name,parent,z,y,x);
        stops.push([t+.977,name]);
        parent = name;
    }
    s.sweep("tendril",rows,stops,{
        sides:26,steps:5,distanceSteps:2,shape,
        split:(p,q)=>p.c+q.c<0,
        map: (p,under) => {
            const t=p.t/(rows.length-1);
            const w=.495-.409*p.s*sign;
            return s.wild(under?"foam crest":"deep tide",.066+.857*t,under?.327+.347*w:w);
        },
    });
    const bracer = index===2 ? 4 : index===0 ? 3 : 0;
    if(bracer) tideBracer(s,rows,stops,shape,bracer);
    cups(s,rows,stops,sign,bracer);
}

export function kraken(pet,low) {
    const s=sculpt(pet,low);
    s.joint("pelvis","root",0,513);
    s.joint("spine","pelvis",0,482);
    s.joint("chest","spine",2,463);
    s.joint("neck","chest",7,439);
    s.joint("head","neck",5,428);
    mantle(s);
    for (const [side,sign] of sides) for (let i=0;i<4;i++) tendril(s,i,side,sign);
    const g=s.finish();
    // Interpolate the rest normals across the web of each arm. Each arm
    // emerges from the mantle with the mantle's radial normal and gradually
    // becomes round as it leaves the webbing and gains its own motion.
    const n=new Vector3(), radial=new Vector3();
    for (const section of g.sections) {
        if (section.name!=="tendril") continue;
        const {first,count}=section;
        for (let v=first;v<first+count;v++) {
            radial.fromArray(g.position,3*v);
            const h=radial.y;
            radial.y=0;
            const f=smooth((.239-radial.length())/.074)*smooth((h-.224)/.107);
            n.fromArray(g.normal,3*v).lerp(radial.normalize(),f*.985).normalize().toArray(g.normal,3*v);
        }
    }
    return g;
}

const turn = (x,y,z) => new Quaternion().setFromEuler(new Euler(x,y,z,"ZXY"));
const wave = t => Math.sin(2*Math.PI*t);

export function undertow(pet,geometry) {
    const ground = supportPlane(geometry);
    // A ripple passes through each arm at a different phase. Specify world
    // directions per link so the curl is maintained as the mantle turns.
    const frame = (time,mode) => {
        const t = time === 1 ? 0 : time;
        const run = mode === "run", moving = run || mode === "walk";
        const hi = mode === "hello" ? wave(t*.5)**2 : 0;
        const p = poseJoints(geometry.joints);
        const speed = run ? 1 : moving ? .59 : .16;
        const press = wave(2*t);
        p.set("pelvis",turn(speed*.061*press,speed*.093*wave(t),speed*.073*wave(t+.38)));
        p.orient("head",turn(.025*press+speed*.11-.13*hi,.057*wave(t+.14),.02*wave(t-.15)+.19*hi));
        for (const [side,sign] of sides) for (let i=0;i<4;i++) {
            const reach = [1,.18,.58,-.89][i];
            const raised = i === 2;
            for (let k=0;k<pivots.length;k++) {
                const name=curl(i,k,side);
                if (!geometry.joints.has(name)) continue;
                const phase=t-.117*k+.286*i+(sign<0?.48:0);
                const lift=wave(phase);
                const recoil=wave(phase+.197);
                const drag=smooth((k+.61)/5);
                const flex=(.067+.225*speed)*(raised?1.15:1)*(.74+drag*.74);
                const cast=hi*(raised && sign>0?1:.25);
                const tilt=reach*(flex*recoil-.52*cast*(1-drag)) + (run?.27:moving?.11:0)*(1-drag);
                const yaw=sign*(flex*lift+.16*speed+.21*cast*wave(phase*2));
                const roll=sign*((raised?1.43:.79)*flex*lift+cast*(.513+.45*wave(phase*3)));
                p.orient(name,turn(tilt,yaw,roll));
            }
        }
        return ground(p);
    };
    return [
        take("trail_idle",3.08,32,t=>frame(t,"idle")),
        take("trail_walk",1.346,24,t=>frame(t,"walk")),
        take("trail_gallop",.774,24,t=>frame(t,"run")),
        take("greeting",1.961,36,t=>frame(t,"hello")),
    ];
}
