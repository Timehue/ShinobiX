import { sweepPath } from "./trail.mjs";
import { smooth } from "./sculpt.mjs";
import { bow, cloth, guard } from "./companion-silk.mjs";
import { reefDress } from "./reef-dress.mjs";

// The eye is under the lateral ridge. The front of the upper jaw is also
// the socket for a breath attack. Pivot only the lower jaw on an exhale.
export function reefFace(s,d) {
    const look=reefDress[d.id];
    const [ex,ey,,,unit]=d.brow;
    const f=unit*look.scale;
    const [cx,sy,pupil]=look.eyes;
    const round=d.fish&&!d.eel;
    const viper=!!d.horns;
    const small=d.id==="standard-11";
    const height=d.dragon?1.31:round?1.365:small?1.326:d.fish?1.066:1.148;
    const cheek=d.curl?1.132:d.wings?1.064:viper?1.143:d.eel?.906:1;
    const tip=d.wings?58:d.frost?62:d.curl?48:round?34:small?42:d.eel?63:d.crystal?59:56;
    const deepen=d.dragon?(d.curl?1.652:d.frost?1.549:1.581):1;
    const ring=(h,b,z,w)=>[ex+b*f,ey+h*f,ex+z*f,ey+h*f,f*w*cheek];
    const depth=v=>{
        if(!d.dragon)return;
        const h=(v.y-ey)/f;
        // The nasal ridge reaches a hooked tip, with the secondary
        // palate tucked under it. The cheek sits higher than the tip.
        const nose=smooth((v.z-ex-17*f)/(f*(tip-18)));
        const point=smooth((h-13)/7)*nose**2;
        v.y+=f*((deepen-1)*Math.max(0,h)+5.714*point);
        v.d*=1-.127*nose;
    };
    const rows=[
        [-34,-44,-33,4],[-32,-57,-19,21],[-27,-72,-1,32],
        [-21,-79,10,38],[-14,-82,19,42],[-7,-84,28,44],
        [0,-85,tip*.618,45],[6,-84,tip*.791,45],[11,-81,tip*.936,43],
        [16,-76,tip,41],[19,-71,tip,39],[21,-68,tip-.941,37],
        [22,-65,tip-3.1,34],[23,-61,tip-11,29],[23,-43,-16,14],
    ].map(([h,b,z,w])=>ring(Math.min(0,h)*height+Math.max(0,h),b,z,w));
    if(d.dragon)rows.splice(0,rows.length,...[
        [-47,-46,-31,6],[-44,-62,-9,26],[-36,-74,4,36],
        [-29,-81,13,39],[-19,-83,18,42],[-10,-86,24,44],
        [0,-87,30,45],[6,-87,tip*.631,44],[11,-83,tip*.904,43],
        [16,-79,tip,42],[19,-77,tip,39],[21,-71,tip-.416,36],
        [22,-68,tip-2.432,34],[23,-61,tip-11,29],[23,-43,-16,14],
    ].map(row=>ring(...row)));
    const angle=d.dragon?.693:round?.821:small?.843:d.eel?.826:.763;
    if(round) {
        // A round orbit is almost vertical in profile. Preserve this
        // surface across the highlight and the full iris.
        rows.splice(0,rows.length,...[
            [-44,-41,-36,3],[-42,-57,-14,19],[-36,-66,5,30],
            [-29,-74,18,38],[-20,-79,26,42],[-11,-81,30,44],
            [0,-82,32,44.8],[7,-81,33,44],[12,-79,34,43],
            [16,-76,35,41],[19,-73,35,39],[21,-70,34,37],
            [22,-65,31,34],[23,-61,tip-11,29],[23,-43,-16,14],
        ].map(row=>ring(...row)));
    }
    s.sweep("skull",rows,"head",{
        chart:"skull",sides:54,steps:4,distanceSteps:2,
        shape(p){
            const a=Math.acos(p.c), h=(p.y-ey)/f;
            const lid=Math.exp(-(((a-angle)/.393)**2+((h+8+14*(a-angle))/4.84)**2));
            const eye=Math.exp(-(((a-angle)/.263)**2+(h/6.45)**2));
            const swell=round?1.728*eye:(d.dragon?6.229:3.018)*lid-.887*eye;
            // Avoid smearing the pupil forward onto a long snout.
            if(!round) {
                const lift=smooth((a-.142)/.64)*smooth((1.932-a)/.68);
                // An offset restricted to the socket must be zero at
                // the headband, the chin seam and both ends of the skull.
                p.z-=f*lift*(.641*h)*Math.exp(-((h/11.9)**2));
            }
            if(look.band)p.y-=f*4.72*smooth((3.17-p.t)/3.17);
            p.z+=f*p.c*swell;
            p.d+=f*p.s*swell;
            depth(p);
            p.y-=f*smooth((p.t-8)/4)*p.s**2*(d.eel?9:4);
        },
        map(p,side) {
            if(side)return s.wild(look.skin,.5+.43*p.s,.926-.748*p.t/14);
            const a=Math.acos(p.c),h=(p.y-ey)/f;
            const x=cx-Math.min(a*(cx-pupil)/angle,round?122:144);
            const orbit=smooth((a-.293)/.29)*smooth((1.559-a)/.396);
            const width=d.dragon?(h<0?3.105:(d.frost?1.867:2.571))*(1-.179*orbit):round?(h<0?2.953:3.279-.517*(1-orbit)):
                (h<0?3.424:small?3.723:4.68)*(1-(viper||small?.144:.354)*orbit);
            const y=sy+h*width;
            return s.wild("en face",x/362,y/362);
        },
        blend(p){
            const a=Math.acos(p.c);
            return Math.max(smooth((a-(round?1.176:1.139))/.356),
                round?smooth((5.014-p.t)/1.391):smooth((2.84-p.t)/1.712),smooth((p.t-11.53)/1.45));
        },
    });
    const paint=key=>v=>s.wild(key,.494+.418*v.s,.061+.141*v.t);
    const jaw="flow_jaw_C_0_0_0";
    s.joint(jaw,"head",ex-42*f,ey+18*deepen*f);
    const lip=(h,b,z,w)=>ring(h,b,z,w);
    const curveAtSmile=v=>{depth(v);v.y-=f*v.s**2*(d.eel?9:4);};
    s.sweep("upper jaw",[lip(15,-48,tip-14,26),lip(19,-54,tip-7,34),
        lip(21,-54,tip-2.63,36.9),lip(22.231,-49,tip-1.47,36.72),
        lip(22.5,-47,tip-4,34),lip(23,-48,tip-12,26)],"head",{
        sides:34,steps:3,shape:curveAtSmile,map:paint("soot"),
    });
    s.sweep("palate",[lip(20,-46,tip-13,29),lip(22,-48,tip-8,34),
        lip(23,-45,tip-6,31),lip(25,-37,tip-11,25)],"head",{
        sides:26,steps:2,shape:curveAtSmile,map:paint("ruby"),
    });
    if(d.frost){
        // A small overbite, with the longest teeth framing the exhale.
        for(const k of [-1,1])for(let i=0;i<3;i++){
            const base=tip-12-14*i;
            const fang=(q,r)=>[ex+f*(base-2*q*q),ey+f*(28+q*(16-3*i)),f*r,f*r*.829,k*f*(18+i*6.13)];
            s.sweep("fang",sweepPath([fang(0,2),fang(.377,4.61),fang(.861,1.75),fang(1,.177)]),"head",{
                sides:12,steps:3,map:paint("silver throat"),
            });
        }
    }
    const bend=round?1.427:1;
    s.sweep("jaw",[lip(15,-73,tip-16,26),lip(22,-74,tip-5,34),
        lip(23.1,-72,tip-2.91,36),lip(26,-70,tip-3.266,35),
        lip(24+7*bend,-62,tip-9,32),lip(24+12*bend,-51,tip-21,24),
        lip(24+14*bend,-38,-7,12)],jaw,{
        sides:40,steps:3,
        shape(v){
            if(d.frost)v.y+=f*6.11*smooth((v.z-ex+23*f)/(f*77));
            if(!d.eel)return curveAtSmile(v);
            v.y-=f*v.s**2*(9-7.8*smooth((v.t-3)/3));
            v.z-=f*8.113*smooth((-v.c-.04)/.7)*smooth(v.t/4);
        },map:paint(look.chin??look.belly),
    });
    if(look.band)marinerBand(s,look,ex,ey,f,height,cheek);
    if(small||viper)forkedTongue(s,jaw,ex,ey,f,tip,viper);
    if(d.crystal||d.hood||viper)ridges(s,d,look,ex,ey,f,cheek);
    if(d.ocean)tendrils(s,d,look,ex,ey,f,tip);
}

