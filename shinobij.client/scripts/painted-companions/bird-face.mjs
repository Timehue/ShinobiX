import { bow, cloth, guard } from "./companion-silk.mjs";
import { phoenixCrest } from "./train.mjs";
import { smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The band goes behind the crown plume and in front of the nape. Shape
// the lower hem around the eye ridge. The far edge dips into the knot.
function diadem(s,d,w) {
    const [ex,ey,,,f]=d.skull;
    const {band,plate,tie}=d.plumes;
    const path=[
        [-40,-77,-4,31],[-38,-83,5,39],[-33,-86,9,44],[-29,-89,12,47],
        [-25,-93,16,51],[-22,-93,15.5,51],[-19,-95,20,54],
        [-13,-96,21,55],[-11,-95,19,54],[-12,-85,13,49],
    ].map(([h,b,z,r])=>[ex+b*f,ey+h*f,ex+z*f,ey+h*f,f*r*w]);
    s.sweep("headband",path,"head",{
        sides:48,steps:3,distanceSteps:2,shape(v){
            const h=1-v.c;
            v.y+=f*(3.06*h-1.64*v.s+1.51*Math.sin(v.a*3+v.t*.47)
                -5.29*Math.max(0,v.c)*Math.abs(v.s)+1.291*Math.pow(Math.max(0,v.c),9));
            v.z+=f*2.44*v.c;
            v.d+=f*w*v.s*(1.41+Math.sin(v.a*3-v.t));
        },map:cloth(s,band,9),
    });
    if(plate) guard(s,ex+.486*f,ey+4.637*f,f,.49);
    if(tie) {
        const key=d.plumes.ribbon??band;
        bow(s,"head",[ex-81*f,ey-14*f,-w*42*f],f,[key,key],tie,d.plumes.angle??4,-1);
    }
}

// The throat cloth hangs in a point over the keel. Keep the back of the
// fold close to the neck so that the raised wing can pass underneath.
export function cravat(s,d){
    const [z,y,r,a=.32]=d.collar;
    const {scarf, bib=.527}=d.plumes;
    const ring=(h,w)=>[z-r*(w+h*a),y+r*(h-w*a),z+r*(w-h*a),y+r*(h+w*a),r*w];
    const folds=[ring(-.43,.931),ring(-.37,1.147),ring(-.241,1.228),ring(-.151,1.174),
        ring(-.091,1.249),ring(.059,1.232),ring(.136,1.181),ring(.193,1.241),
        ring(.312,1.125),ring(.342,.95)];
    s.joint("scarf","neck",z,y);
    s.sweep("collar",folds,[[0,"neck"],[3.17,"neck"],[8.16,"scarf"]],{
        sides:38,steps:3,distanceSteps:2,
        shape(v){
            const peak=(1-Math.abs(v.s))*Math.max(0,v.c);
            const pleat=Math.cos(1.71*v.t+1.39*v.s);
            v.y+=r*(peak*(v.t/9+.17)*bib+.037*pleat-.057*v.s);
            v.d+=r*(v.s*.057*pleat-.031);
            v.z+=r*(peak*v.t*.0183+.038*pleat*v.c);
        },map:cloth(s,scarf,9),
    });
    if(d.plumes.curl) {
        bow(s,"scarf",[z+r*1.072,y+r*.684,-r*.49],r/35,[scarf,scarf],21,68,-1);
    }
    if(d.plumes.tie&&!d.plumes.band) {
        const key=d.plumes.ribbon??scarf;
        bow(s,"scarf",[z-r*.86,y-r*.197,-r*.798],r/49,[key,key],d.plumes.tie,d.plumes.angle??-6,-1);
    }
}

function crown(s,d,w) {
    const [ex,ey,,,f]=d.skull;
    const {fan=1,head,tuft,crest=head}=d.plumes;
    const size=d.plumage;
    const height=size?.height??31;
    const reach=d.plumes.reach??(d.nape?d.nape[4]/f:66);
    // Pin the roots just behind the cloth. The outer vanes roll away from
    // the brow so the eye remains readable when the bird banks or calls.
    for(let i=-fan;i<=fan;i++) {
        const a=i/fan, side=Math.abs(a), chick=d.plumes.chick;
        const vane=(t,r)=>{
            const wave=Math.sin(t*Math.PI);
            const depth=(d.fire?(13-6*side)*(1-t)**2:0)-(32+7*side)-(reach*(chick?.49:.71)+4)*t+7*wave;
            const up=d.fire?1-.332*side:d.plumes.forked?.452+.84*side:1-.265*side;
            const lift=-29+5*side-11*wave-(tuft+height*.352)*t*up-12*t*t*t;
            const x=a*(8+wave*4+(21+.528*(size?.spread??22))*t+16*t*t*t)*w;
            return [ex+f*depth,ey+f*(lift+3*Math.sin(6.5*t+i)*wave),r*f*(d.fire?1.187:.82),r*f*1.263,(x+t*t*t*(chick?14:2))*f];
        };
        const rows=[vane(0,d.fire?4:9),vane(.19,11),vane(.37,13),vane(.53,11),
            vane(.69,8),vane(.83,5),vane(.93,2),vane(1,.157)];
        s.sweep("crown vane",sweepPath(rows),[[0,"head"],[1.76,"head"],[5.27,"crest"]],{
            sides:12,steps:2,streak:[.184+.137*side,1,.089,.899+.098*side],
            map:v=>s.wild(d.plumes.blaze&&i===0?d.plumes.blaze:crest,.501+.438*v.s,.041+.128*v.t),
        });
    }
    const luck=d.plumes.chick?.537:(d.plumes.length??.913);
    for(const sign of [-1,1])for(let i=0;i<4;i++){
        const top=i===0;
        const fringe=(t,r)=>{
            const wave=Math.sin(t*Math.PI);
            return [ex-f*(18-(d.plumes.chick?1:8)*wave+luck*(reach*.704+41-4*i+7*Math.sin(2*i))*t),
                ey+f*(10+8*i-.119*height*t+(-16+i*4)*t+6*wave),
                r*f*(d.plumes.chick?.75:1.046),r*.761*f,sign*f*w*(32+i*.571+13*wave+((d.plumes.chick?22:top?39:29)-i*2)*t)];
        };
        const rows=[fringe(0,4),fringe(.231,8),fringe(.49,9),fringe(.742,6),fringe(.881,4),fringe(1,.093)];
        s.sweep("hackle",sweepPath(rows),[[0,"head"],[1.91,"head"],[4.81,"crest"]],{
            sides:12,steps:3,
            map:v=>s.wild((i>0&&d.plumes.side)||head,.48+.441*v.c,.067+.172*v.t),
        });
    }
}

export function birdFace(s,d) {
    const [ex,ey,,,f]=d.skull;
    const {head,eye:[cx,level,pupil],chick,band}=d.plumes;
    const round=d.id==="rare-38";
    const down=d.fire||d.id.startsWith("starter-wind");
    const w=d.plumes.width??(chick?1.104:1);
    const crownRows=[
        [-49,-38,-36,1],[-47,-55,-17,18],[-41,-66,-5,30],
        [-32,-78,3,39],[-22,-86,11,46],[-14,-89,14,49],
        [-7,-91,16,51],[0,-93,17,52],[8,-93,18,53],[15,-91,19,53],
        [22,-85,19,51],[30,-79,17,47],[37,-71,13,43],[43,-65,6,37],
        [49,-58,-3,29],[53,-46,-12,20],[56,-32,-23,8],
    ].map(([h,b,z,r])=>[ex+b*f,ey+h*f,ex+z*f,ey+h*f,r*f*w]);
    s.sweep("skull",crownRows,"head",{
        chart:"skull",sides:52,steps:4,distanceSteps:2,
        shape(v){
            const h=(v.y-ey)/f, x=Math.abs(v.d)/f/w;
            const dome=Math.exp(-(((h+7+.316*(x-23))/5.6)**2+((x-23)/16)**2));
            const eye=Math.exp(-((h/7.13)**2+((x-25)/8.32)**2));
            v.z+=f*(5.01*dome-1.71*eye)*smooth(v.c);
            v.d+=v.s*f*1.81*dome;
        },
        map(v,rear){
            const a=Math.acos(v.c);
            const h=(v.y-ey)/f;
            if(rear&&down)return s.wild(head,.5+.369*v.c-.15*Math.abs(v.s),.123+.042*v.t+.141*v.s*v.s);
            if(rear)return s.wild(v.c>.592&&(d.ears||d.topknot||h>0) ? d.plumes.side??d.plumes.tippet??head : head,.229+.201*v.c,.054+.049*v.t);
            // Leave the gap between the tear stripes to the sculpted bill.
            const iris=(cx-pupil)/(d.plumes.orbit??.536);
            const u=Math.min(146,a*iris);
            const v0=level+h*(h<0?2.878:round?3.42:2.576);
            return s.wild("en face",(cx-u)/362,v0/362);
        },
        blend(v){
            const a=Math.acos(v.c), h=(v.y-ey)/f;
            const disc=d.ears||d.topknot||round;
            const chin=disc?smooth((h-1.6)/6)*smooth((.275+.13*smooth((h-9)/9)-a)/.091)*smooth((38-h)/9):
                smooth((h+6)/11)*smooth(((chick?.394:.448)+.157*smooth((h-10)/8)-a)/.146)*smooth((46-h)/11);
            if(down){
                const lower=smooth((h-26)/16);
                const keel=smooth((h+5)/11)*smooth(((chick?.368:.427)+.154*smooth((h-12)/11)-a)/.157);
                return Math.max(keel,lower,smooth((a-.828)/.439),smooth((3.436-v.t)/1.971));
            }
            return Math.max(chin,smooth((a-.828)/.439),smooth((v.t-12.814)/2.638),
                smooth((3.436-v.t)/1.971));
        },
        groom:{count:691,style:(t,c,x)=>t>7.84&&t<13.94&&(!d.plumes.plump||t<10.8)&&(!(d.plumes.veil||d.id==="rare-17")||t<11.76)&&(c<.49||down&&t>11.44)?
            {along:.799,across:.643*x,length:f*(c>.48?5.76:10.7),lift:.248,spread:.169}:null},
    });
    s.joint("crest","head",ex-47*f,ey-25*f);
    if(d.plumes.hood)hood(s,d,w);
    if(d.plumes.veil)eyeMask(s,d,w);
    if(band&&!d.plumes.hood)diadem(s,d,w);
    if(band&&d.plumes.hood)bow(s,"head",[ex-93*f,ey-9*f,-37*w*f],f,[band,band],d.plumes.tie??51,19,-1);
    if(d.topknot)return quail(s,d);
    if(d.ears)return earFans(s,d,w);
    if(d.crane)return waderPlumes(s,d);
    if(!d.plumes.hood&&!d.plumes.plump)crown(s,d,w);
    if(d.fire)phoenixCrest(s,d,d.id);
}

// Two asymmetric hems follow the brows, leaving an almond-shaped open
// area over each eye. The lower sweep goes under the bill root at the
// bridge and tucks under the cloth knot at the back of the skull.
function eyeMask(s,d,w) {
    const [x,y,,,f]=d.skull;
    for(const lower of [false,true]){
        const path=Array.from({length:41},(_,i)=>{
            const a=(i-20)*.148, c=Math.cos(a),l=Math.sin(a);
            const gap=Math.exp(-(((Math.abs(a)-.554)/.386)**2));
            const h=lower?12.9+10.2*gap-13*(1-c):-11.57-7.88*gap-3*(1-c);
            const b=lower?5.8+4.73*gap+4.67*(1-c):8.38+4.45*(1-c);
            const z=x+f*(-37+59*c+(lower?-2.36:2.77)*Math.max(0,c));
            return [z-2*c*f,y+f*(h+b),z+.35*c*f,y+f*(h-b),1.69*f,55.9*f*w*l];
        });
        s.sweep("eye mask",path,"head",{
            sides:12,steps:2,
            shape(v){
                const a=(v.t-20)*.148;
                v.d+=f*(v.s*.74+1.34)*Math.sin(a);
                v.z+=f*v.s*2.85*Math.cos(a);
            },
            map:v=>s.wild(d.plumes.hood,.048+.0225*v.t,.486+.429*v.c),
        });
    }
}

// A tucked edge under the brow band and a soft flared opening behind
// the eyes leave the entire facial disc readable as the bird swivels.
function hood(s,d,w){
    const [x,y,,,f]=d.skull;
    const pull=d.ears?1:d.plumes.veil?.517:.257;
    const at=(h,b,z,r)=>[x+b*f,y+h*f,x+z*f,y+h*f,f*r*w];
    const cap=[at(-58,-49,-46,2),at(-55,-71,-27,23),at(-49,-81,-13,35),
        at(-42,-91,2,42),at(-33,-97,9,49),at(-26,-102,16,53),
        at(-19,-103,21,57),at(-15,-99,23,56),at(-16,-91,14,50)];
    s.sweep("hood",cap,"head",{
        sides:38,steps:3,distanceSteps:2,
        shape(v){
            const t=v.t/8;
            v.y+=f*t*t*(pull*61*smooth((.62-v.c)/.941)-4.95*v.s+2.24*Math.cos(2*v.a+v.t));
            v.d+=f*w*v.s*t*(3.224+1.77*Math.sin(2.47*v.t+2*v.a));
            v.z+=f*1.87*v.c*t;
        },map:v=>s.wild(d.plumes.hood,.05+.898*Math.acos(v.c)/Math.PI,.044+.111*v.t),
    });
}

function waderPlumes(s,d) {
    const [x,y,,,f]=d.skull;
    const {cap,curl,streamers}=d.plumes;
    if(cap){
        const row=(z,h,b,r)=>[x+z*f,y+h*f,x+z*f,y+b*f,r*f];
        const capRows=[row(-85,-18,-21,5),row(-72,-18,-44,29),row(-52,-24,-53,38),
            row(-32,-24,-54,37),row(-16,-19,-43,31),row(2,-16,-31,24),row(12,-11,-15,11)];
        s.sweep("cap",capRows,"head",{
            sides:24,steps:3,map:v=>s.wild(cap,.517+.417*v.s,.064+.141*v.t),
        });
    }
    if(curl){
        for(const k of [-1,0,1]){
            const path=[[-39,-32,8],[-71,-46,17],[-104,-68,19],[-132,-63,23],
                [-151,-36,22],[-142,-12,21],[-116,-9,15],[-107,-29,8],[-119,-41,.18]];
            s.sweep("plume",sweepPath(path.map(([z,h,r],j)=>[x+f*z,y+f*(h-k*6),
                r*f,.821*r*f,k*(10+2*j)*f])),[[0,"head"],[2.783,"crest"]],{
                sides:14,steps:3,map:v=>s.wild(cap,.511+.449*v.s,.049+.113*v.t),
            });
        }
    }
    for(let i=0;i<(streamers??0);i++){
        const tag=(u,r)=>{
            const t=u/12, wave=Math.sin(t*6.19+.946*i);
            const long=streamers>3;
            const z=long?189+31*Math.cos(i):213+43*i;
            const h=long?(i-2.5)*37:28*i;
            const width=long?r*2:r;
            return [x-f*(37+t*z),y-f*(25+13*wave+12*t*t+t*h),width*f,width*f,
                (i-(streamers-1)*.5)*f*(11+29*t)];
        };
        const rows=Array.from({length:13},(_,j)=>tag(j,6.1*(1-(j/12)**3.7)+.172));
        s.sweep("streamer",sweepPath(rows),[[0,"head"],[2.31,"head"],[6.12,"crest"]],{
            sides:10,steps:3,map:v=>s.wild(streamers>3&&i%2?d.plumes.neck:d.plumes.head,.51+.399*v.c,.049+.074*v.t),
        });
    }
}

function earFans(s,d,w){
    const [x,y,,,f]=d.skull;
    const dark=d.plumes.hood;
    const color=dark?"chestnut vane":"silver vane";
    for(const sign of [-1,1])for(let i=0;i<3;i++){
        const root=dark?-3:-19;
        const fan=(t,r)=>{
            const bulb=Math.sin(Math.PI*t);
            return [x+f*(root+15-61*t-i*13+6*bulb),y-f*((dark?17:27)
                +(d.plumes.tuft-i*11)*t+3*bulb+17*t*t*t),
            f*r,.79*f*r,sign*w*f*((dark?7:18)+(52+i*4)*t)];
        };
        const path=[fan(0,4),fan(.14,8.5),fan(.32,12.1),fan(.48,11.87),
            fan(.628,10.61),fan(.76,8),fan(.91,4),fan(1,.107)];
        s.sweep("ear feather",sweepPath(path),[[0,"head"],[2,"head"],[5.919,"crest"]],{
            sides:16,steps:3,
            map:v=>s.wild(color,.531+.451*v.c,.051+.127*v.t),
        });
    }
}

function quail(s,d){
    const [x,y,,,f]=d.skull;
    const curl=[[-44,-33,5],[-37,-53,4.5],[-35,-66,5],[-28,-78,8],
        [-15,-87,12],[2,-88,14],[17,-79,14],[23,-64,11],[19,-56,6],[14,-55,.28]];
    s.sweep("quail plume",sweepPath(curl.map(([z,h,r])=>[x+f*z,y+f*h,r*f,r*f*.861])),
        [[0,"head"],[1.672,"head"],[5.27,"crest"]],{
            sides:18,steps:4,distanceSteps:2,
            map:v=>s.wild(d.plumes.head,.514+.438*v.c,.046+.099*v.t),
        });
}

export function billPaint(s,d,v,t,lower,base) {
    const {beak,cere="yellow scale"}=d.plumes;
    const key=base?cere:beak;
    const tone=lower?.806:.467;
    return s.wild(key,.46+.394*v.s,tone-.207*v.c+.14*t);
}
