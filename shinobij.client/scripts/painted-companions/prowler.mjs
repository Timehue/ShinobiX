import { bind, curve, mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The mouth opens between the two lips. Air and fire start under the
// upper incisors. Neither the tongue nor the teeth slide with the ruff.
export function roar(s,pet,look) {
    const {eye:[z,y],scale:f}=pet.head;
    const tip=22+look.snout;
    const jaw="flow_jaw_C_0_0_0";
    s.joint(jaw,"head",z-28*f,y+27*f);
    const ring=(a,h,d,w)=>[z+(a-d)*f,y+h*f,z+(a+d)*f,y+h*f,w*f];
    const dye=key=>v=>s.wild(key,.51+.153*v.s,.23+.128*v.t/5);
    const segment=(name,bone,pts,key,sides=16)=>s.sweep(name,pts.map(row=>ring(...row)),bone,{
        sides,steps:3,map:dye(key),
    });
    segment("throat","head",[
        [-14,24,15,11],[-8,31,17,21],[-7,40,15,19],[-10,47,17,18],[-12,54,14,14],
    ],"soot");
    segment("upper jaw","head",[
        [tip-17,25,5,9],[tip-15,28,13,23],[tip-15,32,15,21],[tip-14,35,12,16],
    ],"soot",24);
    segment("jaw",jaw,[
        [-24,26,15,19],[-21,37,21,31],[-16,46,25,30],
        [-6,52,tip*.65+8,24],[tip*.111,55,tip*.78,22],
        [tip*.219,60,tip*.67,19],[tip*.35,64,tip*.459,14],[tip*.419,66,6,4],
    ],"vanilla",20);
    s.sweep("lip",[[tip*.023,43,tip*.472,16],[tip*.227,49,tip*.71,21],
        [tip*.357,53,tip*.59,19],[tip*.4,55,tip*.45,16]].map(row=>ring(...row)),jaw,{
        sides:20,steps:3,map:dye("soot"),
        shape(v){v.y-=f*6.2*v.s*v.s;},
    });
    s.sweep("tongue",[[tip*.19,40,4,7],[tip*.26,42,tip*.412,11],
        [tip*.44,46,tip*.37,13],[tip*.43,51,tip*.32,11]].map(row=>ring(...row)),jaw,{
        sides:20,steps:3,map:dye("ruby"),
        shape(v){v.y+=f*(3*v.s*v.s+.87*Math.exp(-Math.pow(v.d/f/2,2)));},
    });
    for(const sign of [-1,1]){
        const cushion=(h,back,front,w,d)=>[z+back*f,y+h*f,z+front*f,y+h*f,w*f,sign*d*f];
        s.sweep("muzzle",[cushion(13,0,tip*.48,6,14),cushion(17,-16,tip*.79,12,15),
            cushion(21,-27,tip*.98,17,15),cushion(26,-32,tip+3,18,15),
            cushion(30,-30,tip+2,17,14),cushion(33,-17,tip,13,13),cushion(35,8,tip-6,7,11)],
            "head",{sides:20,steps:3,distanceSteps:2,
                shape(v){v.y-=f*(3.15*Math.exp(-Math.pow(v.d/f/6,2))+5.6*Math.max(0,-v.c));},
                map:dye("vanilla")});
        s.sweep("jowl",[cushion(17,-44,-6,9,28),cushion(22,-47,4,11,29),
            cushion(28,-48,7,12,28),cushion(35,-42,6,11,25),cushion(42,-34,-1,10,22),
            cushion(48,-24,7,7,19),cushion(54,-16,12,4,15)],[[2,"head"],[5,jaw]],{
                sides:16,steps:3,map:dye("vanilla"),
            });
        const fang=(d,h,a,w)=>[z+(a-w)*f,y+h*f,z+(a+w)*f,y+h*f,w*f*.835,d*sign*f];
        s.sweep("sabre",[fang(15,27,tip-6,1.88),fang(16.5,30,tip-4.4,4.1),fang(16.5,33,tip-4.1,3.6),
            fang(16.1,39,tip-4.7,2.6),fang(15,43,tip-6.4,1.5),fang(14.2,look.hood?49:46,tip-10,.111)],
            "head",{sides:12,steps:3,map:dye("vanilla")});
        for(const d of [2.7,7.7]){
            s.sweep("incisor",[fang(d,31,tip-6,3.41),fang(d,34,tip-4.9,3.28),
                fang(d,36,tip-5,2.62),fang(d,37.2,tip-5.3,.79)],"head",{
                    sides:9,steps:2,map:dye("vanilla"),
                });
        }
        s.sweep("lower tooth",[fang(12,42,tip*.74,.12),fang(11.7,46,tip*.788,2.27),
            fang(11.5,51,tip*.745,3.13)],jaw,{sides:10,steps:3,map:dye("vanilla")});
    }
}

// The sphinx has a hooked keratin beak from the bridge to the free tip,
// with gold feathers starting above the outer edge of each orbit.
export function falconMask(s,pet){
    const {eye:[z,y],scale:f}=pet.head;
    const rows=[[5,-8,13,8],[12,-5,28,16],[18,-1,38,20],[24,2,45,20],
        [31,5,49,17],[37,9,50,14],[39,29,49,11],[44,39,49,8],[51,45,47,.12]];
    s.sweep("upper bill",rows.map(([h,a,b,w])=>[z+a*f,y+h*f,z+b*f,y+h*f,w*f]),
        "head",{sides:24,steps:3,distanceSteps:2,
            map:v=>s.wild("en face",(.514+.142*v.s),.554+.037*v.t)});
    for (const sign of [-1,1]){
        for(let i=0;i<3;i++){
            const arc=(t,r)=>[z-(18+(47+7*i)*t)*f,y+(-21+i*9-(26+9*i)*t*t-3*Math.sin(4*t))*f,
                r*f,.49*r*f,(32+(16+5*i)*Math.sin(t*1.86))*f*sign];
            s.sweep("brow lock",sweepPath([arc(0,4),arc(.24,9),arc(.57,9),arc(.86,5),arc(1,.13)]),"head",{
                sides:10,steps:3,map:v=>s.wild(i===1?"velvet":"sun crystal",.43+.34*v.s,.03+.23*v.t),
            });
        }
    }
}

function cowl(s,pet,look){
    const {eye:[z,y],scale:f}=pet.head;
    const color=look.hood===true?"indigo":look.hood;
    // A single open cowl surrounds the entire face. Carry the rim
    // behind the cheek, out over the brow and under the chin. The last
    // three rings turn back into the lining, leaving the mouth clear.
    const pattern=[
        [-111,6.984,7.016,.016],[-108,-28,36,28],[-97,-43,52,42],[-84,-56,61,49],
        [-64,-61,67,54],[-51,-59,69,55],[-43,-56,68,53],[-37,-56,65,56],
        [-30,-50,64,54],[-26,-45,60,53],[-23,-37,58,50],[-21,-32,54,49],
        [-20,-30,50,47],[-21,-29,47,44],[-26,-25,42,40],[-34,-24,39,37],
    ];
    s.sweep("hood",pattern.map(([a,top,bottom,w])=>[z+a*f,y+bottom*f,z+a*f,y+top*f,w*f*look.width]),
        "head",{sides:44,steps:3,distanceSteps:2,closedEdges:true,
            shape(v){
                const u=Math.min(1,v.t/11), c=v.c, front=Math.max(0,c);
                const wave=Math.sin(v.a*5+v.t*.82)*Math.min(1,v.t);
                v.z+=f*u*u*(39*front*front+8*c+3*v.s*v.s+1.85*wave);
                v.y+=f*(u*(6*front**7-2.1*v.s*v.s)+2.86*wave*Math.abs(v.s));
                v.d+=f*v.s*(2.1*Math.cos(v.t*1.99)*Math.min(1,v.t)+1.46*wave);
            },
            map:v=>s.wild(color,.046+.91*Math.acos(v.c)/Math.PI,.045+.91*v.t/15),
        });
}

function harness(s,frame,look,profile){
    // Cut the strap to this animal's rib cage. Place the sheath against
    // the outer fold so the hilt clears the back on a deep bow.
    const {hip:[hip],shoulder:[arm]}=frame;
    const waist=(hip+arm)/2;
    const room=look.surcoat?1.186:look.sash?1.065:1;
    const band=(t,k)=>{
        const [z,h,r,w]=curve(profile,t);
        // A folded sash fills the underside. Let the harness ride
        // over it, with both ends still tucked underneath the cloth.
        const lift=(look.vest||look.surcoat?0:Math.max(0,5.7-t))*.117;
        const outer=look.surcoat&&k>1?k+.038:k;
        return [z,h+r*room*(outer-lift),z,h-r*room*outer,w*room*outer];
    };
    const strap=v=>s.wild("cuirass",.48+.417*v.c,.052+.197*v.t);
    const skin=v=>bind([[hip,"pelvis"],[waist,"spine"],[arm,"chest"]],v.z);
    s.sweep("harness",[band(5.23,.95),band(5.281,1.086),band(5.59,1.111),
        band(5.929,1.081),band(5.953,.949)],skin,{sides:26,steps:3,map:strap});
    const [z,h,r,w]=curve(profile,5.59);
    const f=Math.min(1.057,.512+r*.0072);
    const tilt=look.cat?2.157:1.744;
    const point=(u,q)=>[z+r*tilt*(.305-u),h+r*(.751-2.467*u),
        q*f,q*.928*f,-w*room*1.104+(u-.3)*4];
    // Wrap the sheath to the belt at its actual crossing. The shorter
    // end stays above the belly and behind the reaching foreleg.
    const kit=[[0,.683,.155,10,"charcoal"],[0,.061,.012,11,"gold"],
        [.204,.389,.022,13,"cuirass"],[.347,.381,.009,13.3,"gold"],
        [.634,.709,.017,15,"gold"],[.694,1,.055,8,"cuirass"],[.966,1.012,.01,9,"gold"]];
    for (const [lo,hi,d,r,paint] of kit) {
        s.sweep("scabbard",sweepPath([point(lo,r*.74),point(lo+d,r),point(hi-d,r),point(hi,r*.8)]),
            "spine",{sides:12,steps:2,map:v=>s.wild(paint,.45+.426*v.s,.034+.28*v.t)});
    }
}

// Two rows of overlapping, individually hinged primaries on a broad
// arched wing. The manticore carries shorter crystal vanes at the neck.
function sunWings(s,frame,sting){
    const {shoulder:[a,b]}=frame;
    for (const [side,sign] of [["L",1],["R",-1]]){
        const arm="wing_upper."+side, fore="wing_mid."+side, tip="wing_tip."+side;
        s.joint(arm,"chest",a-18,b-43,43*sign);
        s.joint(fore,arm,a-(sting?7:104),b-(sting?67:94),(sting?73:142)*sign);
        s.joint(tip,fore,a-(sting?27:174),b-(sting?96:155),(sting?97:211)*sign);
        if(sting){
            // Work around the neck in the transverse plane. A side
            // projection here would flatten the central blades as the
            // camera comes around the flank.
            for(const [i,angle] of [-.844,-.326,.226,.801,1.301].entries()){
                const sin=Math.sin(angle),cos=Math.cos(angle);
                const length=[103,118,124,114,97][i];
                const point=(u,r)=>{
                    const sweep=31+u*length;
                    const z=a+69-(64+20*cos)*u*u+14*u*i;
                    const y=b-74+sin*sweep-17*u*u;
                    const x=sign*(24+cos*sweep);
                    return [z-.64*r,y,z+.64*r,y,r,x];
                };
                s.sweep("wing_arm",[point(0,10),point(.26,24),point(.51,30),point(.718,21),
                    point(.896,9),point(1,.16)],[[.46,"chest"],[1.42,arm],[3,fore],[5,tip]],{
                    sides:10,steps:2,
                    shape(v){
                        const offset=v.s*v.radius;
                        v.y+=offset*cos;
                        v.d=v.lateral-sign*offset*sin;
                        v.z-=.17*Math.abs(offset);
                    },
                    map:v=>s.wild("sun crystal",.495+.438*v.s,.068+.174*v.t),
                });
            }
            continue;
        }
        const limb=[[-21,-26,23,45],[-44,-53,29,61],[-76,-75,31,99],[-114,-99,26,142],
            [-161,-145,19,189],[-198,-183,6,224]];
        s.sweep("wing_arm",sweepPath(limb.map(([z,y,r,x])=>[a+z,b+y,r,.76*r,x*sign])),
            [[0,"chest"],[1,arm],[2.6,fore],[5,tip]],{sides:14,steps:3,
                map:v=>s.wild("tawny",.43+.42*v.c,.049+.176*v.t)});
        for(let layer=0;layer<2;layer++) for(let i=0;i<8;i++){
            const u=i/7;
            const reach=(layer?.61:1)*(179-63*u);
            const at=(t,r)=>{
                const z=a-43-71*u-reach*t;
                const y=b-39-65*u+(43-176*u)*(layer?.62:1)*t-38*t*t;
                const d=sign*(48+85*u+13*layer+(123-38*u)*t);
                return [z,y+r,z,y-r,.349*r,d];
            };
            const pts=[at(0,13),at(.25,29),at(.57,32),at(.89,16),at(1,.17)];
            s.sweep("primary",pts,v=>bind([[0,arm],[.34,fore],[.84,tip]],mix(.21*u,1-layer*.23,v.t/4)),{
                sides:8,steps:3,map:v=>s.wild(layer?"tawny":"honey",.49+.43*v.c,.032+.22*v.t),
            });
        }
    }
}

export function royalDress(s,pet,look,frame,profile){
    if(look.hood)cowl(s,pet,look);
    if(look.harness)harness(s,frame,look,profile);
    if(look.beak||look.sting)sunWings(s,frame,!!look.sting);
    if(!look.sting) return;
    const {eye:[az,ay],scale}=pet.head;
    for (const side of [-1,1]) {
        // Two short, swept gold spurs rise from the brow marks. Start
        // inside the skull to keep the roots closed during a head turn.
        const spur=(h,a,x,r)=>[az+scale*(a-r),ay+scale*h,az+scale*(a+r),ay+scale*h,
            r*.816*scale,side*x*scale];
        s.sweep("horn",[spur(-16,7,10,2),spur(-22,11,12.1,5.6),
            spur(-32,9,14.8,8.61),spur(-41,4,16.14,8.26),spur(-49,.6,16.77,6.02),
            spur(-58,-1,17.42,3.66),spur(-65,-5,18,.166)],"head",{
            sides:12,steps:3,map:v=>s.wild("sun crystal",.081+.861*Math.acos(v.c)/Math.PI,.943-.147*v.t),
        });
        const p=(t,r)=>[az-scale*(31-8*t),ay+scale*(29+101*t),r*scale,r*.76*scale,
            side*scale*(27-9*t)];
        s.sweep("plastron",sweepPath([p(0,9),p(.29,22),p(.53,26),p(.68,21),p(1,.29)]),
            [[0,"head"],[1.6,"neck"],[4,"chest"]],{sides:10,steps:2,
                map:v=>s.wild("sun crystal",.078+.84*Math.acos(v.c)/Math.PI,.101+.197*v.t)});
    }
    const {hip:[z,y]}=frame;
    const barb=(a,h,r)=>[z+a,y+h,r,.85*r];
    s.sweep("stinger",sweepPath([barb(-51,-181,8),barb(-38,-168,13),barb(-29,-149,14),
        barb(-26,-131,11),barb(-18,-111,6),barb(-8,-104,.167)]),"tail_3",
        {sides:14,steps:3,map:v=>s.wild("sun crystal",.47+.439*v.s,.059+.17*v.t)});
    for(const [a,h] of [[-84,-194],[-62,-190],[-45,-177]]){
        const scale=(u,r)=>barb(a+u,h+u*(a<-70?.09:a<-55?.38:.83),r);
        s.sweep("sting band",sweepPath([scale(-9,16),scale(-6,31.5),scale(4,29.5),scale(8,19)]),"tail_3",
            {sides:16,steps:3,map:v=>s.wild("sun crystal",.51+.38*v.c,.031+.29*v.t)});
    }
    for(let i=0;i<3;i++){
        const base=[[-78,-195,31],[-52,-187,29],[-36,-160,24]][i];
        const [a,h]=base;
        const at=(t,r)=>barb(a-33*(1-i*.38)*t,h-(64-i*12)*t,r);
        s.sweep("tail barb",sweepPath([at(0,11),at(.42,15),at(.88,6),at(1,.24)]),"tail_3",
            {sides:8,steps:2,map:v=>s.wild("sun crystal",.51+.38*v.c,.031+.29*v.t)});
    }
}
