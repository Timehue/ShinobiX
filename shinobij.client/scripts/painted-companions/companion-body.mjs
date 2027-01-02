import { bind, curve, mix, sculpt, smooth } from "./sculpt.mjs";
import { meadowDress, longLeg } from "./meadow.mjs";
import { padPaint, pawPad, sewnPaw } from "./paws.mjs";
import { royalDress } from "./prowler.mjs";
import { companionFace } from "./companion-face.mjs";
import { costumes, measurements } from "./companion-builds.mjs";
import { regalia, mantle } from "./companion-dress.mjs";
import { armhole, crossSash, highNeck, tunic, shortSleeve } from "./tunic.mjs";
import { plume } from "./companion-brush.mjs";
import { burrowDress } from "./burrow-dress.mjs";
import { equipment } from "./regalia.mjs";
import { bracer } from "./lames.mjs";
import { haunch } from "./haunch.mjs";
import { earthMantle } from "./earthwalk.mjs";

// The chest, waist and haunch are rings of one continuous surface. Fill
// each shoulder socket with the upper foreleg and blend its root onto the
// chest before the elbow moves. A separate hock keeps a rear foot level.
export function companionBody(source,low){
    const look=costumes[source.id];
    const frame={...measurements[look.frame??"cub"],...look.measure};
    const {eye,hip:[hip,hy],shoulder:[arm,ay],waist,chest,thigh,neck}=frame;
    const deep=highNeck(look);
    const kit=equipment[source.id],cuirass=kit?.plates;
    const pet={...source,character:true,origin:[307,380],side:[0,-16,...source.side.slice(2)],
        head:{eye,scale:look.scale??frame.scale}};
    const {eye:[z,y],scale:f}=pet.head;
    const s=sculpt(pet,low);
    const middle=(hip+arm)*.5;
    const body=look.vest??look.body??look.coat, locks=look.ruff??look.locks;
    const cloth = (material,n) => v=>s.wild(material,.039+.922*Math.acos(v.c)/Math.PI,.022+.936*v.t/n);
    const r=thigh, b=chest;
    const profile=[
        [hip-1.04*r,hy,8,9],[hip-.86*r,hy-.12*r,.63*r,.54*r],
        [hip-.57*r,hy-.16*r,.89*r,.837*r],[hip-.05*r,hy-.18*r,1.013*r,.981*r],
        [hip+.52*r,hy-.24*r,.96*r,.92*r],[middle-.34*r,hy-.25*r,waist*1.15,waist*.977],
        [middle+.31*r,hy-.106*r,waist*1.13,waist],[arm-.69*b,ay-.05*b,.91*b,.88*b],
        [arm-.26*b,ay-.084*b,1.087*b,1.057*b],[arm+.19*b,ay-.16*b,1.118*b,1.026*b],
        [arm+.54*b,ay-.174*b,1.001*b,.838*b],[arm+.85*b,ay-.145*b,.742*b,.551*b],
        [arm+1.032*b,ay-.185*b,.32*b,.27*b],[arm+1.065*b,ay-.217*b,.059*b,.073*b],
    ];
    if(body==="meadow spots"){
        // Ease into the shoulder over the entire rib cage. An abrupt
        // flare here casts a hard dark stripe across the light coat.
        profile[6][3]=waist*1.046;
        profile[7][2]=.963*b;
        profile[7][3]=.946*b;
        profile[8][2]=1.054*b;
        profile[8][3]=1.029*b;
    }
    s.joint("pelvis","root",hip,hy);
    s.joint("spine","pelvis",middle,(hy+ay)/2);
    s.joint("chest","spine",arm,ay);
    s.joint("neck","chest",arm+neck*.41,mix(ay,y,.447));
    s.joint("head","neck",z-f*46,y+f*7);
    s.joint("scarf","neck",arm+neck*.39,mix(ay,y,.284));
    const spine=v=>bind([[hip,"pelvis"],[middle,"spine"],[arm,"chest"]],v.z);
    // These four-legged frames share the same thigh stations. A tunic
    // with cut sleeves already supplies its own opening at each hip.
    const compact=!look.vest && (look.crag||["brook","burrow","scurry"].includes(look.frame));
    // Keep the waist sections ordered when the limbs are unusually
    // close together. A fold across the middle ring turns the normals
    // of the whole torso inside out, most visibly at the thigh seam.
    const reach=middle-hip;
    if(compact && reach<1.22*r){
        profile[4][0]=hip+.366*reach;
        profile[5][0]=hip+.746*reach;
        profile[6][0]=middle+.105*reach;
        profile[7][0]=middle+.416*reach;
        if(look.flag){
            // Jerboas carry the forepaws high against a rising chest.
            for(let i=4;i<=7;i++){
                const t=(i-3)/5;
                profile[i][1]=mix(profile[3][1],profile[8][1],smooth(t));
                profile[i][2]=mix(r,b,t)*(.97-.093*Math.sin(t*Math.PI));
            }
        }
    }
    const join=compact||look.hoof||!look.vest&&["cub","runner","alpha"].includes(look.frame??"cub")
        ?haunch(s,frame,profile,low?2:5,spine,24,compact||look.boar):null;
    // At a short waist, a high knee lifts the coat underneath the
    // waistband. Gather the coat first and fade the thigh influence
    // before the sash begins. Keep the seam at the socket intact.
    const gathered=join&&look.sash&&!look.surcoat&&reach<1.5*r;
    const torso=s.sweep("torso",profile.map(([a,h,d,w])=>[a,h+d,a,h-d,w]),join?.weight??spine,{
            sides:36,steps:5,distanceSteps:2,
            // Flatten the part of the undercoat held down by the hood
            // and tunic at the top of the withers.
            opening:join?.opening,
            shape(v){
                join?.flank(v);
                if(gathered){
                    const row=v.paint?v.paint[1]*(profile.length-1):v.t;
                    const held=smooth((row-4.39)/.7)*smooth((6.41-row)/.45);
                    v.d*=1-(compact?.048:.087)*held;
                    v.y=mix(v.y,curve(profile,row)[1],(compact?.062:.1)*held);
                    if(v.lead)v.lead*=1-smooth((row-4.01)/.68);
                }
                if(!look.surcoat)return;
                v.d*=1-.268*armhole(v,frame);
                if((look.barrel||look.quills)&&look.frame==="burrow"&&v.t<7.52){
                    // Hold down the top of the coat behind a tight sash.
                    // The return of the hem covers this part of the flank.
                    const row=v.paint?v.paint[1]*(profile.length-1):v.t;
                    const fit=look.quills?smooth((row-3.82)*1.51)*smooth(7.52-row)
                        :smooth((row-4.12)*1.51)*smooth((5.69-row)*1.8);
                    v.d*=1-.169*fit;
                    v.y=mix(v.y,curve(profile,row)[1],.193*fit);
                    if(v.lead)v.lead*=1-.82*fit;
                }
                if(look.tucked)v.y+=smooth(v.t-4.2)*smooth(11.42-v.t)*Math.max(0,v.c)*.169*chest;
            },
            chart:"coat",blend:v=>look.saddle?smooth((7.16-v.t-.68*v.c)*3)*smooth((v.t-1.29-.551*v.c)*4)
                :join&&look.belly?smooth((.103-v.c+.061*Math.sin(v.t*2.14))/.946)*.742
                :look.belly&&!look.vest?smooth((-v.c-.56+.106*Math.sin(v.t*3.16))/.28):0,
            map:(v,light)=>s.wild(light?look.belly??body:body,.052+.896*v.t/13,
                (look.body?.114:.082)+(look.body?.751:.846)*Math.acos(v.c)/Math.PI),
            stencil:look.crystal?(u,t)=>{
                const vein=(x,y,w,h)=>smooth(5*(1-((u-x+.28*(t-y))/w)**2-((t-y)/h)**2));
                return .226*Math.max(vein(.19,.188,.059,.032),vein(.266,.258,.073,.046),
                    vein(.387,.279,.048,.029),vein(.188,.333,.052,.032));
            }:undefined,
            overlay:look.crystal?v=>[...s.wild("iris",.5+.338*v.c,.053+.851*v.t/13),0]
            :pet.id==="legendary-5"?v=>{
                const p=(v.t-1.25)/5.67;
                const height=.515-.145*Math.sin(8.18*p)+.144*Math.cos(4*p);
                const veil=smooth(4.64*p)*smooth(6*(1-p));
                const value=smooth((.145*veil-Math.abs(v.c-height))*16);
                return [...s.wild("ice fluff",.46+.29*v.c,.036+.071*v.t),value];
            }:body==="meadow spots"?v=>{
                const spot=(z,y,r)=>smooth(2.4*(1-((v.z-z)/r)**2-((v.y-y)/(r*.829))**2));
                const value=Math.max(spot(171,126,9),spot(208,118,8),spot(191,137,9),
                    spot(227,131,10),spot(238,148,8),spot(250,124,7),spot(266,141,8),
                    spot(159,149,7),spot(211,151,10),spot(249,173,8));
                return [...s.wild("chalk",.064+.048*v.t,.46+.37*v.c),value];
            }:undefined,
            groom:look.vest?undefined:{count:low?414:look.armor?621:904,style:(t,c,d)=>t>.54&&t<11.44&&
                // No tufts through the shoulder plates or the armhole.
                (!gathered||t<4.78||t>6.41)&&
                (!cuirass||t<6.13||c<-.415||c>.923)&&
                (!look.surcoat||t<4.19||t>(deep?11.63:10.49))?
                join&&c<-.31?{along:-.86,across:d*.47,length:b*.143,spread:.091,lift:.139}
                :{along:-.89,across:d*.53,length:b*(c<-.45?.27:.22),spread:.186,lift:.216}:null},
        });
    if(look.surcoat){
        tunic(s,look,profile,[[hip,"pelvis"],[middle,"spine"],[arm,"chest"]],frame,kit);
    }else if(look.sash) {
        // Cut the belt from the animal's actual waist sections. Match
        // both the slope and the skin so neither end lifts on a stride.
        const band=(t,k)=>{
            const [z,h,r,w]=curve(profile,t);
            return [z,h+r*k,z,h-r*k,w*k];
        };
        if(look.crossed)crossSash(s,look,profile,[[hip,"pelvis"],[middle,"spine"],[arm,"chest"]]);
        const rows=gathered?
            [band(5.404,.84),band(5.439,1.067),band(5.509,1.073),band(5.709,1.045),
                band(5.827,1.084),band(6.053,1.059),band(6.11,1.052),band(6.137,.843)]:
            [band(5.09,.965),band(5.143,1.069),band(5.2,1.08),band(5.45,1.047),
            band(5.56,1.098),band(5.81,1.073),band(5.86,1.064),band(5.89,.961)];
        s.sweep("sash",rows,v=>bind([[hip,"pelvis"],[middle,"spine"],[arm,"chest"]],v.z),{
            sides:28,steps:3,map:cloth(look.sash,7),
            shape(v){v.z+=(gathered?.36:1)*(3.14*v.c+1.56*v.s*Math.sin(v.t*1.65));},
        });
    }
    const from=z-f*52;
    const ribs=[[from,y-20*f,neck*.49],[from,y+1*f,neck*.83],
        [mix(from,arm,.19),mix(y,ay,.27),neck*.97],
        [mix(from,arm,.48),mix(y,ay,.51),neck*1.084],[arm+neck*.21,mix(y,ay,.79),neck*1.124],
        [arm+neck*.11,ay,neck*1.088],[arm,ay+chest*.55,neck*.6]];
    s.sweep("ruff",ribs.map(([a,h,w])=>[a-w,h,a+w,h,w*.91]),[[.84,"head"],[2.94,"neck"],[5,"chest"]],{
        sides:28,steps:4,distanceSteps:2,map:cloth(locks,6),
        groom:{count:low?193:423,style:(t,c,d)=>t>1.2&&t<5&&c<.49?
            {along:1,across:d*.28,length:.29*neck,spread:.12,lift:.26}:null},
    });
    for(const [side,sign] of [["L",1],["R",-1]]){
        leg(true,side,sign);
        leg(false,side,sign);
    }
    companionFace(s,pet,look);
    mantle(s,pet,look,frame);
    regalia(s,pet,look,frame);
    if(!look.tailless)plume(s,pet,look,frame);
    if(look.frame==="burrow")burrowDress(s,pet,look,frame,profile);
    if(look.reach)earthMantle(s,look,frame,profile);
    if(look.hoof||look.crag)meadowDress(s,pet,look,frame,profile);
    royalDress(s,pet,look,frame,profile);
    return s.finish();

    function leg(fore,side,sign){
        if(look.hoof)return longLeg(s,pet,look,frame,fore,side,sign,fore?null:{join,torso});
        const base=fore?"front":"hind";
        const upper=base+"_upper."+side, lower=base+"_lower."+side, wrist="hock."+side;
        const paw=base+"_paw."+side, anchor=fore?"chest":"pelvis";
        const az=fore?arm:hip, h0=fore?ay:hy;
        const x=sign*frame.paw[fore?0:1];
        const scale=fore&&frame.foreFloor?frame.hand:frame.leg, p=fore?frame.hand??frame.foot:frame.foot;
        const ankle=fore?az+17:az-frame.length;
        const heel=fore?0:look.flag?43:look.hops?22:14*scale;
        const floor=fore?frame.foreFloor??380:380;
        const sole=floor-25*p;
        const key=t=>mix(h0,sole,t);
        const joint=(name,parent,a,t)=>s.joint(name,parent,a,key(t),x);
        joint(upper,anchor,az,0);
        joint(lower,upper,fore?az-14*scale:az-4*scale,fore?.51:.352);
        if(!fore)joint(wrist,lower,ankle-heel,.665);
        joint(paw,fore?lower:wrist,ankle,1);
        const shape=fore?[
            [az,-.351,15,12],[az,-.194,35,26],[az,.021,42,32],[az-5,.217,39,31],
            [az-12,.391,32,26],[az-13,.496,27,22],[az-9,.58,24,20],
            [az+2,.726,21,18],[az+9,.872,17.6,16.2],[ankle,1,17,17],[ankle+6,1.067,12,13],
        ]:[
            [az-13,-.28,14,12],[az-9,-.15,37,27],[az-3,.03,49,34],[az+3,.18,47,32],
            [az+2,.29,44,30],[az-8,.376,37,26],[mix(az,ankle,.644),.49,27,22],
            [ankle-4,.578,23,19],[ankle-12,.662,20,17],[ankle-12,.775,16.5,16],
            [ankle-5,.92,16,15.6],[ankle,1,17,17],[ankle+4,1.064,13,13],
        ];
        if(!fore&&(look.flag||look.hops)){
            const extension=heel-14*scale;
            shape[6][0]-=.46*extension;
            shape[7][0]-=.82*extension;
            shape[8][0]-=extension;
            shape[9][0]-=.718*extension;
            shape[10][0]-=.238*extension;
        }
        const skin=fore?[[0,anchor],[1.98,upper],[4.23,upper],[5.96,lower],[8.98,lower],[10,paw]]:
            [[0,anchor],[2,upper],[3.66,upper],[5.4,lower],[6.49,lower],[8.02,wrist],[10,wrist],[11.26,paw]];
        const sewn=look.crescent||look.beak||look.sting;
        if(sewn){
            // Round the fetlock before the heel takes the animal's weight.
            // Both sides of this ring turn with the whole foot.
            shape[shape.length-3]=[ankle-6.7*p,1-(fore?28:22.6)*p/(sole-h0),16.46,16.65];
            shape[shape.length-2]=[ankle-2.87*p,1-(fore?13.3:10.8)*p/(sole-h0),16.7,16.9];
            skin.at(-2)[0]=fore?7.54:9.51;
            skin.at(-1)[0]=fore?10:12;
            shape[shape.length-1]=[ankle+1.13*p,1,18.73*p/scale,18.38*p/scale];
        }
        const spots=(fore?look.fore:look.hind);
        const fur=spots??look.body??look.coat;
        const row=([a,t,d,w],i)=>{
            const tilt=fore?0:[0,0,0,.04,.157,.45,.63,.51,.163,0,0,0,0][i];
            const diff=scale*d*tilt*(compact?.757:1);
            return [a-d*scale,key(t)-diff,a+d*scale,key(t)+diff,w*scale,x*(i===0?.59:i===1?.89:1)];
        };
        const panel=fore?"fore":"hind", last=shape.length-1;
        const edge=fore?5:6, turn=edge+.584;
        const limb=shape.map(row);
        // The fitted cloth replaces the covered skin. Use the exact same
        // section, joint weights and vertex order on either side of the
        // cloth/skin seam, even as the hock curls up against the thigh.
        const exposed=look.vest?[curve(limb,turn),...limb.slice(edge+1)]:limb;
        const station=t=>look.vest?(t<1?mix(turn,edge+1,t):edge+t):t;
        const bindLeg=look.vest||sewn?v=>bind(skin,station(v.t)):skin;
        const thigh=!fore&&join?join.leg(side,limb,skin):null;
        const insignia=join?legStencil(look,fore):null;
        const wound=!!(look.wrap||look.armor);
        function underWrap(v){
            thigh?.shape(v);
            // Keep fur under the folds, including on a short wrist where
            // the top of a paw rotates into the last band on the return.
            const t=station(v.t);
            const k=1-.157*smooth((t-(fore?6.22:7.91))*2.2)*smooth(((fore?8.99:10.66)-t)*2.43);
            v.z=v.cz+(v.z-v.cz)*k;
            v.d=v.lateral+(v.d-v.lateral)*k;
        }
        const weight=thigh?.weight??bindLeg;
        const legSection=s.sweep(upper,exposed,sewn?v=>v.t===last?[[paw,1]]:weight(v):weight,{
            openEnd:!!sewn,openStart:!!(look.vest||thigh),shape:wound?underWrap:thigh?.shape,
            sides:24,steps:4,distanceSteps:2,chart:side==="L"?panel:undefined,
            unroll:join?{key:panel,reverse:side==="R",extra:sewn?3:0}:undefined,
            // The opposite thigh sits in the shadow of the belly. Leave
            // light on the hock and paw where they emerge on the stride.
            tone:join?(u,t)=>1-smooth((u-.49)*6)*smooth((1-u)*5.4)*smooth((.78-t)/.48)*smooth(t*7)*.299:undefined,
            blend:v=>v.anchor?smooth((4.4-v.t)/3.95):
                look.socks?smooth((station(v.t)/last-look.socks+.041*Math.cos(5*v.a))/.064):
                look.foot?smooth((station(v.t)/last-.68+.092*Math.sin(14*v.a))/.143):0,
            map:(v,light)=>{
                const u=Math.acos(v.c)/Math.PI, t=station(v.t)/last;
                if(side==="R"&&!join)return s.chart(panel,u,v.t/(exposed.length-1));
                if(v.anchor&&light){
                    const [across,along]=v.anchor.paint;
                    const offset=across+v.t*.072;
                    return s.chart("coat",Math.min(.975,offset),along);
                }
                const h=spots&&!light ? 1-Math.abs((.43+2.39*t)%2-1) : t;
                if(sewn&&t>.781){
                    const [a,b]=padPaint(v,x,floor,p), k=smooth((t-.781)/.219);
                    return s.wild(fur,mix(.06+.88*u,a,k),mix(.037+.924*h,b,k));
                }
                return s.wild(light?look.foot??fur:fur,.06+.88*u,.037+.924*h);
            },
            stencil:insignia?(u,t)=>u>.5?0:insignia(2*u,t):undefined,
            overlay:v=>coatMark(s,look,v,station(v.t)/last,fore,insignia),
            groom:look.vest?undefined:{count:low?90:look.armor?107:245,style:(t,c,l)=>(!wound||t<(fore?6.49:8.12))&&t>(fore&&(look.surcoat||cuirass)?3.41:.52)&&t<shape.length-2.3&&c<.39
                ?thigh&&t<4.14?sign*l<-.07?null:{along:.94,across:l*.34,length:8*scale,spread:.105,lift:.14}
                :{along:.96,across:l*.31,length:scale*(t>5?8:16),spread:.163,lift:.236}:null},
        });
        thigh?.stitch(legSection,torso);
        if(fore&&look.surcoat)shortSleeve(s,look,limb,skin);
        if(look.vest){
            const clothRows=shape.slice(0,edge+1).map(([a,t,d,w],i)=>{
                const ease=i<2?1.21:1.126;
                return row([a,t,d*ease+2,w*(ease+.035)+2],i);
            });
            // The five extra rings turn back on the same small stretch
            // of leg. Sample the leg's local slope and its bone weights
            // there so the hem cannot slide down to the wrist.
            const hem=[[0,1.23],[.096,1.215],[.243,1.356],[.486,1.334],[.57,1.26],[turn-edge,1]];
            for(const [t,k] of hem.slice(1)){
                const [a,y,b,h,w,d]=curve(limb,edge+t);
                const dz=(k-1)*(b-a)/2, dy=(k-1)*(h-y)/2;
                clothRows.push([a-dz,y-dy,b+dz,h+dy,w*k,d]);
            }
            const seam=t=>t<=edge?t:edge+curve(hem,t-edge)[0];
            s.sweep("sleeve",clothRows,v=>bind(skin,seam(v.t)),{
                openEnd:true,sides:24,steps:3,distanceSteps:2,map:cloth(look.vest,edge+5),
                shape(v){
                    const hang=smooth(v.t-1.18)*smooth(edge+.1-v.t);
                    const crease=.054*hang*Math.sin(4.66*v.t+.91*v.c+1.22*v.s);
                    v.z+=crease*(v.z-v.cz);
                    v.d+=crease*(v.d-v.lateral);
                },
            });
        }
        if(wound){
            // Sample the actual lower limb, including the slope of its
            // cannon. Every folded hem uses the same blend as its host
            // row so a deep crouch cannot roll the wrap off the ankle.
            const rings=limb, high=fore?6.706:8.384;
            const ankleRow=fore?8.248:10.041;
            const folds=[[.083,.91],[.068,1.132],[.199,1.169],[.341,1.083],
                [.375,1.174],[.52,1.141],[.643,1.106],[.672,1.186],
                [.824,1.147],[.93,1.183],[.993,1.137],[1,.93]];
            const cut=([u,k])=>{
                const t=mix(high,ankleRow,u);
                const [a,h,b,y,w,d]=curve(rings,t);
                const z=(a+b)/2;
                return [z+(a-z)*k,h,z+(b-z)*k,y,w*k,d,t];
            };
            const winding=(path,paint)=>{
                s.sweep("wrap",path.map(cut),v=>bind(skin,v.other[0]),{
                    sides:look.armor?(low?14:18):low?19:24,steps:look.armor||kit?.piping?2:3,distanceSteps:1,
                    shape(v){v.y+=v.s*.026*(key(.9)-key(.52))*Math.sin(v.t*.55+v.a*.97);},
                    split:kit?.piping?v=>v.t<2||v.t>=9:undefined,
                    map:kit?.piping?(v,rim)=>!fore&&!rim?cloth(paint,path.length-1)(v):
                        s.wild(rim?kit.piping:kit.inset,.5+.462*v.c,.049+.082*v.t):cloth(paint,path.length-1),
                });
            };
            winding(look.armor?folds.filter((_,i)=>[0,1,5,9,11].includes(i)):folds,look.wrap??"linen");
            if(look.armor)for(const t of [.046,.856]){
                winding([[t-.03,.94],[t,1.197],[t+.122,1.226],[t+.17,1.032]],"cuirass");
            }
        }
        if(fore)bracer(s,pet.id,side,limb,skin,look.wrap);
        const tone=look.armor ? "cuirass" : look.claws;
        const digits=(!fore?look.hindDigits:null)??look.digits??(look.lug?5:4);
        if(sewn)return sewnPaw(s,paw,x,ankle,floor,p,look.coat,legSection,limb.at(-1),{clawTone:tone,digits});
        pawPad(s,paw,x,ankle,floor,p,look.foot??look.coat,tone,digits,fore&&look.digging,fore&&look.knuckle,wound,look.nails);
    }
}

