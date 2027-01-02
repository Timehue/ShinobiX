import { shoulderPlumes } from "./shoulder-plumes.mjs";
import { bind, curve, mix, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { sealFace, sealCollar } from "./sea-face.mjs";
import { whiskers } from "./feline.mjs";
import { elementalMane } from "./elemental-manes.mjs";

// The pelvic girdle is at the end of the trunk. Two short hind limbs
// emerge from it, each spreading into a separate five-lobed paddle.
export function sealStudy(d){
    const pet=study(d);
    const [ex,ey,nx,ny,f]=d.brow;
    const [px,py,mx,my]=d.face;
    const [a,ay,x]=d.arm;
    pet.origin=[(a+d.hip[0])*.5,d.ground];
    pet.head={eye:[ex,ey],nose:[nx,ny],scale:f};
    pet.portrait=[px,py,mx,my,0,0,0,19*f,f];
    pet.fore={x,joint:[a,ay]};
    pet.back=d.back;
    pet.saddle=d.hem;
    pet.charts={chest:[492,383],skull:[526,374],foreL:[192,194],foreR:[192,194],
        hindL:[192,194],hindR:[192,194]};
    return pet;
}

export function paddle(s,d,side,sign,fore,sealCoat=false){
    const parent=fore?"chest":"pelvis";
    const limb=fore?"front_":"hind_";
    const key=p=>limb+p+"."+side;
    const [z,y,x]=fore?d.arm:d.hip;
    const [end,py,tip,wrist,reach]=fore?d.hand:d.fin;
    const [k,ky]=fore?d.elbow:d.ankle;
    const depth=fore?1.65*x:x*.813;
    const floor=d.ground;
    s.joint(key("upper"),parent,z,y,x*sign);
    s.joint(key("lower"),key("upper"),k,ky,sign*x*1.191);
    s.joint(key("paw"),key("lower"),end,py,sign*depth);
    const section=(a,b,r,width,dx)=>[a,b,r,width,dx*sign];
    const arm=[section(z+8,y-6,wrist*.42,wrist*.39,.832*x),
        section(z,y,wrist*(fore?1.217:1.481),wrist*1.311,x),
        section(mix(z,k,.59),mix(y,ky,.52)+(fore?0:wrist*.367),wrist*(fore?1.278:1.483),wrist*1.183,x*(fore?1.111:.624)),
        section(k,ky,wrist*(fore?1.052:1.162),wrist*.938,x*(fore?1.191:.57)),
        section(mix(k,end,.582)-wrist*(fore?0:.39),mix(ky,py,.56),wrist*.848,wrist*.817,mix(x*(fore?1.191:.585),depth,.56)),
        section(end,py,wrist*.683,wrist*.921,depth)];
    const [u,v,w,h]=fore?d.forePaint:d.finPaint;
    const stroke=(t,r,b)=>section(mix(end,tip,t)-wrist*(fore?0:.583)*Math.sin(Math.PI*t),
        mix(py,reach,t)+(fore?1:1.61)*wrist*.141*Math.sin(t*Math.PI),r*wrist,wrist*b,
        depth+(fore?3.41:1.953)*t*wrist);
    const fin=[stroke(.153,.723,1.081),stroke(.341,.649,1.287),stroke(.587,.512,1.361),
        stroke(.78,.461,1.392),stroke(.93,.297,1.173),stroke(1,.141,.776),stroke(1.019,.052,.123)];
    const skin=[[0,parent],[1.321,key("upper")],[3.382,key("lower")],[5.53,key("paw")]];
    const paddle=sweepPath([...arm,...fin]);
    if(fore&&d.id!=="starter-water") shoulderFins(s,d,sign,paddle,skin,wrist);
    s.sweep(fore?"arm":"fluke",paddle,skin,{
        sides:36,steps:4,chart:(fore?"fore":"hind")+side,
        shape:p=>{
            const a=smooth((p.t-5.341)/5.73);
            const ripple=Math.cos(3.7*Math.PI*p.s)*a*smooth((12-p.t)/2.56);
            const flex=.39*wrist*a*(ripple-.318*p.s*p.s);
            if(fore){
                p.z-=flex;
                p.d+=sign*ripple*wrist*.26;
            }else{
                p.z+=17*a+flex*.961;
                p.y+=.83*wrist*smooth((p.t-3)/5)-flex;
                p.d+=a*wrist*.266*p.c;
            }
            p.y+=p.c*wrist*.087*ripple*smooth((12-p.t)/2.71);
            if(fore)p.y=Math.min(p.y,floor);
        },
        map:(p,edge)=>{
            if(sealCoat){
                if(edge)return s.wild(sealCoat==="brine"?"pack ice":"brine",.062+.83*(p.t-4.35)/8,.433+.364*p.s+.069*p.c);
                return s.wild(sealCoat,.548+.36*p.s,.078+.139*p.t+.051*p.c);
            }
            if(edge)return s.flank(u+w*(.916-.113*(p.t-5)-.073*p.c),
                v+h*(.274+.307*p.s+.164*p.c+.034*Math.sin(12*p.s)));
            if(d.ocean)return s.flank(460-p.t*9.214-16.128*p.c,322+19.042*p.t+7.71*p.c);
            if(fore)return s.flank(mix(p.z,p.cz,.271),Math.min(p.y,floor-7));
            return s.cloth(0,.084+.83*(p.t/6),.512+.437*p.c);
        },
        blend:p=>smooth((p.t-4.69)/2.78),
    });
}

// The overlap increases with age. Each guard follows the flipper's own
// curve and weights, including the shoulder during a deep push-off.
function shoulderFins(s,d,sign,path,skin,r) {
    const ice=d.id==="rare-31", lord=d.ocean;
    const faces=ice?["pattern steel","pack ice"]:lord?["blue steel","wave scroll","pattern steel"]:
        ["blue steel","wave scroll"];
    for(let i=faces.length-1;i>=0;i--) {
        const section=(t,w)=>{
            const u=(lord?.752:.696)+(lord?.931:1.111)*i+1.813*t;
            const [a,h,b,y,width,x]=curve(path,u);
            const z=mix(a,b,.5)-r*(.355*t+.127*i);
            const l=mix(h,y,.5)-.214*r*(1-t), span=w*r*(lord?1.616:1.524);
            return [z-span,l-.269*span,z+span,l+.269*span,r*w*.134,
                x+sign*(width+r*(.315+.218*t-.113*i)),u];
        };
        const rows=[section(-.11,.318),section(.026,.846),section(.246,1.05),section(.631,1.031),
            section(.816,.981),section(.909,.87),section(1,.528),section(1.097,.151)];
        s.sweep("tide guard",rows,v=>bind(skin,v.other[0]),{
            sides:20,steps:3,
            shape(v){
                const roll=v.c*v.c;
                v.d-=sign*r*(.936*roll-.137);
                v.y-=r*(.317*roll+.571*v.c*smooth((v.t-1.3)/4));
            },
            split:(v,q)=>v.t>=5||Math.abs(v.c+q.c)>1.861,
            map:(v,rim)=>s.wild(rim?(lord?"gilt":"quicksilver"):faces[i],.503+.448*v.c,.055+.126*v.t),
        });
    }
}

export function seal(pet,low){
    const d=pet.design,s=sculpt(pet,low);
    const [hip,hy]=d.hip;
    const [a,ay]=d.arm;
    const [z,y,r]=d.collar;
    const [ex,level,,,base]=d.brow;
    const f=base*(pet.pace==="pup"?1.268:pet.id==="rare-31"?1.135:1.164);
    const ey=level+(pet.id==="starter-water-r"? 27:0);
    pet={...pet,contour:true,portrait:[...pet.portrait.slice(0,8),f],
        head:{...pet.head,scale:f,eye:[ex,ey],nose:[ex+34*f,ey+14*f]}};
    const mid=mix(hip,a,.473);
    s.joint("pelvis","root",hip,hy);
    s.joint("spine","pelvis",mid,hy);
    s.joint("chest","spine",a,ay);
    s.joint("neck","chest",z,y);
    s.joint("head","neck",ex-39*f,ey+9*f);
    const torso=p=>bind([[hip+26,"pelvis"],[mid,"spine"],[a,"chest"]],p.z);
    // Continue the rib cage directly into the throat. The last flat belly
    // ring rolls through the breastbone and turns up inside the collar.
    const center=ex-46*f;
    const n=pet.back;
    const body=n.slice(0,6).map(([x,top,bottom,w])=>[x,bottom,x,top,w]);
    body.push([a+9,d.ground-8,a-53,n[6][1],n[6][3]],
        [a+47,ay+r*.944,a-42,n[7][1],r*1.188],
        [a+71,ay+r*.316,a-23,y-r*.16,r*1.108],
        [z+r*.934,y+r*.367,z-r*.952,y-r*.387,r*.953],
        [mix(z,center,.52)+r*.657,mix(y,ey,.454)+.33*r,mix(z,center,.52)-r*.81,mix(y,ey,.48)-.361*r,.75*r],
        [ex-19*f,ey+23*f,center-44*f,ey+3*f,f*40],
        [ex-17*f,ey+7*f,center-18*f,ey-16*f,f*23]);
    // Turn the belly up from the contact patch into a continuous breast arc.
    body[5][1] = d.ground + 1;
    body[6][0] = a - r * .27;
    body[6][1] = d.ground - r * .19;
    body[7][0] = a + r * .52;
    body[7][1] = ay + r * 1.29;
    body[8][0] = a + r * .98;
    body[8][1] = ay + r * .56;
    body[10]=[center+r*.825, mix(y,ey,.29)+.39*r,center-r*.938,mix(y,ey,.45)-.32*r,.86*r];
    body[11]=[ex-7*f,ey+32*f,center-29*f,ey+4*f,40*f];
    const coat=pet.id==="starter-water"?"seal white":pet.id==="rare-31"?"brine":"seal spots";
    const skin=[[1,"pelvis"],[3,"spine"],[6.661,"chest"],[8.973,"neck"],[11.817,"head"]];
    s.sweep("torso",body,skin,{
        sides:38,steps:4,chart:"chest",
        shape:p=>{p.y=Math.min(d.ground,p.y);},
        map:(p,chest)=>{
            const angle=Math.acos(-p.c)/Math.PI;
            return s.wild(chest?"seal white":coat,.054+.881*p.t/12+.022*Math.sin(p.a*3),
                .055+.858*angle+.043*Math.cos(.731*p.t));
        },
        blend:p=>Math.max(smooth((p.t-6.591)/3.163),smooth((p.c-.086)/.712)),
        groom:{count:3894,style:(t,c,l)=>t>6.18&&t<11.872?{along:-1.13,across:.457*l,
            length:f*(t<9.41?9:11.3),lift:t<9.4?.266:.414}:null},
    });
    sealCollar(s,pet);
    shoulderPlumes(s,pet,torso);
    for(const [side,sign] of [["L",1],["R",-1]]){
        paddle(s,d,side,sign,true,coat);
        paddle(s,d,side,sign,false,coat);
    }
    sealFace(s,pet);
    elementalMane(s,pet);
    whiskers(s,pet);
    return s.finish();
}
