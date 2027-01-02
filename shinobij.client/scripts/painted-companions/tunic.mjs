import { bind, clamp, curve, mix, smooth } from "./sculpt.mjs";
import { bow, cloth } from "./companion-silk.mjs";
import { sweepPath } from "./trail.mjs";

// Measure against the same ribs used to skin the animal. Bending the
// outline in cross-section (rather than translating a cylinder) keeps
// the pointed corners over the flank when the animal reaches forward.
export function armhole(v,frame){
    const {chest,shoulder:[z,h]}=frame;
    const u=(v.z-z+.11*chest)/(.968*chest);
    const w=(v.y-h-.145*chest)/(1.19*chest);
    return smooth(1.15-u*u-w*w);
}

// A short neck leaves a little more of the chest above the forelegs.
export const highNeck = look => look.boar||look.young||look.barrel||look.quills||look.frame==="scurry";

export function tunic(s,look,profile,spine,frame,kit){
    const key=look.surcoat, color=look.sash??key;
    const hood=!!look.hood, mantle=look.roar&&!hood;
    const skin=v=>bind(spine,v.z);
    const fitted=look.roar;
    const start=fitted?4.721:hood?(look.frame==="brook"?4.48:4):4.63;
    const ring=(t,k)=>{
        const [z,h,r,w]=curve(profile,t);
        return [z,h+r*k,z,h-r*k,w*k];
    };
    const cut=([t,k])=>ring(t,k);
    const deep=highNeck(look);
    const rows=[[start,.963],[start+.025,1.103],[start+.078,1.166],[start+.194,1.128],
        [5.083,1.108],[5.52,1.082],[5.92,1.131],[6.35,1.154],[6.83,1.108],
        [7.37,1.154],[8.13,1.148],[8.9,1.14],[9.58,1.134],
        deep?[10.95,1.187]:[10.14,1.106],deep?[11.62,.989]:[10.34,.953]].map(cut);
    // A very short barrel leaves little room between the hem and
    // the sash. Keep the underside of the coat from folding under it.
    const ease=look.quills?Math.min(.36,.67*(curve(profile,5.19)[0]-rows[0][0])/rows[0][4]):.39;
    // Curve the opening over the haunch. The tiger's rolled hem and
    // the coat beneath use one cut when the back rounds in a sprint.
    const flare=v=>fitted?.398*v.c-.449*v.s*v.s:1.21*v.s*v.s-.45-.14*v.s+.273*v.c;
    if(hood){
        const edge=fitted?[[start+.01,1.045],[start+.015,1.203],[start+.085,1.227],
            [start+.158,1.196],[start+.193,1.059]]:[[start+.01,.996],[start+.008,1.163],
            [start+.054,1.197],[start+.104,1.191],[start+.141,1.08]];
        s.sweep("coat hem",edge.map(cut),skin,{
            sides:fitted?32:30,steps:2,
            map:kit?.piping?v=>s.wild(kit.piping,.06+.89*Math.acos(v.c)/Math.PI,.04+.23*v.t):cloth(s,key,4),
            shape(v){
                v.z-=flare(v)*.39*v.radius;
                const tuck=fitted?.031*Math.cos(6*v.a+.8*v.s+1.294):.047*Math.cos(6*v.a+.8*v.s+.63*v.t);
                v.y-=v.c*tuck*v.radius;
                v.d*=1+tuck;
            },
        });
    }
    s.sweep("surcoat",rows,skin,{
        sides:32,steps:3,distanceSteps:1,
        map:v=>s.wild(key,.041+.918*v.t/14,.05+.89*Math.acos(v.c)/Math.PI),
        shape(v){
            const hem=1-smooth((v.t-2)/3);
            const front=smooth((v.t-6)/7);
            const fishtail=flare(v);
            const shift=hem*fishtail*ease+front*(.189*v.c-.126*v.s**2);
            v.z-=shift*v.radius;
            const gather=fitted?.031*Math.cos(6*v.a+.8*v.s+1.294)*hem:.038*Math.cos(6*v.a+.8*v.s+1.014*v.t)*hem;
            const pleat=.054*Math.cos(5*v.a+.45*v.t)*smooth((v.t-1.7)/2)*(1-smooth((v.t-4)/2));
            const dart=.038*Math.cos(3.81*v.t+2.6*v.c+.56*v.s)*smooth((v.t-4)/3);
            v.y-=v.c*(gather+dart+pleat)*v.radius;
            v.d*=1+gather+dart+pleat-.184*armhole(v,frame);
        },
    });
    // A raised turn-back crosses under the arm holes. Gather one edge
    // against the waist, then roll it toward the shoulder on the far side.
    const edge=[[5.77,1.062],[5.799,1.151],[5.83,1.204],[5.976,1.166],[6.09,1.2],
        [6.226,1.144],[6.251,1.067]];
    s.sweep("lapel",edge.map(cut),skin,{
        sides:32,steps:2,map:cloth(s,key,edge.length-1),
        shape(v){
            const across=clamp(.55-.33*v.c-.245*v.s+.064*Math.sin(v.t*1.56));
            const amount=across*(.866+.115*v.s*v.s);
            const t=curve(edge,v.t)[0];
            const [z,h,r,w]=curve(profile,t+amount);
            const k=curve(edge,v.t)[1];
            v.z=z;v.y=h-r*k*v.c;v.d=w*k*v.s*(1-.184*armhole(v,frame));
        },
    });
    const belt=[[5.11,.989],[5.15,1.19],[5.27,1.225],[5.45,1.173],
        [5.562,1.23],[5.81,1.207],[5.869,1.146],[5.91,1.001]];
    s.sweep("sash",belt.map(cut),skin,{
        sides:28,steps:3,map:cloth(s,color,7),
        shape(v){
            const f=v.t/7;
            v.z+=v.radius*(.086*v.c+.16*v.s*(f-.58)+.057*Math.sin(2*v.a+f*5.17));
        },
    });
    const [z,h,r,w]=curve(profile,5.54);
    if(!look.scarf&&!mantle)turnDown(s,key,frame,look);
    if(look.harness||look.blade)return;
    if(hood&&look.cat){
        const face=(x,q)=>[z-q,h-.29*r,z+q,h-.29*r,q*1.286,x*w];
        s.sweep("sash clasp",[face(-1.41,.12),face(-1.374,7.5),face(-1.291,10.8),
            face(-1.176,11.7),face(-1.012,8)],"spine",{
            sides:18,steps:3,
            shape(v){
                // Turn the oval upright on the lateral face of the sash.
                v.y=h-.29*r+v.d-v.lateral;v.d=v.lateral-.24*(v.y-h+.29*r);
            },
            map:v=>s.wild("steel",.452+.392*v.c,.483+.39*v.s),
        });
    }else if(deep||look.frame==="runner"){
        waistTie(s,color,z,h,r,w,look.quills);
    }else if(!hood||look.tucked){
        // Lead the tails out of the knot above the flank, away from
        // moving thighs. Both ends receive independent silk weights.
        const anchor=mantle?[z,h-1.148*r,-.24*w]:[z,h-.39*r,-w*1.095];
        bow(s,"spine",anchor,r*(mantle?.022:.0235),[color,color],mantle?79:63,mantle?-21:12,-1,12);
    }
}