function legStencil(look,fore) {
    // The first half of this chart spans the outside of the leg.
    // Align the heraldry with the outer faces of the muscles, clear of
    // the shifting folds at the knees and below the shoulder guards.
    const band=(p,w)=>smooth((w-Math.abs(p))/.017);
    const diamond=(u,t,w,h)=>smooth(9*(1-Math.abs(u)/w-Math.abs(t)/h));
    if(look.horns)return (u,t)=>fore?
        diamond(u-.409+.085*(t-.382),t-.382,.082,.118):
        band(t-.323+.61*Math.abs(u-.57),.035)*smooth((.192-Math.abs(u-.57))/.047);
    if(look.crystal)return (u,t)=>{
        // Small lavender inclusions on the outside of the quartz hide.
        const pebble=(x,y,w,h,lean)=>smooth(5*(1-((u-x+lean*(t-y))/w)**2-((t-y)/h)**2));
        return .238*(fore?
            Math.max(pebble(.42,.204,.114,.078,.21),pebble(.64,.277,.101,.062,-.24),
                pebble(.467,.399,.127,.086,-.24),pebble(.29,.325,.06,.039,0)):
            Math.max(pebble(.484,.212,.139,.078,.184),pebble(.713,.279,.079,.054,.216),
                pebble(.543,.359,.101,.06,.18),pebble(.301,.317,.104,.069,.33)));
    };
    if(look.flash)return (u,t)=>{
        const cut=(a,b,k)=>diamond(u-a+k*(t-b),t-b,.148,.121);
        return fore?Math.max(cut(.498,.31,.337),cut(.505,.572,.591),cut(.456,.674,.591)):
            cut(.501,.294,.811);
    };
    if(look.crescent)return (u,t)=>{
        const x=(u-.43+.193*(t-.34))/.138, y=(t-.34)/.129;
        const disc=(x,y)=>smooth(11*(1-x*x-y*y));
        return disc(x,y)*(1-disc(x+.32,y+.26));
    };
    if(look.blind)return (u,t)=>diamond(u-.419+.056*Math.cos(32*t),t-.323,.124,.163);
    if(look.sting&&fore)return (u,t)=>{
        const cut=(a,b,w,h,k)=>diamond(u-a-k*(t-b),t-b,w,h);
        return Math.max(cut(.46,.306,.107,.187,.669),cut(.471,.448,.124,.041,-1.307),
            cut(.495,.539,.077,.168,.79));
    };
}