// A narrow pair of raised folds crosses the forehead and tucks in at
// both temples. Keep the free tips off the crest during a head turn.
function marinerBand(s,look,z,y,f,height,cheek) {
    const rows=[
        [-31,-49,-16,19],[-30,-74,3,32],[-27,-79,11,37],
        [-23,-86,17,43],[-19,-88,22,45],[-18,-86,24,45],
        [-16,-88,27,46],[-12,-89,32,48],[-11,-86,31,48],[-12,-78,24,44],
    ].map(([h,b,a,w])=>[z+b*f,y+h*f*height,z+a*f,y+h*f*height,w*f*cheek]);
    s.sweep("headband",rows,"head",{
        sides:52,steps:3,distanceSteps:2,
        shape(v){
            v.y+=f*(1.891*v.s+1.261*Math.cos(3*v.a+v.t*.768)+3.61*Math.pow(Math.max(0,v.c),8))*smooth((v.t-1)/6);
            v.z+=f*(2.614+1.31*Math.sin(v.a*2+v.t*.761))*v.c;
            v.d+=f*(.877+.955*Math.sin(v.a*2+v.t*.641))*v.s;
        },map:cloth(s,look.band,9),
    });
    if(look.plate)guard(s,z+6.4*f,y+4.38*f,f,.572,look.emblem,look.emblem?4.91:0);
    if(look.tie)bow(s,"head",[z-76*f,y-17*height*f,-32*cheek*f],f*.793,
        [look.band,look.band],look.tie,28,-1);
}

