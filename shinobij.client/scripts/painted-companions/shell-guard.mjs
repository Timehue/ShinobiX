import { browClasp, clasp, ironSleeve, ironVisor } from "./ironwork.mjs";
import { bind, curve, interpolate, mix, smooth } from "./sculpt.mjs";
import { bow, cloth, guard } from "./companion-silk.mjs";
import { sweepPath } from "./trail.mjs";
import { carriedSword } from "./meadow.mjs";

// Horizontal sections from the crown down to the chin. The fitted
// headband uses exactly the same cross section as the moving skull.
const dome=[
    [-68,-39,-29,4],[-66,-52,-16,18],[-59,-70,1,33],[-49,-81,13,44],
    [-35,-91,22,52],[-20,-95,29,57],[-11,-97,31,60],[0,-98,31,61],
    [11,-98,34,61],[19,-96,38,60],[27,-93,39,58],[35,-88,38,54],
    [42,-79,35,48],[48,-63,28,38],[52,-42,13,28],[55,-26,-4,7],
];

export function shellHead(s,pet,look) {
    const [z,y,,,size]=pet.design.skull;
    const [cx,pupil,eye,nose,lip,chin,temple,sideEye,sideJaw]=look.face;
    const turtle=Boolean(pet.design.shell);
    const f=size*look.scale, rise=look.rise??1;
    const build=([h,a,b,w],k=1)=>[z+a*f,y+h*f*rise,z+b*f,y+h*f*rise,w*look.width*f*k];
    const sections=dome.map(([h,a,b,w])=>{
        if(turtle){
            const m=smooth((h+6)/32), under=smooth((h-28)/23);
            const cheek=look.hook?.025:look.armor?.08:look.pottery?.052:.039;
            const reach=look.armor?6:look.pottery?5:look.small?2:4;
            return build([h,a,b+m*(reach-6*under),w],1-cheek*m-.067*under);
        }
        if(!look.frog)return build([h,a,b,w]);
        const pouch=Math.exp(-(((h-32)/21)**2));
        return build([h,a,b+12*pouch,w],1-.067*Math.exp(-(((h+4)/15)**2))+.062*pouch);
    });
    const profile=look.frog?[[-68,82],[-33,look.mask?89:eye-52],[-9,eye],
        [16,nose],[26,lip],[55,chin]]:[[-68,look.rise?69:28],[-32,eye-(look.rise?65:83)],[0,eye],[21,nose],[37,lip],[55,chin]];
    const heights=dome.map(([h],i)=>[i,h]);
    const center=look.pupil??(look.hook?31:31.7);
    // The lids have to follow a rounded temple. Anchor the center of
    // the pupil to a distance along the socket. Blend to the original
    // plan view at the nose and lower jaw.
    const longFace=look.ridge||look.barbs||look.gill;
    const aperture=look.hood?143:look.ridge?149:look.gill?156:look.barbs?153:0;
    const orbitLine=look.hood?-4:1;
    const cheek=(a,b)=>Math.exp(-a*a-b*b);
    s.sweep("skull",sections,"head",{
        chart:"skull",sides:52,steps:4,distanceSteps:2,
        shape(v){
            const x=Math.abs(v.d)/f/Math.max(.92,look.width),h=(v.y-y)/(f*rise);
            const u=smooth((v.c-.2)/.42);
            const orbit=cheek((x-center)/15,(h+.21*(x-center))/9);
            if(turtle){
                // The front of the snout forms a short keratin hook. The
                // scutes flare sideways behind the lower lid and settle
                // back under the jaw, leaving the eye in its own socket.
                const brow=cheek((x-center)/23,(h+10+.48*(x-center))/8);
                const pad=cheek((x-43)/14,(h-16)/11);
                const shield=cheek(x/(look.hook?20:23),(h-29)/17);
                const reach=look.hook?19:look.armor?12:look.pottery?8:look.small?6:10;
                const hook=look.hook?15:look.armor?9.5:look.pottery?5.6:look.small?1.6:6;
                v.z+=f*u*(7.62*brow+2.52*orbit+1.26*pad+reach*shield);
                const lower=smooth((h-19)/26);
                const bridge=cheek(x/24,(h-6)/16);
                v.z+=f*u*(4.7*bridge-7.65*lower);
                v.z-=f*cheek((x-25)/19,(h-12)/11)*u*2.14;
                v.d+=f*v.s*u*(1.2*brow+5.3*pad);
                v.y+=f*u*(hook*cheek(x/12,(h-36)/14)+2.12*bridge);
                v.y-=f*lower*(1.6+2*cheek(x/36,0));
                return;
            }
            if(look.frog){
                const lobe=look.mask?cheek((x-center)/21,(h+13)/25):cheek((x-center)/18,(h+14)/22);
                v.y-=f*(look.mask?12:look.hood?1.5:4)*u*lobe;
                v.z+=f*(look.mask?12:6)*u*lobe;
            }
            const brow=cheek((x-center)/18,(h+(look.hood?9:13)+.31*(x-center))/8);
            v.z+=u*f*((look.frog&&look.mask?3*orbit+1.75*brow:2.38*orbit+5.94*brow)+3.15*cheek((x-33)/21,(h-19)/13));
            const shield=cheek(x/(look.hook?23:31),(h-29)/19);
            v.z+=u*f*shield*(look.reach??(look.hook?24:6));
            if(longFace){
                v.z+=f*u*(3.4*cheek(x/27,(h-12)/17)-3*smooth((h-26)/20));
                v.d+=f*v.s*u*cheek((x-43)/12,(h-14)/12)*2.9;
            }
            if(look.mask) {
                // Hem ridges on the arc over each eye and around the
                // cheek. Ease them into a gathered cord behind the head.
                const height=h+3+5*v.c,edge=22+4*Math.cos(v.a*4);
                const lift=cheek((Math.abs(height)-edge)/6,0)*2.19+
                    2.58*smooth((edge+3-Math.abs(height))/7);
                const depth=look.frog?lift*(1-.67*smooth((-h-11)/12)):lift;
                v.z+=f*v.c*depth;
                v.d+=f*v.s*depth;
            }
            v.y+=u*f*(look.hook?16:2)*cheek(x/12,(h-36)/10);
        },
        map(v,side) {
            const h=interpolate(heights,v.t);
            if(side) {
                const a=(v.z-z)/f;
                if(turtle) {
                    const u=31+(temple-103)*smooth((a+92)/83)+19*Math.max(0,v.c);
                    const t=interpolate([[-68,65],[-19,sideEye-50],[0,sideEye],
                        [35,sideJaw-31],[55,sideJaw-12]],h);
                    return s.wild("profile",u/362,t/362);
                }
                const pad=look.frog?74+26*smooth((-h-9)/18):look.rise?58+47*smooth((-h-13)/26)+63*smooth((h-10)/27):24;
                // Keep the side samples on the roll of the band. At its
                // back the painting bends away from the horizontal fold.
                const u=look.mask&&!look.frog?102+39*smooth((v.c+1)/1.395):
                    look.frog&&look.plate?39+101*smooth((v.c+1)/1.784):
                    mix(pad,temple-46,smooth((a+113)/107));
                if(look.frog&&look.plate) {
                    const left=55+37*smooth((-h-15)/19)+48*smooth((h-22)/19);
                    const top=interpolate([[-68,81],[-19,131],[0,163],[19,204],[52,267]],h);
                    return s.wild("profile",Math.max(left,u)/362,top/362);
                }
                if(look.mask&&!look.frog) {
                    // Match the upper and lower hems on both paintings
                    // where the knot meets the temple.
                    const along=smooth((v.c+1)/1.652);
                    const near=76+70*along;
                    const top=interpolate([[76,look.pad?107:115],[110,look.pad?96:99],[146,87]],near);
                    const bottom=interpolate([[76,look.pad?169:199],[110,look.pad?170:200],[146,look.pad?179:206]],near);
                    const y=interpolate([[-68,60],[-33-14.96*smooth((v.c+.971)/1.021),top],[look.pad?6.61:11,bottom],[35,242],[55,275]],h);
                    return s.wild("profile",near/362,y/362);
                }
                if(look.mask&&look.frog){
                    const u=54+44*smooth((v.c+1)/1.638);
                    const t=interpolate([[-68,104],[-27,116],[-8,131],[12,193],[33,232],[55,257]],h);
                    return s.wild("profile",u/362,t/362);
                }
                if(longFace){
                    const across=42+107*smooth((v.c+.922)/1.621);
                    const p=look.ridge?55+77*smooth((v.c+1)/1.57):
                        look.barbs?41+87*smooth((v.c+.947)/1.824)-19*smooth((-h-7)/11):across;
                    return s.wild("profile",p/362,interpolate([[-68,70],[-19,sideEye-45],
                        [0,sideEye],[19,sideJaw-35],[37,sideJaw-11],[55,sideJaw+6]],h)/362);
                }
                return s.wild("profile",u/362,interpolate([[-68,66],[-19,sideEye-(look.frog?22:44)],[0,sideEye],
                    [35,sideJaw-12],[55,sideJaw+15]],h)/362);
            }
            const x=Math.abs(v.d)/(f*look.width);
            if(turtle){
                // Register the outer canthus by arc length, not the X
                // coordinate alone. Orthographic projection would smear
                // the white around the temple in a three-quarter pose.
                const theta=Math.acos(v.c);
                const arc=look.hook?149:look.small?148:look.armor?148:155;
                const lid=smooth((31-Math.abs(h))/18);
                const radial=arc*theta;
                const yaw=mix(x*2.38,radial,lid);
                const u=cx-Math.min(yaw,156-58*smooth((h-25)/27));
                const offset=lid*((x-32)*.084+(look.hook?.11:look.small?.29:.47)*h)
                    +(look.hook?-4:look.small?2:1)*smooth((h-19)/13);
                return s.wild("en face",u/362,(interpolate(profile,h)+.051*x+offset)/362);
            }
            const spread=mix(look.rise?2.417:2.15,(cx-pupil)/center,cheek((x-center)/26,h/28));
            const broad=look.frog?look.plate?125:134:look.plate?149:143;
            const trim=look.barbs?126*smooth((h-26)/16):108*smooth((h-19)/33);
            const span=look.rise?broad-68*smooth((-h-15)/45)-trim:145;
            const radius=look.plate&&!look.frog?x*spread*(1+.068*smooth((x-35)/14)*cheek(0,h/29)):x*spread;
            const u=cx-Math.min(span,radius);
            if(look.frog && look.mask) {
                const theta=Math.acos(v.c);
                const cap=151-112*smooth((h-27)/24)-29*smooth((-h-6)/18);
                const u=Math.max(182-cap,182-149*theta);
                const rim=interpolate([[28,153],[32,130],[43,116],[55,96],[69,79],[90,66],[132,76],[182,79]],u);
                const y=Math.max(rim+4,interpolate(profile,h)+.058*x);
                return s.wild("en face",u/362,y/362);
            }
            if(look.frog&&look.plate) {
                const y=interpolate(profile,h)+.057*x;
                const margin=interpolate([[80,78],[106,51],[123,44],[154,41],[186,31],[212,30],[280,69]],y);
                const u=Math.max(margin,180-143*Math.acos(v.c));
                return s.wild("en face",u/362,y/362);
            }
            if(aperture) {
                const falloff=smooth((h-orbitLine+(look.frog?34:30))/16)*smooth(((look.frog?23:29)-h)/16);
                const run=aperture*Math.acos(v.c);
                // Keep the edge inside the cheek. There is very little
                // painted space between the far eyelid and the outline.
                const cap=look.barbs?133+9*smooth((h+6)/18):
                    look.hood?134+13*smooth((h+11)/14)-18*smooth((-h-15)/12):
                    153;
                const brow=mix(u,cx-Math.min(cap,run),falloff);
                const gaze=eye+(h-orbitLine)*(look.hood?2.98:look.ridge?3.24:2.89);
                const t=interpolate(profile,h)+.036*x;
                const dt=look.hood?-.12*(x-30):look.ridge?.054*(x-40):.038*(x-33);
                const y=mix(t,gaze+dt,falloff);
                const margin=look.ridge?interpolate([[70,109],[96,68],[115,52],[135,39],
                    [155,33],[175,29],[195,23],[245,26],[300,90]],y):0;
                return s.wild("en face",Math.max(margin,brow)/362,y/362);
            }
            const t=interpolate(profile,h)+(look.frog?.054*x: .079*x+(look.rise?6.4*cheek(x/15,(h-36)/9):0));
            return s.wild("en face",u/362,t/362);
        },
        blend:v=>turtle?smooth(((look.hook?.485:look.small?.51:.484)+.214*smooth((v.t-8)/2.51)*(look.hook?.45:1)-v.c)/.201):look.frog&&look.mask?smooth((.608-v.c)/.187):look.plate&&look.frog?smooth((.542+.187*smooth((6.48-v.t)/2.3)-v.c)/.215):look.barbs?smooth((.771-v.c)/.135):aperture?smooth(((look.hood?.624:.548)-v.c)/.268):look.plate?smooth((.524-v.c)/.26):look.rise?smooth((.332-v.c)/.358):smooth((.377-v.c)/.357),
        overlay:v=>[...s.wild(look.skin,.493+.375*v.c,.045+.061*v.t),
            Math.max(turtle?smooth((v.t-10.35)/2.18)*smooth((.837-v.c)/.45):0,smooth((1.831-v.t)/1.285),smooth((v.t-13.29)/1.619),
                look.frog&&look.mask?smooth((6.12-v.t)/1.585)*smooth((.82-v.c)/.181):0,
                look.frog?smooth((v.t-10.75)/1.557)*smooth((.591-v.c)/.374):0,
                look.barbs?smooth((v.t-10.092)/1.87)*smooth((.897-v.c)/.526):0,
                look.rise&&!look.mask?smooth((-.42-v.c)/.39):0,
                look.rise?smooth(((look.frog&&look.mask?3.763:look.mask?3.15:4.18)-v.t)/1.11):0,
                look.barbs?smooth((v.t-10.981)/1.265)*smooth((.98-v.c)/.56):0,
                look.rise?smooth((v.t-11.508)/2.21)*smooth((.834-v.c)/.664):0)],
    });
    if(look.mask) {
        const anchor=[z-f*81,y+(look.frog?-13:1)*f,-f*look.width*44];
        bow(s,"head",anchor,f,[look.band,look.band],look.cinder?51:84,look.cinder?26:look.frog?-20:38,-1);
        return;
    }
    if(look.bare)return;
    // A narrow crease under the brow traps the bottom edge, with the
    // knot offset towards the back so the eye stays clear in profile.
    const contour=(t,k)=>{
        const [a,h,b,y,w]=curve(sections,look.plate?3.039+(t-3.13)*1.169:t);
        const center=(a+b)/2;
        return [center+(a-center)*k,h,center+(b-center)*k,y,w*k];
    };
    const band=[[3.13,.926],[3.174,1.038],[3.307,1.09],[3.638,1.07],[3.834,1.041],
        [4.062,1.091],[4.417,1.066],[4.749,1.052],[4.79,.969]].map(([t,r])=>contour(t,r));
    s.sweep("headband",band,"head",{
        sides:44,steps:3,distanceSteps:2,
        shape(v){
            const fold=Math.sin(3*v.a+.421*v.t+(look.hook?1:look.armor?1.53:.122));
            const drop=(1-v.c)*6.36+v.s*(look.peak?-2:2.36)+v.c*v.c*(look.blade?4:look.small?1:3);
            v.y+=f*(drop+2.34*fold);
            v.d+=f*(1.16*v.s*fold+v.s*drop*.294);
            v.z+=v.c*f*drop*.352;
            if(turtle){
                const pad=3.6*smooth((v.c-.34)/.43)*smooth((v.t-2)/4);
                v.z+=f*v.c*pad;
                v.d+=f*v.s*pad;
            }
            if(look.ridge) v.y-=f*3.164*smooth((v.c-.14)/.48);
            if(look.frog) {
                v.d+=v.s*f*3.38;
                v.z+=f*v.c*(2.32+5.694*Math.abs(v.s));
                v.y-=f*smooth((v.c-.14)/.48)*((look.plate?6.01:1.953)+2.54*v.s*v.s);
            }
        },
        map:cloth(s,look.band,8),
    });
    if(look.brow) {
        browClasp(s,{z,y:y-32*rise*f,f,depth:27,width:look.gill?24:19,height:11.8*rise,
            drop:4.28,slope:.457,bend:.0084},{iron:"blue steel",rim:"gilt",crest:look.brow});
    }
    if(look.peak){
        browClasp(s,{z,y:y-33*f,f,depth:32,width:24,height:13,drop:6.1,slope:.479,bend:.0084,seat:7},
            {iron:"blue steel",rim:"gilt",crest:"cloud crest"});
    }
    if(look.armor)ironVisor(s,z,y,f);
    if(look.plate)guard(s,z+(look.frog?11.37:8.917)*f,y-(look.frog?9.94:9.22)*f,1.129*f,.504,look.stamp,look.rise?look.frog?4.63:6.82:0);
    const length=look.gill?134:look.frog&&look.plate?101:look.peak?61:look.small?63:72;
    const at=[z-f*77,y-25*f*rise,-f*look.width*43];
    bow(s,"head",at,f,[look.tie??look.band,look.tie??look.band],length,look.gill||look.plate&&look.frog?-20:look.peak?-32:look.armor?17:look.small?22:9,-1);
}

