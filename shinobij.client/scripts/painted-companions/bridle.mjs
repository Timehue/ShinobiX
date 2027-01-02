import { clasp } from "./ironwork.mjs";
import { bind, curve } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

function stormWings(s,{shoulder:[z,y]}) {
    for (const [side,sign] of [["L",1],["R",-1]]){
        const arm="wing_upper."+side, fore="wing_mid."+side, tip="wing_tip."+side;
        const limb=[[-16,-25,25,42],[-30,-42,32,71],[-41,-96,37,111],
            [-49,-142,31,154],[-68,-177,24,206],[-93,-212,15,258],[-113,-242,2,293]];
        s.joint(arm,"chest",z-25,y-39,58*sign);
        s.joint(fore,arm,z-49,y-142,154*sign);
        s.joint(tip,fore,z-78,y-189,228*sign);
        const bones=[[0,"chest"],[1,arm],[3,fore],[5,tip]];
        s.sweep("wing_arm",sweepPath(limb.map(([a,h,r,x])=>[z+a,y+h,r,r*.84,x*sign])),bones,{
            sides:16,steps:3,distanceSteps:2,
            map:v=>s.wild("blue flight",.49+.44*v.c,.042+.143*v.t),
        });
        // Rows of coverts lie across the quills of the longer flight
        // feathers. The bases follow the elbow and the vanes fan out.
        for(let layer=0;layer<3;layer++) for(let i=0;i<10;i++){
            const u=(i+.29*layer)/9.62;
            const start=.79+3.29*u;
            const [a,h,,x]=curve(limb,start);
            const length=[1,.667,.397][layer]*(1.04+.05*Math.cos(7*i+layer));
            const radius=[1,.883,.821][layer];
            const blade=(t,r)=>{
                const stretch=t*length;
                const reach=(219+66*Math.sin(u*3.142)-126*u)*stretch;
                const arch=stretch*((198*u-132)+72*stretch*stretch);
                const d=sign*(x+19*layer+stretch*(29+189*u));
                return [z+a-reach,y+h-arch,1.33*r*radius,r*.497*radius,d];
            };
            const vane=[blade(-.03,8),blade(.19,26),blade(.4,32),blade(.66,24),blade(.86,13),blade(1,.17)];
            s.sweep("primary",sweepPath(vane),v=>bind(bones,start+v.t*length*.521),{
                sides:8,steps:3,distanceSteps:1,
                map:v=>s.wild(layer===2?"blue flight":i%4===1&&!layer?"ice fluff":layer?"azure guard":"tide mane",
                    .51+.437*v.c,.929-.174*v.t),
            });
        }
    }
}

function cuirass(s,look,{shoulder:[z,y],chest:r}){
    const glass=look.glass, peg=look.pegasus;
    const outer=glass?"steel":peg?"sky crystal":"gilt cloud";
    const surface=glass?"moonstone":peg?"ice fluff":"gold";
    const rows=(a,h,w,d)=>[z+(a-d)*r,y+h*r,z+(a+d)*r,y+h*r,w*r];
    const plate=[rows(.91,-.96,.116,.056),rows(.932,-.765,.417,.129),
        rows(.941,-.54,.806,.213),rows(.945,-.264,.793,.28),rows(.912,-.017,.651,.314),
        rows(.864,.29,.432,.271),rows(.777,.579,.167,.248),rows(.661,.796,.026,.066)];
    if(!peg) s.sweep("breastplate",plate,"chest",{
        sides:32,steps:3,distanceSteps:2,
        shape(v){
            const center=Math.abs(v.s);
            v.y-=r*.367*center;
            v.z-=r*.163*center*center;
        },
        map:v=>s.wild(outer,.5+.459*v.s,.042+.121*v.t),
    });
    for(const sign of [-1,1]) {
        // A high open collar frames the bib. The outermost feather
        // points back around the front of the shoulder, below the mane.
        for(let j=0;j<(peg?1:4);j++){
            const arc=(t,k)=>{
                const u=j/3;
                const h=-.018-.497*u-.731*t-.153*t*t;
                const a=1.218-.16*u-(.862+.726*u)*t;
                const d=.028+.47*u+1.078*t-.129*t*t-.156*t*u;
                return [z+r*a,y+r*h,k*r,k*r*.592,sign*r*d];
            };
            const path=sweepPath([arc(0,.076),arc(.29,.184),arc(.6,.175),arc(.85,.09),arc(1,.009)]);
            s.sweep("collar",path,"chest",{
                sides:12,steps:3,distanceSteps:1,
                map:v=>s.wild(glass&&j?"snow lock":surface,.493+.406*v.c,.906-.204*v.t),
            });
        }
        if(peg)continue;
        const leaf=(t,w)=>[z+r*(1.246-.316*t),y-r*(.12+.526*t),r*w*(glass?1.35:1),r*w*.82,
            sign*r*(.098+.813*t)];
        s.sweep("inset",sweepPath([leaf(0,.02),leaf(.252,.161),leaf(.54,.203),
            leaf(.815,.164),leaf(1,.014)]),"chest",{sides:14,steps:3,
            map:v=>s.wild(glass?"sky crystal":"gold",.451+.369*v.c,.936-.216*v.t)});
    }
    const gem=peg?[[1.079,-.326,.05,.079],[1.079,-.19,.079,.1],[1.053,.06,.058,.12],
        [1.005,.39,.026,.084],[.916,.543,.011,.036]]:
        [[1.183,-.522,.032,.049],[1.199,-.166,.254,.119],[1.198,-.081,.269,.124],
            [1.129,.127,.178,.146],[1.024,.442,.008,.062]];
    s.sweep("diamond",gem.map(v=>rows(...v)),"chest",{
        sides:8,steps:1,map:v=>s.wild(glass?"moonstone":surface,.5+.471*v.s,.058+.212*v.t),
    });
}

