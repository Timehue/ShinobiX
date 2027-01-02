import { steedFace } from "./steed.mjs";
import { interpolate, mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { faceWrap, headdress } from "./companion-silk.mjs";
import { falconMask, roar } from "./prowler.mjs";
import { boarMuzzle } from "./meadow.mjs";
import { slenderSkull, trunk } from "./earthwalk.mjs";

// Coordinates of the eyes, nose leather and jaw on each painted pair.
// The profile only takes over behind the outer canthus. This keeps both
// pupils on one continuous patch of skin from front to full side view.
// [centre, eye y, inner eye x, crown, nose y, lip, chin,
//  profile eye x, profile eye y, profile back, profile jaw, profile chin]
export const registrations = {
    "starter-lightning": [190,211,138,98,255,293,332,256,200,68,293,320],
    "starter-fire": [187,213,126,87,257,288,322,258,211,71,285,306],
    "starter-lightning-r": [186,184,139,71,281,301,311,232,178,80,246,272],
    "starter-fire-r": [181,180,127,72,273,300,313,251,172,68,241,271],
    "starter-lightning-l": [189,158,141,49,242,273,298,230,145,77,222,266],
    "starter-fire-l": [185,158,127,51,244,276,297,260,150,81,221,265],
    "standard-0":[192,182,131,55,264,293,312,244,183,70,265,281],
    "rare-0":[187,185,136,53,273,291,306,251,188,66,264,279],
    "legendary-2":[192,178,132,59,267,286,314,258,169,67,249,264],
    "mythic-0":[186,170,128,48,266,285,317,247,163,71,248,262],
    "standard-24":[191,177,135,44,222,267,320,247,169,55,235,293],
    "rare-24":[189,173,132,44,255,286,309,243,171,68,258,281],
    "legendary-0":[185,158,125,51,240,274,296,243,151,62,250,265],
    "mythic-4":[187,168,139,55,226,276,319,267,168,70,256,286],
    "standard-25":[184,171,131,67,252,278,296,252,168,76,245,262],
    "standard-29":[187,174,127,51,238,270,291,257,169,70,245,266],
    "rare-25":[185,165,130,41,237,280,324,251,160,70,256,279],
    "legendary-24":[189,161,135,44,252,283,300,252,157,68,242,261],
    "standard-2":[185,204,123,61,257,285,325,262,199,68,287,306],
    "rare-12":[187,202,126,63,266,295,327,254,197,68,291,314],
    "rare-26":[187,171,125,41,238,268,310,253,174,67,264,301],
    "rare-29":[193,171,136,44,239,278,314,266,169,66,265,303],
    "legendary-12":[190,181,131,44,251,281,311,256,176,65,273,300],
    "rare-32":[191,183,127,43,248,278,307,258,178,70,266,297],
    "rare-2":[189,173,123,49,227,269,319,256,172,71,267,304],
    "legendary-4":[188,143,130,48,211,248,337,263,144,77,236,319],
    "legendary-8":[191,146,137,43,205,248,332,253,144,89,234,319],
    "legendary-23":[186,175,130,54,234,282,327,256,172,87,241,268],
    "legendary-26":[196,163,136,52,236,274,316,250,163,73,281,301],
    "standard-21":[188,196,130,50,254,280,309,262,188,66,271,292],
    "rare-21":[193,229,137,74,280,301,331,282,226,81,291,316],
    "standard-4":[188,191,118,72,236,278,329,243,189,60,282,317],
    "rare-4":[193,176,112,46,219,264,316,260,170,65,264,305],
    "rare-30":[185,185,112,54,249,274,309,239,179,65,275,304],
    "rare-34":[188,207,131,61,267,288,312,272,202,84,280,298],
    "standard-12":[185,195,112,63,261,289,310,227,194,64,280,302],
    "rare-15":[190,227,128,78,292,313,334,264,224,73,305,319],
    "rare-40":[185,222,124,84,290,312,333,263,226,74,309,320],
    "rare-41":[186,214,128,69,283,302,324,264,204,68,292,312],
    "rare-28":[183,207,122,71,276,301,328,271,209,58,294,315],
    "rare-43":[192,188,132,55,259,288,314,258,189,64,274,296],
    "standard-23":[191,196,130,57,269,296,321,255,195,73,278,301],
    "rare-23":[191,214,133,64,280,313,333,239,218,72,304,319],
    "rare-45":[185,192,119,67,235,286,333,242,196,69,279,310],
    "standard-49":[194,185,128,52,231,281,327,241,183,70,273,314],
    "rare-49":[180,143,82,57,194,277,327,203,138,72,288,316],
    "standard-46":[188,224,115,105,286,308,328,243,225,88,301,317],
    "rare-48":[182,222,119,95,268,305,332,249,222,78,297,317],
    "standard-15":[187,193,116,53,273,310,317,234,190,70,289,302],
    "standard-40":[186,197,117,55,317,325,329,221,198,61,280,289],
    "standard-41":[187,184,111,42,257,291,313,234,182,60,282,295],
    "standard-42":[185,173,104,49,251,285,291,233,172,70,267,281],
    "rare-42":[186,188,110,58,276,301,319,233,176,64,282,302],
    "standard-26":[184,193,103,51,304,318,321,216,182,72,286,298],
    "rare-46":[178,173,93,31,248,258,269,156,168,36,251,273],
    "standard-9":[185,201,132,51,283,321,339,251,206,91,300,309],
    "rare-9":[182,186,133,42,279,306,333,248,192,68,303,308],
    "legendary-9":[188,159,138,47,229,268,286,262,159,86,258,269],
    "standard-16":[186,182,124,48,249,280,298,223,172,62,271,282],
    "rare-16":[191,157,136,35,252,280,296,243,151,61,243,259],
    "legendary-3":[184,162,117,40,258,294,308,215,155,59,253,266],
    "standard-1":[183,197,111,28,276,303,332,233,192,59,294,316],
    "rare-1":[189,201,105,19,305,329,342,236,188,81,302,312],
};
const soft = (x,y) => Math.exp(-x*x-y*y);
const stages = [-50,-46,-37,-26,-14,-7,0,7,14,19,24,30,36,41,46,51,55];
const heights = stages.map((b,i)=>[i,b]);
const sizes = [8,22,33,40,44,45,46,46,45,43,40,36,31,26,20,13,4];
const nape = [-48,-68,-80,-85,-88,-89,-90,-89,-85,-81,-76,-70,-63,-52,-39,-20,-6];
const profile = [-22,-9,3,10,15,14,12,15,19,21,22,21,18,16,15,12,2];
const bridge = [0,0,0,0,0,0,0,.094,.39,.81,1,.989,.96,.925,.89,.765,.469];

export function companionFace(s,pet,look) {
    const {eye:[z,y],scale:f}=pet.head;
    const {coat,locks,ear=coat,earInside,ears=63,width=1,snout=0,mask,tuft}=look;
    const reach=22+snout;
    const cat=look.cat;
    const flat=look.otter||look.barrel;
    if(look.racer)steedFace(s,pet,look);
    else if(look.reach && look.reach!=="tapir")slenderSkull(s,pet,look);
    else face();
    function face(){
        const [x0,eye,px,crown,nose,mouth,chin,temple,level,back,sideJaw,sideChin]=registrations[pet.id];
        const texture=(u,v)=>s.wild("en face",u/362,v/362);
        const byHeight = [[-50,crown],[-26,mix(crown,eye,.48)],[0,eye],[24,nose],
            [36,mouth],[55,chin]];
        const faceHeight = h=>interpolate(byHeight,h);
        const rows = stages.map((h,i)=>[z+nape[i]*f,y+h*f,z+f*(profile[i]+bridge[i]*snout),y+h*f,
            f*sizes[i]*width*(1-(flat?.014:cat?.031:.172)*smooth((h-6)/34))]);
        const dEye = width*(look.eyeGap??(look.reach?29.3:look.young?21.8:22.6));
        const coatUV = (k,v)=>s.wild(k,.072+.86*Math.acos(v.c)/Math.PI,.056+.88*v.t/16);
        s.sweep("skull",rows,"head",{
            chart:"skull",sides:56,steps:3,distanceSteps:2,
            shape(v){
                const h=(v.y-y)/f, x=Math.abs(v.d)/f;
                const orbit=soft((x-dEye)/13,(h+.21*(x-dEye))/10);
                const brow=soft((x-dEye)/18,(h+12+.27*(x-dEye))/6);
                const ridge=soft(x/9,(h-8)/16);
                const pad=soft((x-12)/12,(h-30)/10);
                const cheek=soft((x-31)/13,(h-13)/8);
                const lip=soft(x/3.3,(h-33)/6);
                const front=smooth((v.c-.29)/.52);
                v.z+=front*f*(1.1*brow+orbit*2.13+ridge*2.51+pad*(mask?1:3.36)+1.23*cheek-lip*1.43);
                // Localise the extra length of the adult snout to its bridge.
                // Keep the cheek root behind the orbit when the nose projects.
                const tip=smooth((h-6)/17);
                v.z-=f*Math.max(0,snout)*.326*tip*Math.max(0,1-v.c*v.c);
                // Let the short snouts rise between the sockets. Extending
                // the whole cheek instead would drape the iris over the nose.
                if (look.frame==="burrow"||look.frame==="scurry"||look.deer||look.boar){
                    const under=look.bramble?0:soft((h-13)/14,(x-dEye)/18);
                    v.z-=f*front*under*(3.82+Math.max(0,snout)*tip*.58);
                    if(look.bramble){
                        // A capybara has a long, deep bridge with the eyes
                        // high on either side and a broad, blunt muzzle.
                        const a=interpolate([[-50,2],[-15,15],[-7,24],[0,36],[8,45],
                            [14,49],[22,50],[30,48],[38,46],[43,43],[46,40],[51,31],[55,8]],h);
                        const lift=smooth((h+18)/13);
                        const breadth=smooth((h-3)/32);
                        const round=smooth(1-(x-8-breadth*14)/(17+breadth*9));
                        const fullness=front*lift*round;
                        v.z=mix(v.z,z+f*(a-.015*x*x-.61*lip),fullness);
                        // Curve the eye patch on one shallow plane before
                        // the cheek broadens into the whisker pads.
                        const socketFit=soft((x-dEye)/17,h/17);
                        const socket=8-.78*(x-dEye)+.127*h-.009*h*h;
                        v.z=mix(v.z,z+f*socket,front*Math.min(1,socketFit*1.39));
                        const chinRise=1-.86*smooth((h-39)/16);
                        v.y+=f*front*(1.1*soft(x/16,(h-24)/12)+.205*Math.max(0,h-21)*chinRise);
                        v.d*=1+.317*breadth*front;
                    }
                    if(look.pinched){
                        v.d*=1-.29*smooth((h-3)/21)*front;
                        v.y-=f*.348*Math.max(0,h-25);
                    }
                    if(look.reach) {
                        v.y-=f*8*smooth((h-18)/37);
                        v.z-=f*front*4*smooth((h-3)/16);
                    }
                }
                if(!look.young&&!look.barrel)v.y-=f*(look.ruff?.21:.16)*Math.max(0,h-19);
                if(look.young)v.z-=f*3.2*ridge*front;
                v.y+=front*f*(1.76*soft((x-11)/10,(h-36)/6)-.84*lip);
                // A canine lower jaw narrows towards the incisors, leaving
                // room for both of the paired whisker pads above it.
                v.d*=1-(flat?.005:cat?.016:.168)*front*smooth((h-5)/28);
                if(look.roar){
                    const cut=smooth((h-19)/21);
                    v.z-=f*32*cut*front;
                }
            },
            map(v,side){
                const h=interpolate(heights,v.t), a=(v.z-z)/f, x=Math.abs(v.d)/f;
                if(side) {
                    if(look.reach)return coatUV(locks,v);
                    const lip=smooth((h-4)/19);
                    const cut=look.deer?79:54;
                    const ear=back+(temple-cut-back)*smooth((a+96)/77);
                    const edge=look.roar?275:look.young?cat?331:307:look.ruff?320:326;
                    const jaw=mix(temple-109,edge,Math.max(0,Math.min(1,(a+54)/(reach+56))));
                    const u=mix(ear,jaw,lip);
                    const lower=mix(sideJaw-17,sideChin,smooth((a+59)/62));
                    const t=interpolate([[-50,crown+29],[0,level],[18,level+.49*(sideJaw-level)],[37,sideJaw],[49,lower],[55,lower]],h);
                    return s.wild("profile",u/362,t/362);
                }
                const lid = soft((h+1)/23,(x-dEye)/31);
                const slope = mix((look.faceWidth??122)/(46*width),(x0-px)/dEye*(look.young?1.18:.95),lid);
                let v0=faceHeight(h);
                if(look.reach){
                    // Keep both pupils on the upper cheek. The long independent
                    // bridge replaces the centre of the flat frontal painting.
                    const displacement=x-dEye;
                    const u=x0-(x0-px)*x/dEye;
                    const level=eye+(h<0?3.63:3.186)*h-.12*displacement;
                    return texture(Math.max(x0-128,u),Math.max(crown+7,Math.min(nose,level)));
                }
                if(look.frame==="burrow"||look.frame==="scurry"){
                    v0+=(look.flag||look.pinched?.027:.24)*lid*(v0-eye)*smooth((24-h)/12);
                    if(look.bramble)v0+=.32*(v0-eye)*lid*smooth((23-h)/8);
                }
                if(look.boar || look.deer || look.crag){
                    const gap=look.boar?look.fiery?26.15:25.1:look.blade?18.1:23.1;
                    const rise=look.fiery?1.958:look.boar?2.55:look.blade?3.796:3.326;
                    const scale=mix(slope,(x0-px)/gap,lid);
                    const y0=mix(v0,eye+h*rise,smooth((23-h)/14)*lid);
                    return texture(x0-Math.min(x*scale,126),Math.max(crown+8,y0));
                }
                return texture(x0-Math.min(x*slope,132),v0+(look.young?.06:.179)*lid*(eye-v0));
            },
            blend:v=>look.reach?Math.max(smooth((.51-v.c)/.27),smooth((2.27-v.t)/1.82),
                smooth((v.t-8.73)/3.21)):Math.max(smooth((.576+(cat?.25:.436)*smooth((v.t-6.85)/4.17)-v.c)/.291),
                smooth((1.51-v.t)/1.36),smooth((v.t-14.8)/1.2)),
            overlay:v=>{
                if((look.bramble||look.shoulderRock)&&v.c>.51){
                    // The wide nose is a solid volume, with a painted cheek
                    // underneath it in the small area around the nasal bridge.
                    const x=Math.abs(v.d)/f,h=interpolate(heights,v.t);
                    if(look.bramble){
                        const mask=smooth((27-x)/9)*smooth((h-4)/11)*smooth((35-h)/9);
                        const lip=smooth((x-6)/7)*smooth((h-22)/12)*smooth((54-h)/8);
                        return [...texture(x0-62-x*.644,nose+(h-21)*.936),Math.max(mask,lip)];
                    }
                    const weight=smooth((27-x)/6)*smooth((h+3)/7)*smooth((34-h)/4);
                    return [...texture(x0-72-x*.714,nose+(h-22)*.817),weight];
                }
                if(look.roar && v.t>8.35)
                    return [...coatUV(v.c>.912?"soot":"vanilla",v),smooth((v.t-8.35)/2.57)];
                return [...coatUV(locks,v),Math.max(smooth((-v.c-.19)/.53),smooth((1.92-v.t)/1.77))];
            },
            groom:{count:531,style:(t,c,d)=>{
                // Keep the short temple coat pressed into the wrap. Loose tips
                // at the ear and jaw otherwise break across its hem in profile.
                if (c>=.23||t<=2||t>=11||look.blind||look.hood||look.slick) return null;
                if ((look.band&&t<7.24)||(look.mask&&t>7.73)) return null;
                return {along:.82,across:d*.63,length:11*f,spread:.13,lift:.236};
            }},
        });
        // Even a scarf-covered snout has a modeled ridge. This keeps its
        // silhouette and the origin of a breath technique intact.
        const broad=look.bramble||look.shoulderRock;
        const leather = look.bramble?[[10,-8,-1,3],[11,-11,3,8],[13,-14,6,10.2],
            [17,-15,7,10.3],[22,-12,6.6,9.4],[25,-10,5,7],[26,-8,2,3]]:broad?[[16,-10,0,2],[17,-15,3,7],[20,-16,8,10],[24,-17,10,10],
            [28,-13,8,7.8],[32,-12,6,3.5],[33,-10,2,.4]]:
            [[19,-6,-1,2],[20,-6,3,8],[22,-6,6,10],[25,-5,7,8],[28,-5,4,4],[30,-6,2,.47]];
        if(look.beak) {
            falconMask(s,pet);
            return;
        }
        if (look.roar) roar(s,pet,look);
        if (look.boar) boarMuzzle(s,pet,look);
        else if (look.reach) trunk(s,pet,look);
        else if (mask) faceWrap(s,pet,look);
        else s.sweep("nose",leather.map(([h,a,b,w])=>[z+(reach+a)*f,y+h*f,z+(reach+b)*f,y+h*f,
            w*f*(look.nose??(look.roar?1.23:flat?1.116:cat?.66:look.lug?.82:1))]),
            "head",{sides:20,steps:3,distanceSteps:2,
                shape:v=>{v.y-=f*(look.bramble?.6:broad?3.6+.275*(v.d/(f*10))**2:1.04*(v.d/(f*10))**2);},
                map:v=>look.bramble?texture(x0-Math.abs(v.d)/f*1.99,nose+((v.y-y)/f-18)*2.22):broad?texture(x0-Math.abs(v.d)/f*2.36,nose+((v.y-y)/f-20)*2.55):
                    look.nosePink?s.wild("shell pink",.5+.261*v.s,.33+.11*v.t):
                    look.harness&&!look.hops?s.wild("charcoal",.51+.225*v.s,.5+.33*v.c):
                    texture(x0-Math.abs(v.d)/f*(cat?1.71:look.lug||look.young?1.195:1.94),
                        nose+(v.y-y-24*f)/f*(look.roar?1.62:cat||look.lug||look.young?.88:1.62)),
            });
    }
    if(look.beak)return;
    const texture=(u,v)=>s.wild("en face",u/362,v/362);
    for(const sign of [-1,1]){
        const name=sign>0?"ear.L":"ear.R";
        const w=(a,h,x,r,b=r)=>[z+a*f,y+h*f,r*f,b*f,x*f*sign];
        s.joint(name,"head",z-51*f,y-27*f,sign*30*f*width);
        // The shallow, cupped ears on a river animal sit farther back
        // along the cheek than the taller ears of a cat.
        const spread=look.sail==="jerboa"?1:look.sail==="fold"?.63:.734;
        const pinna=look.equine?[
            [-43,-16,24,6,8],[-45,-28,28,9,12],[-47,-39,34,10,14],[-49,-47,38,9,13],
            [-52,-39-ears*.55,43,8,10],[-54,-38-ears*.86,47,4,5],[-55,-39-ears,49,.38,.46],
        ]:look.body==="meadow spots"?[
            [-34,-14,26,8,10],[-41,-22,37,10,15],[-47,-32,49,13,20],
            [-52,-46,62,14,20],[-58,-59,72,11,16],[-64,-68,79,6,9],[-68,-79,85,.4,.5],
        ]:look.deer?[
            [-33,-12,27,8,9],[-42,-19,35,13,14],[-54,-26,48,14,19],
            [-67,-32,59,13,20],[-76,-41,71,10,14],[-82,-53,82,6,6],[-86,-61,88,.4,.5],
        ]:look.sail?[
            [-47,-13,29,8,10],[-49,-28,32,12,18],[-50,-41,38,13,23],
            [-56,-42-.23*ears,44,16,28],[-64,-43-.54*ears,50,14,21],
            [-72,-43-.85*ears,56,9,11],[-78,-43-ears,59,.9,.65],
        ].map(([a,h,x,r,w],i)=>[a-(look.sail==="hare"?i*i*.74:0),h,x,r,w*spread]):look.lug?[
            [-54,0,34,7,9],[-58,5,41,10,13],[-60,12,44,10,15],
            [-60,19,46,9,14],[-60,25,47,8,11],[-60,29,47,5,7],[-60,31,46,.44,.6],
        ].map(([a,h,x,r,d])=>[a,-19-h*look.lug,x,r*look.lug,d*look.lug]):
            look.round?[[-41,-19,27,11,14],[-43,-27,32,13,20],[-44,-37,39,13,25],
            [-44,-48,42,11,24],[-48,-61,49,9,20],[-49,-70,51,6,13],[-50,-75,51,.5,.7]]:
            [[-41,-19,27,11,14],[-43,-27,32,15,22],[-45,-38,38,14,23],
            [-48,-36-ears*.26,44,12,19],[-51,-36-ears*.54,50,8.6,13.6],
            [-55,-36-ears*.86,55,4.1,5.6],[-59,-36-ears,57,.45,.45]];
        if(!look.tucked)s.sweep(name,pinna.map(([a,h,d,r,b])=>[z+f*(a-r),y+f*h,z+f*(a+r),y+f*h,b*f*width,d*f*width*sign]),
            [[0,"head"],[1.73,name]],{
                sides:24,steps:4,distanceSteps:2,
                shape(v){
                    if(look.body==="meadow spots"){
                        // Tip the cup across its diagonal axis. Level rings
                        // show the edge of the ear when the deer turns.
                        const rise=sign*(v.d-v.lateral);
                        v.y+=.563*rise;
                        v.z+=.361*rise;
                    }
                    if(look.wideEars){
                        // A serval's ears open into a broad, cupped fan.
                        const spread=Math.sin(Math.PI*v.t/6);
                        v.d+=(v.d-v.lateral)*(.17+.34*spread);
                        v.y-=6*f*spread;
                    }
                    if(look.darkTips){
                        // Curve one shared ring around the pale inner cup.
                        // A cut across individual quads left square steps.
                        v.y-=f*(4*sign*v.s+6*v.c)*Math.sin(Math.PI*v.t/6);
                        v.d+=.18*(v.d-v.lateral);
                    }
                    if(look.hood) {
                        const extent=look.lug?1:.68;
                        v.y+=f*(look.lug?1:12)*smooth(v.t/3);
                        v.d+=sign*f*3*smooth(v.t/3)-(v.d-v.lateral)*(1-extent);
                    }
                    v.z-=f*(look.deer||look.equine?5:look.lug?7:9.75)*Math.max(0,v.c)**4*Math.sin(Math.PI*v.t/6)+.29*sign*(v.d-v.lateral);
                },
                split:(a,b)=>a.c+b.c>1.09 && (!look.darkTips || a.t<4.5),
                map:(v,front)=>{
                    const u=.49+.47*sign*v.s;
                    if(front && earInside) {
                        const [a,b,c,d,r]=earInside;
                        return texture(mix(a,c,v.t/6)+r*(u-.5)*Math.sin(Math.PI*v.t/6),mix(b,d,v.t/6));
                    }
                    if(look.darkTips && !front) return s.wild(ear,.48+.26*v.s,.7-.07*v.t);
                    return s.wild(front?look.inner??locks:ear,u,.896-.124*v.t);
                },
                groom:{count:175,style:(t,c,l)=>t>(look.band?2.27:1)&&t<5.24&&Math.abs(c)<.45
                    ?{along:1,across:l*.21,length:6*f,lift:.28,spread:.14}:null},
            });
        if(tuft)for(let i=-1;i<=1;i++) {
            s.sweep("tuft",sweepPath([w(-52,-36-.55*ears,49,4),w(-57,-36-.82*ears,54,5),
                w(-60-2*i,-43-ears,58,2.8),w(-65-i*6,-59-ears-i*6,61+i*3,.11)]),name,{
                sides:10,steps:3,map:v=>s.wild(tuft,.48+.29*v.s,.08+.275*v.t),
            });
        }
        if(look.teeth){
            const incisor=(h,a,r,width)=>[z+f*(a-r),y+f*h,z+f*(a+r),y+f*h,width*f,sign*4.81*f];
            s.sweep("incisor",[incisor(31,reach-7,3,3.4),incisor(35,reach-4,6,5),
                incisor(41,reach-5,5,4.59),incisor(47,reach-8,3,4.1),incisor(48,reach-9,.52,3.1)],
                "head",{sides:12,steps:2,map:v=>s.wild("chalk",.47+.24*v.s,.93-.16*v.t)});
        }
        if(look.bramble) for(let i=0;i<3;i++){
            const h=24+3.57*i;
            const row=[w(41,h,13,.429),w(45,h-.84,24,.348),w(41,h+.97*i-1,37,.276),
                w(33,h+2.9*i,48,.173),w(25-i,h+4.73*i+3,55,.031)];
            s.sweep("whisker",sweepPath(row),"head",{
                sides:6,steps:2,map:v=>s.wild("maple",.4+.21*v.c,.61+.09*v.s),
            });
        }
        if(!mask&&!look.hoof&&!look.crag&&!look.bramble&&!look.quills&&!look.digging&&!look.reach) for(let i=0;i<(flat||cat&&!look.roar?5:3);i++){
            const len=(flat?66:cat?look.roar?66:76:51)-i*1.9;
            const a=reach;
            const row=[w(a-(look.pinched?15:9),25+i*1.96,look.pinched?4:9,.43),w(a-6,25+i*1.96,21,.31),w(a-9,23+i*3,35,.267),
                w(a-18,21+i*4.7,len*.86,.18),w(a-39-i,17+i*6.67,len,.018)];
            s.sweep("whisker",sweepPath(row),"head",{
                sides:6,steps:3,map:v=>s.wild(look.whisker??locks,.32+.11*v.c,.63+.07*v.s),
            });
        }
    }
    headdress(s,pet,look);
}