export function shellClothes(s,pet,look) {
    const d=pet.design,[a,h,radius,tilt]=d.collar;
    const r=radius*(look.rise?(d.dorsal?1.21:1.114):1);
    s.joint("scarf","neck",a,h);
    if(look.blade && d.shell){
        const [l,b,y,top,w]=d.shell;
        const z=mix(l,b,.621);
        // Join the sheath to the saddle with a leather strap over both
        // sides of the dome. It moves as one piece with the scutes.
        carriedSword(s,look,[z+36,y+34,-w*1.14],w);
        const path=[[-.09,6],[.01,14],[.11,16],[.28,16],[.49,15],[.69,14],
            [.86,13],[1.09,13],[1.32,14],[1.57,14],[1.83,14],[2.11,15],[2.37,15],
            [2.56,15],[2.77,15],[2.96,15],[3.12,15],[3.22,6]];
        s.sweep("sash",path.map(([a,r])=>[z-r,y,z+r,y,5,0,a]),"spine",{sides:12,steps:2,
            shape(v){
                const a=v.other[0], high=Math.sin(a), side=Math.cos(a);
                v.z-=high*69;
                v.y-=high*(y-top)*(1.151-.067*high*high)+high*v.s*6;
                v.d=-side*(w*1.137+6*v.s);
            },map:v=>s.wild(look.sash,.5+.416*v.c,.06+.05*v.t)});
    }
    if(look.peak)mountainKnot(s,a,h,r,tilt);
    if(look.cuirass)chestScutes(s,d,look);
    if(look.gorget){
        for(const sign of [-1,1]){
            // The two halves follow the slope of the white throat
            // and meet at a wind seal over the breastbone.
            const leaf=(t,w)=>[a+r*(.961-1.297*t),h+r*(.835-.884*t),r*w,r*w*.812,
                sign*r*(.018+1.119*t+.216*Math.sin(Math.PI*t))];
            const strip=sweepPath([leaf(0,.071),leaf(.126,.153),leaf(.279,.19),leaf(.593,.162),
                leaf(.818,.133),leaf(.938,.187),leaf(1,.076)]);
            s.sweep("gorget",strip,"chest",{
                sides:18,steps:3,
                split:(p,q)=>p.c+q.c>1.762||p.c+q.c< -1.71||p.t>=4,
                map:(p,edge)=>s.wild(edge?look.gild:look.gorget,.5+.431*p.c,.042+.152*p.t),
            });
        }
        clasp(s,"chest",[a+.954*r,h+.815*r,0],.242*r,look.badge,look.gild,[0,.625,1]);
    }
    if(!look.scarf)return;
    const fold=(t,k)=>{
        const z=a-r*t*.64, y=h+t*r*.81;
        return [z-k*r,y-k*r*tilt,z+k*r,y+k*r*tilt,k*r];
    };
    const rows=[fold(-.48,.84),fold(-.393,1.083),fold(-.26,1.164),fold(-.11,1.112),
        fold(.019,1.199),fold(.229,1.16),fold(.32,1.123),fold(.45,1.211),fold(.507,1.122),fold(.554,.881)];
    s.sweep("collar",rows,[[0,"neck"],[4,"scarf"]],{
        sides:36,steps:3,distanceSteps:2,
        shape(v){
            const t=v.t/9, point=Math.max(0,v.c)*(1-Math.abs(v.s));
            v.y+=r*(.433*t*point+.041*Math.cos(v.a*4+t*4));
            v.d+=v.s*r*.042*Math.sin(v.a*4+v.t*1.46);
            if(look.rise)v.d*=1.067;
        },map:cloth(s,look.scarf,9),
    });
    if(look.fastener){
        // Follow the fourth fold, above the free point of the scarf.
        const side=look.pottery?.632:-.645;
        const c=Math.sqrt(1-side*side);
        const center=[a+r*(1.256*c-.012),h+r*(.12+1.22*c*tilt),r*1.25*side];
        clasp(s,"scarf",center,r*(look.rise?look.gill?.288:.219:look.small?.253:.304),look.fastener,look.gild,[side,.54,c]);
    }
    if(look.pottery)bow(s,"scarf",[a+r*.842,h+r*.896,-r*.692],1.046,
        [look.scarf,look.scarf],31,59,-1);
}