// Short sashes on the smaller outfits sit on the hip. Tie the two
// ends at different lengths below the waistband, clear of the brush.
function waistTie(s,color,z,h,r,w,quills){
    const a=h+(quills?.12:-.241)*r, d=-1.19*w;
    const row=(p,k)=>[z-k*r,a+p*r,z+k*r,a+p*r,k*w,d];
    s.sweep("silk knot",[row(-.168,.059),row(-.119,.152),row(-.074,.174),
        row(.031,.151),row(.122,.141),row(.159,.073)],"spine",{
        sides:14,steps:2,map:cloth(s,color,5),
        shape(v){v.y+=.53*(v.z-z);v.d+=.017*w*v.c;},
    });
    for(const near of [true,false]){
        const length=(quills?.56:1)*(near?.94:.72);
        const slope=near?-.34:.22;
        const fold=(u,k)=>{
            const wave=Math.sin(u*Math.PI);
            const y=a+length*u*r;
            const axis=z+length*r*u*(slope-.22*u)+.051*wave*r;
            const x=d-w*((near?.32:.14)*u+.128*wave);
            const slant=slope-.39*u;
            return [axis-k*r,y+slant*k*r,axis+k*r,y-slant*k*r,.046*w,x];
        };
        const path=[fold(0,.051),fold(.16,.106),fold(.44,.143),fold(.7,.136),
            fold(.924,.117),fold(.976,.116),fold(1,.081)];
        s.sweep("silk",path,"spine",{
            sides:10,steps:2,map:cloth(s,color,6),
            shape(v){
                const curl=Math.sin(v.t*1.19+v.c);
                v.d+=w*.053*curl*(1-v.c*v.c);
                v.y+=r*clamp(v.t-5)*(.046*v.c+(near?.07:-.05)*Math.abs(v.c));
            },
        });
    }
}