function forkedTongue(s,jaw,z,y,f,tip,viper) {
    const at=(u,r,x=0)=>[z+(tip+u)*f,y+f*(22.9+.48*u+.068*u*Math.sin(.23*u)),r*f,.711*r*f,x*f];
    const paint=v=>s.wild(viper?"ruby":"coral fins",.5+.411*v.c,.11+.151*v.t);
    s.sweep("tongue",sweepPath([at(-11,1.41),at(-1,2.1),at(3,2.35),at(12,1.93),at(18,1.43)]),jaw,{
        sides:12,steps:3,map:paint,
    });
    for(const k of [-1,1])s.sweep("tongue tip",sweepPath([at(14,1),at(17,1.312,k*.71),
        at(23,1.12,k*3),at(28,.727,k*5),at(31,.09,k*7)]),jaw,{sides:10,steps:3,map:paint});
}

function ridges(s,d,look,x,y,f,cheek) {
    const spike=(path,key,k,name=d.crystal?"glass fin":"foamy fin")=>{
        const rows=path.map(([z,h,l,r])=>[x+z*f,y+h*f,r*f,r*.784*f,k*l*cheek*f]);
        s.sweep(name,sweepPath(rows),"head",{
            sides:14,steps:3,map:p=>s.wild(key,.501+.424*p.c,.046+.887*p.t/(rows.length-1)),
        });
    };
    for(const k of [-1,1]) {
        if(d.horns) {
            spike([[2,-5,31,4],[-6,-12,34,6],[-18,-28,36,8],[-26,-41,36,6],[-42,-56,35,.19]],look.crest,k,"horn");
            continue;
        }
        for(let j=0;j<4;j++){
            const h=j*8, top=1-j*.31, m=1-.082*j;
            spike([[-3,-14+h,26,3],[-23,-13+h,35,8.13],
                [-47,-14+h-7*top,43,12],[-74*m,-16+h-14*top,53,8.91],
                [-97*m,-26+h-23*top,56,5],[-114*m,-36+h-18*top,53,.13]],
                j%2?look.skin:look.crest,k);
        }
        const high=d.hood;
        spike([[-14,-17,13,9],[-27,-31,18,14],[-48,-47,22,13],
            [-67,-58,24,8],[-86,-65,29,3.69],[-111,high?-125:-69,26,.14]],
            high?look.mane:look.crest,k,high?"horn":"foamy fin");
        if(high){
            spike([[-48,-45,24,5],[-67,-56,27,6],[-92,-64,31,4],[-110,-85,32,.137]],look.mane,k,"horn");
            spike([[35,15,18,2.9],[36,28,21,3.1],[27,54,31,2.72],[-3,72,45,2.337],
                [-42,79,62,1.944],[-73,71,77,1.293],[-93,48,89,.088]],look.crest,k,"whisker");
        }
    }
    if(d.hood||d.crystal)spike([[21,-8,0,5],[5,-19,0,9],[-16,-32,0,12],
        [-32,-47,0,7],[-47,-62,0,.131]],look.crest,1);
}

// Each whisker starts in the cheek and tapers to a hairline. The moon
// pair stream behind the crown. The tidal pair curl back above the fins.
function tendrils(s,d,look,x,y,f,tip) {
    for(const sign of [-1,1]){
        const path=d.flowing?[
            [tip-16,12,12,1.9],[tip-9,18,23,2.26],[tip-7,32,43,2.19],
            [tip-46,54,61,1.83],[-71,66,93,1.46],[-115,49,123,1.287],
            [-161,37,144,.818],[-211,54,157,.097],
        ]:[
            [tip-16,12,12,3.2],[tip-10,17,21,4],[tip-10,29,37,3.972],
            [tip-23,42,51,3.846],[tip-56,62,71,3.344],[-36,69,84,2.564],
            [-55,57,83,1.89],[-51,46,73,1.08],[-37,47,71,.147],
        ];
        const rows=path.map(([z,h,a,r])=>[x+z*f,y+h*f,r*f,r*f,sign*a*f]);
        s.sweep("whisker",sweepPath(rows),"head",{
            sides:12,steps:4,map:v=>s.wild(d.flowing?look.crest:look.skin,.492+.362*v.c,.036+.107*v.t),
        });
    }
}