export function shellCuffs(s,look,front,rings,roots) {
    if(look.armor)return ironSleeve(s,front,rings,roots);
    if (!look.wrap || (!front&&!look.small))return;
    if(look.cuirass)return platedCuff(s,look,rings,roots);
    const cut=look.small?5.173:4.856;
    const section=(u,k)=>{
        const [l,y,r,h,d,x]=curve(rings,mix(cut,6.137,u));
        const z=(l+r)/2;
        return [z+(l-z)*k,y,z+(r-z)*k,h,d*k,x,mix(cut,6.137,u)];
    };
    const rows=[[0,.94],[.047,1.107],[.277,1.116],[.339,1.06],[.387,1.149],
        [.621,1.101],[.694,1.041],[.726,1.135],[.941,1.094],[1,.95]];
    s.sweep("cuff",rows.map(([u,k])=>section(u,k)),v=>bind(roots,mix(cut,6.137,v.t/9)),{
        sides:24,steps:3,distanceSteps:1,
        shape(v){v.y+=3.58*v.s+1.78*v.c*Math.cos(v.t*1.196);},
        map:v=>s.wild(look.wrap,.5+.44*v.c,.052+.098*v.t),
    });
}

// Trace the wrap around the bent knee. Sample the leg at the actual
// height of each stitch, so the raised outer edge and its skin weights
// advance together while the foreleg flexes.
function platedCuff(s,look,rings,roots){
    const top=look.peak?3.298:3.628;
    const folds=[[0,.939],[.056,1.129],[.282,1.17],[.346,1.081],[.4,1.151],
        [.61,1.167],[.679,1.083],[.737,1.149],[.926,1.119],[1,.944]];
    const rows=folds.map(([t,k])=>[...curve(rings,mix(top,6.101,t)),t,k]);
    s.sweep("cuff",rows,v=>bind(roots,v.station),{
        sides:24,steps:3,distanceSteps:1,
        shape(v){
            const [t,k]=v.other;
            v.station=mix(top,6.101,t)+.116*v.s+.144*v.c*(1-1.664*t);
            const [l,y,r,,d,x]=curve(rings,v.station);
            v.y=y;
            v.z=(l+r)*.5+(r-l)*.5*v.c*k;
            v.d=x+d*v.s*k;
        },
        split:v=>v.t>=2&&v.t<3||v.t>=5&&v.t<6,
        map(v,crease){
            if(crease)return s.wild(look.peak?"gilt":"stained leather",.5+.44*v.c,.05+.098*v.t);
            if(look.peak)return v.t<3?s.wild("cloud crest",.5+.438*v.c,.079+.416*v.t):
                s.wild("blue steel",.5+.44*v.s,.067+.142*(v.t-3));
            return s.wild(look.wrap,.5+.44*v.c,.052+.098*v.t);
        },
    });
}

