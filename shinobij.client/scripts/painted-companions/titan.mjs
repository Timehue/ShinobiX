import { summitDress } from "./summit-dress.mjs";
import { crestBand, highWrap, summitScarf } from "./summit-silk.mjs";
import { sculpt, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { branch, pair, walkBody } from "./walker.mjs";
import { forest } from "./canopy-crown.mjs";

function mask(s,d) {
    const [z,y,r]=d.crown;
    const look=summitDress[d.id];
    const [cx,cy,px]=look.eye;
    const stone=d.stone,young=d.treant;
    const rows=[[-1.34,-.137,.021,.042],[-1.295,-.142,.331,.401],[-1.168,-.126,.631,.731],
        [-1.009,-.122,.801,.89],[-.784,-.136,.96,.99],[-.636,-.114,.989,1.05],
        [-.487,-.1,1.019,1.059],[-.27,-.07,1.023,1.051],[-.139,-.063,.974,1.013],
        [.036,-.028,.933,.986],[.197,.008,.966,1.013],[.34,.052,.923,.942],
        [.463,.083,.86,.85],[.604,.109,.836,.773],[.727,.13,.741,.631],[.832,.163,.693,.502],
        [.893,.219,.497,.31],[.932,.231,.099,.122]];
    // Sculpt the eye sockets, cheek planes, brow and jaw before projecting
    // the frontal painting. Keep the lids clear of the profile seam.
    if(stone)rows.splice(9,9,[.024,-.034,.949,1.012],[.146,-.009,.969,1.045],
        [.308,.042,.997,1.013],[.439,.064,.958,.959],[.529,.086,.888,.913],
        [.597,.127,.897,.889],[.753,.183,.829,.814],[.873,.247,.657,.597],[.94,.31,.336,.364],[.971,.33,.099,.138]);
    s.sweep("skull",rows.map(([h,c,w,l])=>[z+r*(c-w),y+r*h,z+r*(c+w),y+r*h,r*l]),"head",{
        chart:"skull",sides:72,steps:4,distanceSteps:2,
        shape:p=>{
            const x=Math.abs(p.d)/r,t=(p.y-y)/r;
            const bump=(a,b,w,h)=>Math.exp(-(((x-a)/w)**2+((t-b)/h)**2));
            if(stone){
                const brow=.099*bump(.466,-.129,.394,.113);
                const eye=.084*bump(.412,.008,.302,.14);
                const jaw=.079*bump(.274,.673,.43,.159);
                const lip=.042*bump(.253,.522,.583,.053);
                const ridge=.109*bump(.049,.31,.399,.279);
                const cheek=.132*bump(.701,.237,.236,.164);
                const band=.095*smooth((-.092-t)/.128)*smooth((t+1.028)/.281);
                p.z+=r*(smooth((p.c-.014)/.764)*(brow-eye+jaw-lip+ridge+cheek+.309*(1-p.c))-p.c*band);
                p.d-=r*band*.549*p.s;
                return;
            }
            const orbit=.053*bump(.436,.027,.199,.111);
            const nose=(young?.054:.176)*bump(0,.228,.159,.208);
            const brow=.079*bump(.472,-.191,.401,.117);
            const cheek=.106*bump(.649,.196,.252,.207);
            p.z+=r*smooth((p.c-.028)/.755)*(nose+brow+cheek-orbit+.25*(1-p.c));
            if(young)p.z-=r*.121*x;
        },
        map:(p,back)=>{
            const t=(p.y-y)/r,a=Math.acos(p.c);
            if(stone){
                // Register the gold fissure at the cheekbone on both
                // paintings. The eye and the mouth stay on the front.
                const x=back?161+(p.c>0?273:156)*p.c:cx-(cx-px)*Math.sin(a)/Math.sin(.434);
                const corner=smooth((a-.456)/.513);
                const taper=corner*(t<0?52*smooth((-t-.268)/.622):92*smooth((t-.517)/.36));
                const height=(t<0?221:305)-taper;
                return s.wild(back?"profile":"en face",x/627,(cy+t*height)/627);
            }
            if(back)return s.wild(look.skin,.058+.884*a/Math.PI,.051+.052*p.t);
            const w=(cx-px)*Math.sin(a)/Math.sin(young?.494:.487);
            const vertical=t<0?(young?149:114):d.frost?164:138;
            return s.wild("en face",(cx-w)/362,(cy+t*vertical)/362);
        },
        blend:p=>stone?smooth((Math.acos(p.c)-.872)/.286):
            Math.max(smooth(((young?.657:.509)-p.c)/(young?.204:.388)),smooth((3.866-p.t)/2.157),smooth((p.t-15)/1.633)),
        overlay:stone?p=>{
            const a=Math.acos(p.c);
            const grain=s.wild(look.skin,.06+.881*a/Math.PI,.049+.049*p.t);
            return [...grain,Math.max(smooth((a-1.835)/.602),smooth((4.435-p.t)/1.984),smooth((p.t-15.2)/2.059))];
        }:null,
    });
    if(stone||young)crestBand(s,d);
    if(young)highWrap(s,d);
    for(const [side,sign] of pair){
        if(stone)continue;
        s.joint("ear."+side,"head",z-.136*r,y-.106*r,sign*r*.71);
        const point=(a,b,c,w)=>[r*a*sign,y+r*b,z+r*c,r*w];
        branch(s,"ear",[point(.638,.122,-.16,.114),point(.959,-.059,-.031,.261),
            point(1.201,-.22,-.099,.232),point(1.38,-.389,-.132,.14),point(1.61,-.662,-.278,.004)],
            [[0,"head"],[1,"ear."+side]],
            p=>s.wild(look.edge,.498+.374*p.c,.063+.216*p.t),
            {sides:18,steps:4});
    }
}

function beard(s,d) {
    const look=summitDress[d.id];
    const [z,y,r]=d.crown;
    const cold=d.frost;
    const lock=(t,w,i)=>[z+r*(.793+.731*t-.197*t*t+.119*Math.sin(5.6*t+i*.61)-.161*Math.abs(i)),
        y+r*(.343+(cold?1.091:1.63)*t-.183*t*Math.abs(i)),r*w,r*w*1.216,
        i*r*(.173+.164*t)];
    for(const i of [2,-2,1,-1,0]){
        const strand=(t,w)=>lock(t,w*(cold?.81:1),i);
        s.sweep("beard",sweepPath([strand(0,.121),strand(.148,.291),strand(.33,.331),
            strand(.486,.309),strand(.671,.221),strand(.821,.123),strand(1,.008)]),"head",{
            sides:16,steps:3,map:p=>s.wild(look.edge,.524+.416*p.c,.051+.145*p.t),
        });
    }
    for(const [,sign] of pair){
        for(let j=0;j<2;j++){
            const row=(t,w)=>[sign*r*(.027+t*(cold?1.03+.096*j:.874+.092*j)),
                y+r*(.363+(cold?.36:.782)*t+.183*Math.sin(3.33*t-1.15)-.072*t**5-.112*j+.133),
                z+r*(1.008+.221*Math.sin(t*5.421)-(cold?.418:.204)*t*t-.176*j*t),r*w];
            branch(s,"whisker",[row(0,.086),row(.117,.179),row(.352,.184),
                row(.612,.143),row(.814,.092),row(.951,.039),row(1,.004)],"head",
                p=>s.wild(look.edge,.49+.387*p.c,.035+.151*p.t),
                {sides:16,steps:4});
        }
        for(let j=0;j<3;j++){
            const point=(t,w)=>[sign*r*(.033+t*(1.06+j*.126)),y-r*(.153+1.117*t+.191*Math.sin(4*t)+.284*j*t),
                z+r*(.911-.969*t*t-.053*j),r*w];
            branch(s,"brow lock",[point(0,.041),point(.153,.159),point(.41,.189),
                point(.69,.134),point(.879,.064),point(1,.005)],"head",
                p=>s.wild(look.edge,.49+.387*p.c,.044+.178*p.t),
                {sides:14,steps:3});
        }
    }
}

function blizzard(s,d) {
    const [z,y,r]=d.crown;
    // Long locks radiate backwards from the temples and over the shoulders.
    for(let ring=0;ring<3;ring++){
        const n=ring===0?11:9;
        for(let i=0;i<n;i++){
            const a=(i/(n-1)-.5)*4.337+.071*ring;
            const wind=Math.sin(2.737*i+1.239*ring);
            const tuft=(t,w)=>{
                const rad=.59+ring*.094+t*(1.33-.157*ring)+.212*Math.sin(t*3.83);
                return [z+r*(.457-.567*ring-(1.96+.429*ring+.261*wind)*t),
                    y-r*(.21+rad*Math.cos(a)+.117*Math.sin(t*6.629+wind)-.063*ring+.594*t*t-.434*ring*t**3),
                    r*w*.861,r*w*.76,r*(rad*Math.sin(a)+.159*wind*t+.148*ring*t*t*Math.sin(a))];
            };
            s.sweep("crown lock",sweepPath([tuft(0,.119),tuft(.209,.381),tuft(.38,.417),
                tuft(.612,.386),tuft(.774,.24),tuft(.898,.126),tuft(1,.004)]),"head",{
                sides:16,steps:3,
                map:p=>s.wild(i%4===0?"arctic horn":"rime locks",.48+.377*p.c,.054+.149*p.t),
                streak:i%4===1?[.53,.5]:undefined,
            });
        }
    }
    // Overlap the undersides of the long locks at the nape. The short
    // crystals fan down over the mantle and turn with the head.
    for(let i=-3;i<=3;i++) {
        const a=i/3, edge=Math.abs(a), toss=.17*Math.cos(2.62*i);
        const flow=(t,w)=>{
            const bend=Math.sin(Math.PI*t);
            return [z-r*(.614+(1.542+toss)*t+.428*bend-.18*edge*t),
                y+r*(-.243+(2.241+toss)*t**1.09-.702*bend-.935*edge*t),
                r*w*.712,r*w*1.31,r*a*(.528+.82*t+.513*bend+.298*Math.sin(4.13*t))];
        };
        s.sweep("rime fringe",sweepPath([flow(0,.135),flow(.209,.355),flow(.437,.441),
            flow(.612,.393),flow(.784,.242),flow(.911,.137),flow(1,.004)]),"head",{
            sides:12,steps:3,
            map:p=>s.wild(i%2?"ice panes":"rime locks",.494+.382*p.s,.058+.144*p.t),
        });
    }
    s.sweep("heart",sweepPath([[572,372,21],[599,412,41],[582,453,63],[568,508,46],[558,573,.45]]),
        [[1,"chest"],[4,"spine"]],{sides:10,steps:2,map:p=>s.wild("rime locks",.49+.427*p.c,.081+.211*p.t)});
}

export function titan(pet,low) {
    const s=sculpt(pet,low),d=pet.design;
    walkBody(s,d);
    mask(s,d);
    if(d.stone||d.treant)summitScarf(s,d);
    if(d.frost||d.ancient)beard(s,d);
    if(d.frost)blizzard(s,d);
    if(d.treant||d.ancient)forest(s,d);
    return s.finish();
}