// A rolled edge to meet either a high hood or a bare throat. The V opens
// under the chin so the bib stays visible between the lapels.
function turnDown(s,color,frame,look){
    const {shoulder:[z,h],neck,eye:[a,y]}=frame;
    const center=z+.41*(a-46*look.scale-z);
    const height=h-(h-y)*.388;
    const r=neck*(look.hood?1.35:1.32);
    const roll=(q,w)=>[center-w*r,height+q*r,center+w*r,height+q*r,w*r];
    s.sweep("collar",[roll(-.2,.897),roll(-.217,1.051),roll(-.14,1.095),
        roll(-.038,1.061),roll(.017,1.12),roll(.086,1.14),roll(.147,1.084),roll(.212,.97)],
        [[0,"neck"],[7,"chest"]],{
            sides:32,steps:3,map:cloth(s,color,7),
            shape(v){
                const dip=Math.max(0,v.c)**5, back=Math.max(0,-v.c);
                const drop=.521*v.c+.323*dip+.079*v.s;
                if(look.hood){
                    v.z-=r*.144*Math.max(0,v.c);
                    v.y+=r*(.025+.247*dip);
                }else v.y+=r*.073;
                v.y+=r*(drop+.036*Math.sin(v.a*4+v.t*.82));
                v.z-=r*(.214+.268*v.t/7)*back;
                v.d*=1+.118*v.s*v.s;
            },
        });
}

// The cuff follows the actual upper limb through a stride. Stop above
// the elbow so that folding the leg cannot trap the paw inside a sleeve.
export function shortSleeve(s,look,limb,skin){
    const long=look.tucked||look.hood==="marine";
    const stop=look.boar?2.345:long?4.192:3.214;
    const seams=[[0,1.012],[.179,1.108],[.43,1.157],[.71,1.124],[.803,1.184],
        [.837,1.113],[.872,1.154],[.916,1.19],[.977,1.179],[1,1.121],[1.006,.964]];
    const rows=seams.map(([u,k])=>{
        const [a,y,b,h,w,d]=curve(limb,u*stop);
        const extra=(b-a)*.5*(k-1);
        // A little more ease at the shoulder lets the cuff round
        // over the rib cage before it turns under.
        const ease=.217*smooth(4*u)*smooth(9*(1.015-u));
        return [a-extra,y,b+extra,h,(k+ease)*w,d];
    });
    const seam=v=>curve(seams,v.t)[0]*stop;
    s.sweep("sleeve",rows,v=>bind(skin,seam(v)),{
        sides:22,steps:2,map:cloth(s,look.surcoat,seams.length-1),
        shape(v){
            const u=seam(v)/stop;
            v.y+=u*v.radius*(.129*v.c+.073*Math.sin(2*v.a));
            v.z+=u*v.c*v.radius*.053*Math.sin(4*v.a+u*5.4);
        },
    });
}