// Two twisted strands sit on the sloping base of the neck. Each knot
// holds a free tassel on its own cloth joint below a rigid brass cap.
function mountainKnot(s,z,y,r,tilt){
    for(const k of [0,1]){
        const rope=[[-.168,.93],[-.129,1.12],[0,1.219],[.151,1.148],[.155,.93]];
        s.sweep("rope",rope.map(([t,w])=>[z-r*(w+t),y+r*(t-w*tilt),z+r*(w-t),y+r*(t+w*tilt),w*r]),"scarf",{
            sides:s.low?144:112,steps:2,
            shape(v){
                const a=14*v.a+Math.PI*k;
                const twist=.104*r*Math.cos(a);
                v.d+=twist*v.s;
                v.z+=twist*v.c;
                v.y+=r*(.107*Math.sin(a)+.14*Math.cos(2*v.a));
            },
            map:v=>s.wild(k?"navy braid":"wheat braid",Math.acos(v.c)/Math.PI,.053+.22*v.t),
        });
    }
    clasp(s,"scarf",[z+r*1.255,y+r*1.031,0],.46*r,"sun coin","gilt",[0,.36,1]);
    for(const sign of [-1,1]){
        const a=z+.76*r,h=y+.46*r,d=.95*r*sign;
        const pendant=(t,w)=>[a-r*(w+.467*t),h+r*t,a+r*(w-.467*t),h+r*t,w*r,d+r*.299*t*sign];
        s.sweep("tassel ferrule",[pendant(-.13,.067),pendant(.024,.192),pendant(.18,.159),pendant(.21,.099)],"scarf",{
            sides:14,steps:2,map:v=>s.wild("gilt",.5+.44*v.s,.137+.239*v.t),
        });
        s.sweep("silk",[pendant(.096,.11),pendant(.23,.126),pendant(.495,.174),pendant(.753,.244),pendant(.784,.149)],"scarf",{
            sides:18,steps:3,
            shape(v){v.y+=v.t*v.t*.43*Math.sin(v.a*4.85);},
            map:v=>s.wild("mist silk",.037+.228*v.t,.5+.432*v.s),
        });
    }
}

