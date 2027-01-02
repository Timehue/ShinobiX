import { bow, cloth, guard } from "./companion-silk.mjs";
import { summitDress } from "./summit-dress.mjs";
import { bind, smooth } from "./sculpt.mjs";
import { clasp } from "./ironwork.mjs";

// Both knots sit behind the ear plane. Follow-through is confined to the
// trailing fabric. The metal fitting and the eye opening follow the head.
export function crestBand(s,d){
    const [z,y,r]=d.crown;
    const look=summitDress[d.id];
    const row=(h,w)=>[z-(.092+w)*r,y+h*r,z+(w-.09)*r,y+h*r,w*r];
    const fabric=cloth(s,look.band,9);
    s.sweep("headband",[row(-.791,.899),row(-.743,1.014),row(-.69,1.079),
        row(-.602,1.098),row(-.467,1.105),row(-.437,1.094),row(-.411,1.106),
        row(-.29,1.116),row(-.239,1.084),row(-.233,.963)],"head",{
        sides:58,steps:3,distanceSteps:2,
        shape:p=>{
            const fold=.035*Math.sin(p.t*1.33+.674*p.a);
            const tip=smooth((p.c-.5)*2);
            p.y+=r*(.049*p.s+fold+tip*(d.treant?.187:.071)*p.t/9);
            p.z+=r*tip*(.036+.048*p.t/9);
            if(d.treant)p.z-=r*(.101*smooth(-p.c)+.124*Math.abs(p.s)**2);
            if(d.stone){
                const fit=.014+.046*p.s*p.s;
                p.d+=r*p.s*fit;
                p.y-=r*(.023*p.s+.034*tip);
                p.z+=r*p.c*(fit+.052*p.s*p.s);
            }
        },
        split:d.stone?p=>p.t<2||p.t>=8:null,
        map:(p,rim)=>rim?s.wild("navy hem",.044+.917*Math.acos(p.c)/Math.PI,p.t/9):fabric(p),
    });
    if(look.plate)guard(s,z+.639*r,y+.157*r,.0226*r,.126,look.emblem,3.951);
    if(d.stone)bow(s,"head",[z-1.158*r,y-.447*r,-.167*r],.0207*r,[look.band,look.band],122,4,-1);
}

export function highWrap(s,d){
    const [z,y,r]=d.crown;
    const row=(h,w,k=0)=>[z-(w+.064)*r,y+r*h,z+r*(w+k),y+r*h,r*w];
    // Separate ridges follow the bridge and fold back under the chin.
    // Station five is the launch point for breath techniques.
    s.sweep("face wrap",[
        row(.267,.932,.013),row(.254,1.002,.015),row(.287,1.041,.047),
        row(.355,1.076,.064),row(.395,1.046,.073),row(.468,1.09,.084),
        row(.532,1.078,.063),row(.641,1.047,.032),row(.738,.993,.038),
        row(.847,.917,.029),row(.989,.834,.111),row(1.131,.658,.157),
    ],"head",{
        sides:46,steps:3,distanceSteps:2,
        shape(v){
            const bridge=Math.pow(Math.max(0,v.c),12);
            const u=v.t/11;
            v.y+=r*(.046*v.s-.115*bridge*(1-u)*.82-.102*(1-v.c)+.12*u*v.c);
            v.z+=r*(.019*Math.sin(1.32*v.t+2.63*v.s)+.021*bridge*(1-u));
        },
        map:p=>s.wild("blue weave",.061+.88*Math.acos(p.c)/Math.PI,.032+.083*p.t),
    });
}