// Both straps wind from the belt over the rib cage. Work in angular
// coordinates on each rib so that even a plump animal can twist freely.
export function crossSash(s,look,profile,spine){
    const stations=[5.32,5.47,5.82,6.26,6.71,7.12,7.5,7.86,8.31,8.46];
    for(const side of [-1,1])for(const direction of [-1,1]){
        const lower=direction>0;
        const row=t=>{
            const u=(t-5.32)/3.14;
            const [z,h,r,w]=curve(profile,lower?5.32+2.16*u:t);
            const angle=lower?mix(-.894,1.625,u):mix(.594,-1.082,u);
            const y=h+r*Math.sin(angle);
            return [z,y+12,z,y-12,3,side*w*Math.cos(angle),angle,r,w,h];
        };
        s.sweep("cross strap",stations.map(row),v=>bind(spine,v.z),{
            sides:12,steps:3,distanceSteps:2,map:cloth(s,look.sash,stations.length-1),
            shape(v){
                const [a,r,w,h]=v.other;
                const overlap=lower?.098:0;
                const seat=smooth(v.t/2)*smooth((8.71-v.t)/2.25);
                const radius=.891+(.201+overlap)*seat+.054*v.s+.017*Math.cos(v.c*6+.61*v.t);
                const angle=a+v.c*(.167+.044*seat);
                if(lower)v.z-=9*v.c*smooth((v.t-2)/3);
                v.y=h+r*radius*Math.sin(angle);
                v.d=side*w*radius*Math.cos(angle);
            },
        });
    }
    const sword=look.crossed==="sword";
    const [z,h,r,w]=curve(profile,5.58);
    const roll=(name,key,rows)=>{
        const width=sword?.167:.209;
        const path=rows.map(([t,k])=>[z+r*(.113-(sword?1.272:1.244)*t),h+r*(.686-(sword?2.653:2.028)*t),
            width*k*r,width*k*r,-w*(1.116+.177*t-.227*t*t)]);
        s.sweep(name,sweepPath(path),"spine",{
            sides:16,steps:2,map:v=>s.wild(key,.088+.805*Math.acos(v.c)/Math.PI,.073+.85*v.t/(rows.length-1)),
        });
    };
    if(sword){
        roll("scabbard","charcoal",[[0,.439],[.024,.96],[.092,.99],[.351,1],[.626,.992],[.667,1.08]]);
        roll("guard","gold",[[.631,1],[.65,1.616],[.676,1.647],[.691,1.071]]);
        roll("grip","blue fold",[[.67,.708],[.689,.861],[.93,.789],[.976,.828]]);
        roll("pommel","gold",[[.943,.764],[.962,.9],[.991,.896],[1,.59]]);
        roll("belt loop","cobalt",[[.222,.987],[.24,1.174],[.336,1.176],[.352,.98]]);
        return;
    }
    roll("scroll case","leather trim",[[0,.38],[.013,.85],[.04,1],[.21,.973],[.52,1],
        [.76,1],[.96,1],[.987,.94],[1,.82]]);
    for(const t of [.053,.69,.94]){
        roll("scroll binding","espresso",[[t-.024,.991],[t-.017,1.1],[t+.016,1.1],[t+.024,.978]]);
    }
    roll("belt loop","marine",[[.231,.984],[.25,1.12],[.375,1.134],[.385,.994]]);
    roll("scroll lid","maple",[[.949,.989],[.98,1.11],[1,1.09],[1.024,.94],[1.03,.31]]);
}