// Register markings on the outside of each shoulder and thigh. They
// stay in the painted leg chart through every change of knee angle.
function coatMark(s,look,v,t,fore,insignia) {
    const x=v.c;
    let pigment=look.coat, value=0;
    const kite=(a,b,w,h)=>smooth(7*(1-Math.abs(x-a)/w-Math.abs(t-b)/h));
    if(look.bramble&&!fore){
        // Follow the grain over the round hip before turning the fur
        // down the thigh. Both surfaces sample the same patch at rest.
        const {hip:[hip,hy],thigh}=look.measure;
        const ring=3+(v.z-hip+.05*thigh)/(.55*thigh);
        const angle=Math.acos(Math.min(1,Math.max(-1,(hy-.18*thigh-v.y)/thigh)));
        return [...s.wild(pigment,.052+.896*ring/13,.082+.846*angle/Math.PI),smooth((.431-t)/.217)];
    }
    if(insignia){
        // The mask comes from the high resolution stencil in bakeChart.
        pigment=look.crystal?"iris":look.horns?"lacquer":look.sting?"sun crystal":look.blind?"snow lock":"ghost";
    }else if(look.blind){
        pigment="snow lock";
        value=kite(.26+.26*Math.cos(t*39),.281,.462,.189);
    }
    return [...s.wild(pigment,.5+.337*x,.053+.851*t),Math.min(1,value)];
}
