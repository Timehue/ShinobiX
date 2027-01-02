import { haunch } from "./haunch.mjs";
import { dragonGorget } from "./dragon-forge.mjs";
import { bind, curve, mix, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { reefDress } from "./reef-dress.mjs";
import { reefFace } from "./reef-face.mjs";
import { antlers, seaTalons } from "./sea-crown.mjs";
import { strideLeg } from "./guardian.mjs";
import { spar } from "./wing-spar.mjs";

export function wyrmStudy(d){
    const pet=study(d);
    d.dragon=true;
    pet.origin=[d.center,d.ground];
    pet.back=d.back;
    pet.saddle=d.hem;
    const [a,b,x]=d.shoulder;
    pet.fore={x,joint:[a,b]};
    pet.charts={chest:[291,318],ruff:[306,289],skull:[431,247]};
    return pet;
}

// Locate both openings on the painted back. The short forequarters
// have their own spacing so the shoulder and thigh never share a ring.
function dragonBody(s,d,spine,look){
    const last=d.back.length-1;
    function at(z){
        const i=d.back.findIndex(([a])=>a>z);
        return i-1+(z-d.back[i-1][0])/(d.back[i][0]-d.back[i-1][0]);
    }
    const rear=at(d.hind[0]), front=at(d.shoulder[0]);
    const positions=[0,rear*.32,rear*.684,rear];
    for(let i=1;i<6;i++)positions.push(mix(rear,front,i/6));
    positions.push(front,mix(front,last,.353),mix(front,last,.72),last);
    const profile=positions.map(t=>{
        const [z,a,b,r]=curve(d.back,t);
        return [z,(a+b)/2,(b-a)/2,r];
    });
    function socket(limb,fore){
        const frame={hip:limb,thigh:limb[11]*(fore?1.378:1.282),fore,dragon:true,wingRoot:fore&&!!d.wings};
        return haunch(s,frame,profile,s.low?2:4,spine,24,false);
    }
    const hip=socket(d.hind,false), shoulder=d.fore&&socket(d.fore,true);
    const select=p=>shoulder&&p.t>6?shoulder:hip;
    const torso=s.sweep("torso",profile.map(([z,y,h,r])=>[z,y+h,z,y-h,r]),p=>select(p).weight(p),{
        sides:36,steps:4,distanceSteps:2,chart:"chest",
        opening:(i,j)=>hip.opening(i,j)||shoulder?.opening(i,j),
        shape:p=>select(p).flank(p),
        map:(p,light)=>s.wild(light?look.belly:look.skin,.026+.945*p.t/12,.047+.89*Math.acos(p.c)/Math.PI),
        blend:p=>smooth((-.612-p.c)/.344),
    });
    return {hip,shoulder,torso};
}

export function trunk(s,pet){
    const d=pet.design;
    const look=reefDress[d.id];
    const [a,b]=d.hind,[z,y]=d.shoulder;
    const [ex,ey,,,f]=d.brow;
    const mid=(z+a)*.5;
    s.joint("pelvis","root",a,b);
    s.joint("spine","pelvis",mid,(y+b)*.5);
    s.joint("chest","spine",z,y);
    s.joint("neck","chest",...d.collar.slice(0,2));
    s.joint("head","neck",ex-(d.massive?47:58)*f,ey+6*f);
    const torso=v=>bind([[a,"pelvis"],[mid,"spine"],[z,"chest"]],v.z);
    const body=!d.massive&&dragonBody(s,d,torso,look);
    if(!body)s.sweep("torso",d.back.map(([j,u,v,w])=>[j,v,j,u,w]),torso,{
        sides:34,steps:3,chart:"chest",
        map:(p,base)=>s.wild(base?look.belly:look.skin,.026+.945*p.t/(d.back.length-1),.047+.89*Math.acos(p.c)/Math.PI),
        blend:p=>smooth((-.612-p.c)/.344),
    });
    const neck=sweepPath(d.neck);
    const n=neck.length;
    const stops=[[.361,"chest"],[n*.531,"neck"],[n-1.564,"head"]];
    s.sweep("throat",neck,stops,{
        sides:36,steps:4,chart:"ruff",
        shape:p=>{
            const r=.041*Math.cos(p.a*3+Math.cos(6.129*p.t));
            p.z+=(p.z-p.cz)*r;
            p.y+=(p.y-p.cy)*r;
        },
        map:(p,breast)=>s.wild(breast?look.belly:look.skin,.057+.863*Math.acos(p.c)/Math.PI,.943-.886*p.t/(n-1)),
        blend:p=>smooth((-.466-p.c)/.356),
    });
    if (!d.massive) dragonScales(s, d, neck, stops);
    if (look.gorget) dragonGorget(s, look, neck, stops);
    return body||{skin:torso};
}

// Plates grow from the same curved surface and use the exact blend at
// their root and lip. A turn should never open a gap at the jaw or scarf.
function dragonScales(s, d, neck, stops) {
    const look=reefDress[d.id];
    const last = neck.length - 1;
    const plated = !!(s.low && d.wings && d.fore);
    const count = d.frost ? 19 : d.antler ? 21 : plated ? 12 : d.wings ? 15 : 17;
    const spacing = (last - 2.1) / count;
    const ring = (t, height) => {
        const [a, b, z, y, width] = curve(neck, t);
        const k = (1 - height) * .5;
        return [mix(a, z, k), mix(b, y, k), mix(z, a, k), mix(y, b, k), width * height, 0, t];
    };
    const attach = p => bind(stops, p.other[0]);
    function bend(p, offset, tuck) {
        const t = p.other[0] + offset;
        const height = p.radius / curve(neck, p.other[0])[4];
        const [a, b, z, y, w] = ring(t, height * (1 - tuck));
        p.z = mix(a, z, (p.c + 1) * .5);
        p.y = mix(b, y, (p.c + 1) * .5);
        p.d = w * p.s;
        p.other = [t];
    }
    // Each overlapping edge forms a thin chevron. The tips
    // disappear into the little flanking scales along both sides.
    for (let j = 0; j < count; j++) {
        const t = .37 + spacing * j;
        const arc = (d.wings ? 1.68 : d.frost ? 1.49 : 1.52) + .146 * Math.sin(j * .33);
        const row = (offset, height) => ring(t + offset * spacing, height);
        s.sweep("throat scale", [row(1.78,.922), row(1.18,1.032), row(.48,1.066),
            row(.12,1.078), row(-.05,1.052), row(-.14,.969)], attach, {
            arc, start: Math.PI - arc * .5, sides: 18, steps: 2,
            shape: p => {
                const edge = Math.abs(p.a - Math.PI) * 2 / arc;
                const bow = d.frost ? 1.28 : d.antler ? 1.13 : .96;
                bend(p, spacing * (bow * edge ** 1.55 - .42), .082 * edge ** 3);
            },
            map: p => s.wild(look.belly, .501 + .886 * (p.a - Math.PI) / arc, .088 + j % 5 * .117 + p.t * .071),
        });
    }
    // The outer rows follow the jaw line and pick up the animal's own
    // element. Stagger their bases so the edges interlock in profile.
    // Behind the wing root the last row is covered by the shoulder.
    // Keep the full spread on the neck of an armored drake. Broader
    // scales at distance leave room for its four joint guards.
    const columns = plated ? 2 : 3;
    const bands = plated ? 7 : d.antler ? 12 : 10;
    for (let j = 0; j < bands; j++) for (const side of [-1, 1]) for (let i = 0; i < columns; i++) {
        const t = .26 + (last - 2.02) * (j + (i % 2) * .48) / bands;
        const center = Math.PI + side * (.862 + i * .453);
        const half = .299;
        const rise = (last - 2.02) / bands;
        const row = (a, h) => ring(t + a * rise, h);
        const lane = (3 * j + i) % 4;
        s.sweep("cheek scale", [row(1.61,.918), row(.948,1.041), row(.36,1.088),
            row(.07,1.059), row(-.071,.966)], attach, {
            arc: half * 2, start: center - half, sides: 8, steps: 2,
            shape: p => {
                const edge = (p.a - center) / half;
                bend(p, rise * (.613 * edge * edge - side * .21 * edge), .089 * edge * edge);
            },
            map: p => s.wild(i===1&&d.antler?look.mane:look.skin, (.241 + lane + .47 * (p.a - center) / half + .32 * (j % 2)) / 5.91,
                (.921 + (2 * j + i) % 5 + .429 * p.t) / 7.82),
        });
    }
}

function spurs(s,d,sign){
    const [ex,ey,,,f]=d.brow;
    const look=reefDress[d.id];
    for(let j=0;j<2;j++){
        const ring=(t,r)=>{
            const bend=d.curl?Math.max(0,t-.47)**2*7.23:0;
            const z=-14-j*18-(139-27*j)*t+22*bend;
            const q=-12-j*12-((d.wings?84:d.frost?98:47)+11*j)*t-8*Math.cos(t*Math.PI*2)-29*bend;
            return [ex+f*z,ey+f*q,f*r,f*r*.674,f*sign*(21+j*12+t*(31+17*j))];
        };
        const rays=[ring(.024,6),ring(.169,15),ring(.353,19),ring(.493,18),ring(.73,13),
            ring(.849,9),ring(.942,4),ring(1,.08)];
        s.sweep("horn",sweepPath(rays),"head",{
            sides:d.frost?12:18,steps:d.frost?2:3,
            shape:p=>{p.y+=1.917*f*p.c*Math.sin(4.377*p.t+.628*p.a);},
            map:p=>s.wild(d.curl&&j===1?look.mane:look.crest,.44+.404*p.c,.93-.123*p.t),
        });
    }
}

function hackles(s,d,sign){
    const [ex,ey,,,f]=d.brow;
    const look=reefDress[d.id];
    // The first four are cheek fins. Nest them into the skull from
    // the temple down to the jaw, clear of the pupil and metal guard.
    for(let i=0;i<9;i++){
        const start=i<4?-11-i*4:-40-(i-4)*12;
        const reach=i<4?111-i*7:106+(i-4)*7;
        const up=i<4?(d.wings?46:51)-i*13:19-(i-4)*16;
        const row=(t,r)=>{
            const frost=d.frost?Math.max(0,1-i/9):0;
            const x=start-reach*t-34*frost*t;
            const y=(i<4?(d.wings&&d.fore?-6:-14)+i*14:(i-2)*8)-up*t-8*Math.sin(3.141*t)-frost*t*(67-7*i);
            const lane=i<4?33+t*(36+7*Math.cos(i)):26+t*(27+11*Math.sin(i));
            return [ex+f*x,ey+f*y,r*f*(1+.282*frost),r*f*.781,sign*f*lane];
        };
        s.sweep("crest",sweepPath([row(-.136,7),row(.073,13),row(.266,16),row(.53,13),row(.717,9),row(1,.06)]),
            i<5?"head":[[0,"head"],[3.434,"neck"]],{
                sides:14,steps:3,map:p=>s.wild(i<4?(d.wings&&d.fore&&i%2===0||d.frost||d.curl&&i%2?look.crest:look.skin):i%3===1?look.skin:i%3===0?look.crest:look.mane,
                    .5+.411*p.c,.92-.158*p.t),
                groom:d.antler?{count:91,style:(t,c,l)=>t>.7&&t<4.57?{along:1,across:.426*l,length:19*f,lift:.27}:null}:null,
            });
    }
    if(d.frost) {
        const whisker=[[59,37,3,7],[65,49,3.8,12],[68,62,3.7,17],
            [66,80,3.1,21],[57,99,2.67,25],[47,103,2.1,29],[43,92,.12,33]];
        s.sweep("whisker",sweepPath(whisker.map(([x,y,r,l])=>[ex+x*f,ey+y*f,r,r,sign*l*f])),
            "head",{sides:8,steps:3,map:p=>s.wild(look.skin,.257+.163*p.c,.087+.127*p.t)});
    }
    if(d.antler){
        const points=[[55,25,1.11,11],[54,32,1.964,22],[34,42,1.639,54],[-18,56,1.619,76],
            [-72,53,1.479,113],[-134,41,1.328,141],[-181,56,1.064,156],[-191,77,.912,151],[-166,81,.063,142]];
        s.sweep("whisker",sweepPath(points.map(([x,y,r,l])=>[ex+x*f,ey+f*y,2.704*r,2.704*r,l*f*sign])),
            "head",{sides:12,steps:4,map:p=>s.wild(look.belly,.23+.214*p.s,.348+.032*p.t)});
    }
}

// Spines grow from the same centreline as the tail. Their roots carry
// the exact pair of weights of the corresponding vertebra.
function tail(s,d){
    const look=reefDress[d.id];
    const n=d.plume.length;
    let parent="pelvis";
    const weights=[[0,parent]];
    for(let i=1;i<=3;i++){
        const key="tail_"+i;
        const t=Math.floor((i-1)*(n-1)*.343);
        s.joint(key,parent,...d.plume[t].slice(0,2));
        weights.push([t+.861,key]);
        parent=key;
    }
    s.sweep("tail",sweepPath(d.plume),weights,{
        sides:28,steps:4,split:d.antler?p=>p.t>=8:null,
        map:(p,plume)=>s.wild(plume?look.crest:look.skin,.05+.895*Math.acos(p.c)/Math.PI,
            .063+.877*(plume?(p.t-8)/(n-9):p.t/(n-1))),
        groom:d.antler?{count:1128,style:(t,c,l)=>t>n-4.714&&t<n-1.3?
            {along:1,across:.609*l,length:37,lift:.39}:null}:null,
    });
    const spike=(x,y,r,height,skin,sign=0,dorsal=false)=>{
        const root=r*.583;
        const ray=(t,a)=>[x-root*t-height*.531*t,y-r*(.57+.294*t)-height*t,
            root*a,root*a*.583,sign*(.341*r+t*height*.391)];
        const rows=[ray(-.147,.26),ray(.076,.761),ray(.34,.826),ray(.579,.576),ray(.807,.297),ray(1,.013)];
        if(dorsal){
            // The drawing locates the tips in silhouette. Seat each
            // root in the back, including the two swept-back rows.
            const i=d.back.findIndex(([z])=>z>x);
            const [a,u]=d.back[i-1], [b,v]=d.back[i];
            const surface=mix(u,v,(x-a)/(b-a));
            const sink=surface+.55*r-rows[0][1];
            for(const [k,t]of [1,.825,.574,.253,.065,0].entries()){
                rows[k][1]+=t*sink;
                rows[k][2]*=1+.221*t;
                rows[k][3]*=1+.173*t;
            }
        }
        s.sweep("spine",sweepPath(rows),()=>skin,{
            sides:12,steps:2,
            map:p=>s.wild(look.crest,.5+.427*p.c,.936-.172*p.t),
        });
    };
    for(let i=1;i<n-2;i++){
        const [x,y,r]=d.plume[i];
        if(d.antler&&i>=6)continue;
        const height=(d.frost?1.193:.759)*r;
        spike(x,y,r,height,bind(weights,i));
    }
    for(const [x,y,r,h] of d.spikes??[]){
        const skin=bind([[d.hind[0],"pelvis"],[(d.hind[0]+d.shoulder[0])*.5,"spine"],[d.shoulder[0],"chest"]],x);
        spike(x,y,r,h,skin,0,true);
        for(const sign of [-1,1])spike(x-19,y+13,r*.776,h*.684,skin,sign,true);
    }
}

export function wyrm(pet,low){
    const s=sculpt(pet,low),d=pet.design;
    const body=trunk(s,pet);
    reefFace(s,d);
    tail(s,d);
    for(const [side,sign] of [["L",1],["R",-1]]){
        strideLeg(s,d,false,side,sign,body);
        if(d.fore)strideLeg(s,d,true,side,sign,body);
        if(d.forearm)seaTalons(s,d,side,sign);
        if(d.wings)spar(s,d,side,sign);
        if(d.antler)antlers(s,d,sign);
        else spurs(s,d,sign);
        hackles(s,d,sign);
    }
    return s.finish();
}