function chain(s,look,frame,profile) {
    const {hip:[hip],shoulder:[arm]}=frame;
    const spine=[[hip,"pelvis"],[(hip+arm)*.5,"spine"],[arm,"chest"]];
    const glass=look.glass;
    for(const sign of [-1,1]){
        const hook=(t,w)=>{
            const [a,h,r,d]=curve(profile,t);
            const lift=.465+.162*Math.cos(t*2.09);
            return [a,h-r*lift,w,w*.891,sign*(d*Math.sqrt(1-lift*lift)+4)];
        };
        const metals=glass?["steel","quicksilver"]:["gold","gilt cloud"];
        const cord=Array.from({length:22},(_,i)=>hook(2.234+i*.274,3.61));
        s.sweep("chain",sweepPath(cord),v=>bind(spine,v.z),{
            sides:8,steps:1,map:v=>s.wild(metals[0],.531+.397*v.c,.047+.042*v.t),
        });
        for(let k=1;k<cord.length;k+=s.low?6:2){
            const [z,y,,,d]=cord[k];
            const bead=(t,r)=>[z+t,y,r,r,d];
            s.sweep("filigree",sweepPath([bead(-6,1),bead(-3,4.6),bead(2,4.6),bead(6,1)]),
                ()=>bind(spine,z),{sides:6,steps:1,map:v=>s.wild(metals[1],.5+.379*v.c,.06+.281*v.t)});
        }
        // The outer strands used to depend on touching a rosette that
        // only exists on the portrait mesh. Thread all three through the
        // same metal link and let the fringe spread below the eyelet.
        const [z,y,,,d]=cord[13];
        const anchor=bind(spine,z);
        for(let k=-1;k<=1;k++){
            const stroke=(t,r)=>[z+k*(2+24*t)-t*t*31,y+84*t,r,r*.65,d+sign*(1+39*t)];
            const tassel=sweepPath([stroke(0,2),stroke(.16,6),stroke(.66,8),stroke(.959,10),stroke(1,1)]);
            s.sweep("silk",tassel,()=>anchor,{sides:10,steps:2,
                map:v=>s.wild(glass?"teal":"iris",.47+.406*v.c,.061+.206*v.t)});
        }
        if(s.low)continue;
        for(let k=0;k<6;k++){
            const angle=k*Math.PI/3;
            const petal=(t,r)=>[z+23*t*Math.sin(angle),y+23*t*Math.cos(angle),r,r*.846,d+sign*(3+6*t)];
            const ring=sweepPath([petal(0,5),petal(.33,9),petal(.8,7),petal(1,.2)]);
            s.sweep("rosette",ring,()=>anchor,{sides:8,steps:1,
                map:v=>s.wild(metals[0],.49+.378*v.c,.924-.263*v.t)});
        }
    }
}

// A fan of narrow metal rays rests above the stag's white eyes.
// Follow the slope of the forehead back to the antler pedicles.
export function sunburst(s,pet,kit) {
    const {eye:[z,y],scale:f}=pet.head;
    for(let i=-2;i<=2;i++){
        const side=Math.abs(i),spread=i*.5;
        const vane=(t,r)=>{
            const h=-15-(44-side*7)*t;
            const d=spread*(9+29*t+3*Math.sin(4*t));
            const a=14-22*t-23*t*t-.009*d*d;
            return [z+a*f,y+h*f,r*f,r*f*.808,d*f];
        };
        s.sweep("sunburst",sweepPath([vane(0,4),vane(.361,8.9),vane(.663,6.64),
            vane(.918,2.66),vane(1,.23)]),"head",{
            sides:14,steps:3,
            split:(v,u)=>v.s+u.s>1.27||v.s+u.s< -1.25,
            map:(v,rim)=>s.wild(rim?kit.trim:side%2?kit.greave:kit.plates[0],.49+.46*v.s,.049+.221*v.t),
        });
    }
    clasp(s,"head",[z+13*f,y-16*f,0],11.9*f,kit.diadem,kit.trim,[0,-.563,1],.913,"sunstone");
}

export function bridle(s,look,frame,profile,kit){
    if(look.pegasus)stormWings(s,frame);
    if(look.pegasus||look.glass||look.gilt)cuirass(s,look,frame);
    if(look.glass||look.gilt)chain(s,look,frame,profile);
    if(kit?.jewel) {
        const {shoulder:[z,y],chest:r}=frame;
        const center=[z+r*(look.pegasus?1.16:1.322),y-.13*r,0];
        clasp(s,"chest",center,r*(look.gilt?.197:.256),kit.jewel,kit.trim,[0,.208,1],look.glass?.79:1,"pendant");
    }
}