// Rounded transverse growth plates follow the throat down into the
// plastron. They slide over one another where the neck meets the chest.
function chestScutes(s,d,look){
    const throat=sweepPath(d.neck);
    const at=station=>curve(throat,station);
    const skin=[[0,"chest"],[1.54,"chest"],[3.11,"neck"],[4.93,"neck"],[6.22,"head"]];
    for(let i=0;i<3;i++){
        const start=(look.peak?3.472:4.281)-i*(look.peak?.561:.656);
        const row=(t,k,offset)=>{
            const station=start-(look.peak?.736:.843)*t;
            const [a,h,b,y,r]=at(station);
            return [a,h,b,y,r*k,0,station,offset];
        };
        const rows=[row(0,1.204,-.129),row(.11,1.46,.086),row(.38,1.575,.136),
            row(.79,1.582,.184),row(.916,1.53,.177),row(1,1.29,-.213)];
        s.sweep("gorget",rows,v=>bind(skin,v.other[0]),{
            sides:24,steps:3,
            shape(v){
                const [station,out]=v.other;
                const [a,h,b,y,r]=at(station);
                const angle=v.d/r;
                const radial=1+out-.079*(1+v.c);
                v.d=r*Math.sin(angle)*radial;
                v.z=(a+b)*.5+.5*(a-b)*radial*Math.cos(angle);
                v.y=(h+y)*.5+.5*(h-y)*radial*Math.cos(angle)-r*.043*angle*angle+r*.085*Math.cos(angle)**4;
            },
            split:v=>v.t>=3,
            map:(v,lip)=>s.wild(lip?"gilt":i===1?"ochre brocade":look.cuirass,.5+.469*v.s,lip?.2+.27*(v.t-3):.056+.281*v.t),
        });
    }
}