// Pin the scarf through the gathered fold, on the shoulder opposite
// the throwing arm. Both short ends start inside the same neck fold.
function sunPin(s,z,y,r,bones) {
    const seat=5.3;
    const tie=()=>bind(bones,seat);
    const knot=[z+1.035*r,y+1.102*r,-.887*r];
    for(const i of [-1,1]){
        const tab=(t,w)=>{
            const depth=knot[0]+r*(-.134+.061*Math.sin(t*5.37)+.091*i*t-.287*t*t);
            const h=knot[1]+r*t*(i<0?.574:.721);
            const x=knot[2]+r*(-.089*t+.097+.21*t*i+.063*Math.sin(t*5.72)*i);
            return [depth-.052*r,h,depth+.071*r,h,w*r,x,t];
        };
        const strip=[tab(-.081,.046),tab(.042,.127),tab(.184,.143),tab(.493,.163),
            tab(.699,.153),tab(.838,.137),tab(.92,.132),tab(.977,.134),tab(1,.123)];
        s.sweep("scarf end",strip,p=>bind(bones,seat+3.63*p.other[0]),{
            sides:14,steps:2,
            shape(p){
                p.y+=r*p.other[0]*(.067*p.s-.055*Math.cos(2*p.a));
                p.z+=r*(.091*p.s+.016*Math.sin(p.a*3+.54*p.t));
            },
            split:p=>p.t>=5&&p.t<6,
            map:(p,seam)=>s.wild(seam?"gilt":"scarlet hem",.5+.432*p.s,.07+.107*p.t),
        });
    }
    clasp(s,tie,knot,.223*r,"sun coin","gilt",[-.665,-.14,.75],1,"sun pin");
}

export function summitScarf(s,d) {
    const [z,y,r]=d.crown;
    const look=summitDress[d.id];
    const row=(h,w)=>[z-(w+.265)*r,y+r*h,z+r*(w-.213),y+r*h,r*w];
    const front=v=>Math.pow(Math.max(0,v.c),4);
    const bones=[[0,"head"],[3,"neck"],[9,"chest"]];
    const silk=cloth(s,look.scarf,11);
    s.sweep("scarf",[row(.418,.674),row(.49,.976),row(.532,1.149),
        row(.58,1.184),row(.63,1.191),row(.711,1.147),row(.774,1.141),
        row(.83,1.177),row(.917,1.174),row(1,1.103),row(1.046,.932),row(1.102,.711)],
        bones,{sides:52,steps:3,distanceSteps:2,
        shape:p=>{
            const t=p.t/11;
            p.y+=r*(.261*p.c+.337*front(p)*t-.106*p.s+.095*t*Math.cos(p.a*4)+.132);
            p.z+=r*(.167*smooth(p.c)*Math.sin(Math.PI*t)+.12*t);
            if(d.stone){
                const fold=Math.sin(Math.PI*t)*p.s*p.s;
                const gather=Math.exp(-(((p.s+.652)/.194)**2))*smooth(2*p.c);
                const roll=.049*Math.sin(1.314*p.t+.819*p.s+2.18*p.c);
                p.d+=r*p.s*(.161*fold+roll-.056*gather);
                const back=smooth(-p.c);
                p.z+=r*(.195*fold+roll*p.c+.083*fold*p.c+.098*front(p)*t-.584*back);
                p.y+=r*(.639*t-.134)*back;
                p.y+=r*((.5-t)*.423*gather-.064*Math.sin(2*p.a+1.82*t)+.059*p.s);
            }
        },
        split:d.stone?p=>p.t>=9||p.t<1:null,
        map:(p,seam)=>seam?s.wild("scarlet hem",.041+.918*Math.acos(p.c)/Math.PI,.051+.08*p.t):silk(p),
    });
    if(d.stone)sunPin(s,z,y,r,bones);
    if(!d.treant)return;
    const band=(h,w)=>[386-w,h,386+w,h,w*1.19];
    s.sweep("sash",[band(424,53),band(428,77),band(436,81),band(447,78),
        band(461,93),band(471,92),band(474,69)],[[0,"spine"],[6,"pelvis"]],{
        sides:32,steps:3,
        shape:v=>{v.y+=v.s*11+6.3*Math.cos(v.a*3+.777*v.t);},
        map:cloth(s,look.band,6),
    });
    // Three staggered cloth ends descend over the hip plates. Keep
    // the sides open where the knees lift on a gallop.
    for(const i of [-1,0,1]) {
        const flap=(t,w)=>{
            const height=451+t*(i===0?145:i<0?114:95);
            const arc=419+42*Math.sin(2.45*t)+41*t-14*i*i;
            return [arc-9,height,arc+14,height,w,i*54+t*39];
        };
        s.sweep("silk",[flap(0,22),flap(.183,42),flap(.444,39),flap(.614,37),
            flap(.85,24),flap(1,2)],"pelvis",{
            sides:12,steps:3,
            shape:v=>{v.y-=v.s*15;v.z+=5.974*Math.sin(2*v.a+.894*v.t);},
            map:cloth(s,i===0?"cobalt":"indigo",5),
        });
    }
    bow(s,"pelvis",[326,445,-49],1.374,[look.band,look.band],109,43,-1);
}
