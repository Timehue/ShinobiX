import { bind, mix, sculpt, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { padPaint, sewnPaw } from "./paws.mjs";
import { haunch } from "./haunch.mjs";
import { bracer, lames } from "./lames.mjs";
import { lionHead } from "./lion-head.mjs";
import { lionJaw } from "./lion-jaw.mjs";
import { lionMantle, skyWings, fireDragon } from "./lion-mantle.mjs";

// Coordinates share a sole plane. The pelvic and shoulder pivots drive
// the existing four-paw planted gait and all inherited technique clips.
export function greatLion(source, low) {
    const white=source.id==="mythic-15", dy=source.origin[1]-358;
    const pet={...source, regal:true, head:{...source.head,
        eye:[white?526:536,dy+(white?61:106)],scale:white?1.19:1.278}};
    const s=sculpt(pet,low);
    const coat=white?"ivory coat":"ochre coat";
    const fur=(v,n)=>s.wild(coat,.177+.483*Math.acos(v.c)/Math.PI,.101+.711*v.t/n);
    const joint=(name,parent,z,y,d)=>s.joint(name,parent,z,y+dy,d);
    joint("pelvis","root",218,174);
    joint("spine","pelvis",307,169);
    joint("chest","spine",410,164);
    joint("neck","chest",431,125);
    s.joint("head","neck",457,pet.head.eye[1]+6);
    joint("scarf","neck",464,177);
    const ribs=[[149,175,188,12],[159,144,213,39],[177,129,229,54],[211,119,239,63],
        [244,114,234,62],[274,116,223,54],[304,113,222,53],[339,108,234,59],
        [382,101,246,70],[413,95,249,74],[441,96,239,67],[466,122,220,48],[483,152,192,26],[488,166,181,8]];
    const spine=v=>bind([[222,"pelvis"],[316,"spine"],[409,"chest"]],v.z);
    const profile=ribs.map(([z,t,b,width])=>[z,dy+(t+b)/2,(b-t)/2,width*(white?1:1.105)]);
    const hip=haunch(s,{hip:[218,174+dy],thigh:white?61:68},profile,low?2:5,spine,24,false);
    const torso=s.sweep("torso",profile.map(([z,y,h,w])=>[z,y+h,z,y-h,w]),hip.weight,{
            sides:36,steps:5,opening:hip.opening,shape:hip.flank,map:v=>fur(v,13),
            groom:{count:low?372:835,style:(t,c,l)=>t>.83&&t<11.2&&c<.79
                ? {along:-.75,across:.49*l,length:c<-.56?19:13,lift:.193,spread:.18} : null},
        });
    for (const [side,sign] of [["L",1],["R",-1]]) {
        limb(true,side,sign);
        limb(false,side,sign);
    }
    if(!white)lames(s,pet,{shoulder:[408,dy+163],chest:79,paw:[51],leg:1.18});
    // The two ends of the last tail segment remain inside the moving
    // tuft. The fringe alone carries the delayed secondary joint.
    const trail=white
        ? [[205,163,15],[166,189,13],[132,233,10],[100,269,9],[65,297,9],
            [32,311,10],[9,305,10],[-2,284,12],[1,266,7],[13,251,.3]]
        : [[198,166,19],[154,182,15],[116,213,14],[77,238,13],[40,238,13],
            [12,216,14],[4,184,19],[18,155,23],[43,137,18],[54,118,10],[49,96,.24]];
    const chain=[[0,"pelvis"],[1,"tail_1"],[3,"tail_2"],[5,"tail_3"]];
    const curl = i => white ? 0 : [0,-7,-27,-57,-89,-116,-132,-141,-151,-155,-159][i];
    for(let i=1;i<=3;i++)joint("tail_"+i,i===1?"pelvis":"tail_"+(i-1),...trail[2*i-1].slice(0,2),curl(2*i-1));
    s.sweep("tail",sweepPath(trail.map(([x,y,r],i)=>[x,y+dy,r,r,curl(i)])),chain,{
        sides:16,steps:4,distanceSteps:3,map:v=>fur(v,trail.length-1),
    });
    for(let i=-3;i<=3;i++){
        const a=i/3, offset=i%2===0?-9:4;
        const path=white?[[24,310,4],[4,304,12],[-9,280,16],[-6,259,13],[9,243,6],[32,235,.16]]
            :[[40,238,8],[12,216,18],[4,184,30],[18,155,34],[43,137,26],[54,114,15],[45,86,.16]];
        const plume=path.map(([x,y,r],j)=>{
            // Grow the split from inside the tail, then let the two
            // banks part. Keep the first span on the same chain.
            if(white)return [x+a*3.2*j+offset*Math.sin(j/3),
                y+dy+j*3.2*a*a-10*Math.cos(i*2.7)*j/5,r,r*.91,i*(j===0?.89:3.8+.445*j)];
            const wave=smooth((j-1)/4.32);
            const bow=[-48,11,-32,0,31,-26,15][i+3];
            const end=[49,37,17,-14,8,29,47][i+3];
            const split=bow*wave+13.38*Math.sin(1.264*j+.852*i)*wave;
            const taper=1-.173*a*a*wave;
            return [x+split,y+dy+end*wave,r*taper,r*taper*.878,
                curl(4+j)+i*(.731+7.44*wave)-9*wave];
        });
        s.sweep("brush",sweepPath(plume),white?"tail_3":[[-1,"tail_2"],[1,"tail_3"]],{
            sides:10,steps:3,
            map:v=>s.wild(white?"ivory locks":i%3===0?"fire fan":"sunfire",
                .49+.41*v.s,white?v.t/5:1-v.t/6),
            groom:{count:43,style:t=>t>1&&t<3.99?{along:1,across:a*.21,length:19,lift:.185}:null},
        });
    }
    lionHead(s,pet);
    lionMantle(s,pet,white,dy);
    if(white) skyWings(s,dy);
    else fireDragon(s,dy);
    return lionJaw(s, pet, s.finish());

    function limb(fore,side,sign){
        const id=fore?"front":"hind";
        const high=id+"_upper."+side, lower=id+"_lower."+side, foot=id+"_paw."+side;
        const parent=fore?"chest":"pelvis";
        const hock="hock."+side;
        const x=sign*(fore?(white?45:51):(white?37:42));
        const z=fore?418:153;
        const power=(white?1:1.18)*(fore?1:.9);
        joint(high,parent,fore?410:218,fore?164:174,x);
        joint(lower,high,fore?390:216,fore?247:231,x);
        if (!fore) joint(hock,lower,145,284,x);
        joint(foot,fore?lower:hock,z,330,x);
        const profile=fore?
            [[405,111,16,15],[411,139,37,29],[410,169,48,37],[405,201,45,35],
                [397,233,37,31],[393,248,30,26],[401,263,26,24],[411,283,24,22],
                [414,301,21,21]]:
            [[207,126,16,13],[209,155,39,30],[213,183,56,38],[215,208,51,37],
                [211,229,43,34],[195,244,37,28],[168,264,29,25],[150,280,25,23],
                [146,290,22,21],[148,304,20,19]];
        const skin=fore?[[0,parent],[2.5,high],[4,high],[6.36,lower],[7.62,lower],[10,foot]]
            : [[0,parent],[2.1,high],[3,high],[5.3,lower],[6,lower],[8.25,hock],[9.21,hock],[11,foot]];
        const p=(white?1.206:1.36)*(fore?1:.94);
        const end=fore?10:11, floor=358+dy;
        const limb=profile;
        if(fore)limb[8]=[z-6.3*p,358-48*p,20.62,20.38];
        else limb[9]=[z-6.2*p,358-46.5*p,20.11,19.65];
        limb.push([z-2.46,358-35*p,18.63,18.86],
            [z+1.24*p,358-25*p,18.92*p/power,18.54*p/power]);
        const rings=limb.map(([a,b,r,w],i)=>[a-r*power,b+dy,a+r*power,b+dy,w*power,x*(i===0?.66:1)]);
        const thigh=fore?null:hip.leg(side,rings,skin);
        const weight=v=>v.t===end?[[foot,1]]:thigh?thigh.weight(v):bind(skin,v.t);
        const section=s.sweep(high,rings,weight,{
            sides:24,steps:4,distanceSteps:2,openStart:!fore,openEnd:true,shape:thigh?.shape,
            map(v){
                const base=fur(v,end);
                if(v.anchor){
                    const hip=fur(v.anchor,13), k=smooth(v.t/4.62);
                    return base.map((a,i)=>mix(hip[i],a,k));
                }
                if(v.t<=end-2.43)return base;
                const toe=s.wild(coat,...padPaint(v,x,floor,p)), k=smooth(1-(end-v.t)/2.43);
                return base.map((a,i)=>mix(a,toe[i],k));
            },
            groom:{count:low?162:291,style:(t,c,l)=>t>.8&&t<(fore?6.24:end-1.17)&&c<.3
                ? {along:1,across:l*.41,length:t>6?11:15,spread:.173,lift:.24}:null},
        });
        thigh?.stitch(section,torso);
        if(fore)bracer(s,pet.id,side,rings,skin);
        sewnPaw(s,foot,x,z,floor,p,coat,section,rings.at(-1),{clawTone:white?null:"horn core"});
    }
}
