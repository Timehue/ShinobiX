import { sculpt, mix, bind, curve } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { fingers, reptileBody } from "./splay.mjs";
import { shellHead } from "./shell-guard.mjs";
import { lagoonDress } from "./lagoon-dress.mjs";

export function lizard(d) {
    const p=study(d);
    p.origin=[mix(d.hind[0],d.fore[0],.43),d.ground];
    p.charts={skull:[478,287],throat:[245,156]};
    d.cranium=true;
    return p;
}

function frill(s,d,look) {
    const [z,y,,,size]=d.skull;
    const f=size*look.scale;
    if(look.crest)for (let i=-2;i<=2;i++) {
        const u=Math.abs(i);
        const point=(t,r)=>{
            const root=-34-u*13, top=-50+u*6, bend=look.gill?57:49;
            return [z+(root-t*bend)*f, y+(top-(look.gill?39:46)*t*(1-u*.116)+6*Math.sin(5.61*t))*f,
                f*r,f*r*.91,f*i*(19+7*t)];
        };
        const path=[point(-.24,7),point(.12,15),point(.45,14),point(.657,9),point(.86,3.21),point(1,.28)];
        s.sweep("crest",sweepPath(path),"head",{sides:14,steps:3,
            map:p=>s.wild(look.crest,.53+.309*p.c,.89-.154*p.t)});
    }
    if(look.barbs)for(const side of [-1,1])for(let i=0;i<5;i++){
        const spine=(t,r)=>[z-(53+i*6+t*(28+3*i))*f,y+(9+i*5+14*t)*f,r*f,r*f*.647,side*(39-4*i+25*t)*f];
        s.sweep("cheek",sweepPath([spine(0,6),spine(.219,10),spine(.617,8),spine(1,.131)]),
            "head",{sides:14,map:p=>s.wild(look.skin,.581+.215*p.c,.822-.217*p.t)});
    }
    if(look.gill)for(const sign of [-1,1]) {
        const bone=sign===1?"gills.L":"gills.R";
        s.joint(bone,"head",z-72*f,y+12*f,sign*45*f);
        for(let j=0;j<3;j++) {
            const pitch=(j-1)*15;
            const length=66-12*Math.abs(j-1);
            const plume=(t,width)=>[z-f*(68+length*t),y+f*(14+j*8+pitch*t-7*Math.sin(5*t)*t),
                width*f,width*f*.534,sign*f*(44+t*37+11*Math.sin(4*t))];
            const points=[plume(0,6),plume(.17,9),plume(.41,11),plume(.63,9),plume(.93,3),plume(1,.22)];
            s.sweep("gill",sweepPath(points),[[0,"head"],[1.6,bone]],{
                sides:14,steps:4,
                map:p=>s.wild("sunfire",.533+.381*p.c,.071+.161*p.t),
                groom:{count:104,style:t=>t>.51&&t<4?
                    {along:1.62,across:.43,lift:.31,length:12*f,spread:.15}:null},
            });
        }
    }
}

// Offsets from the painting in the last four spans. A thickened tail
// needs room on the inside of its turn so the tip can pass the shaft.
const tips = {
    "standard-6": [[0,0], [0,-2], [-5,-12], [-14,-26], [-14,-34]],
    "standard-28": [[0,0], [-7,-11], [-15,-27], [-9,-36], [9,-28]],
    "standard-22": [[0,0], [-10,5], [-9,25], [3,49], [12,58]],
};

function tailPose(id, t) {
    const u = Math.max(0, (t - .25) / .75);
    const bow = Math.sin(u * Math.PI) ** 2;
    const [z,y]=tips[id] ? curve(tips[id],Math.max(0,12*t-8)) : [0,0];
    switch (id) {
        case "standard-6": return [z-27*bow, y+28*u*u, 1-.24*bow]; // slender desert whip
        case "standard-28": return [z-64*u*u, y-54*bow-102*u*u, 1+.12*bow]; // raised ember
        case "standard-22": return [z+17*bow-33*u*u, y+69*u*u, 1+.29*bow]; // thick, hooked gecko curl
        case "standard-30": return [-19*bow, -13*u*u, 1+.24*bow]; // dorsal paddle
        case "rare-22": return [16*bow-45*u*u, -55*u*u, 1+.29*bow]; // high sail
    }
}

function reptileTail(s,d,preview){
    const look=lagoonDress[d.id];
    const span=d.plume.length-1;
    const points=preview?d.plume.map(([z,y,r,...rest],i)=>{
        const [dz,dy,gain]=tailPose(d.id,i/span);
        return [z+dz,y+dy,r*gain,...rest];
    }):d.plume;
    const stops=[[0,"pelvis"]];
    for(let j=1;j<=5;j++){
        const i=j===1?1:Math.round(1+(j-1)*(span-2)/4);
        s.joint("tail_"+j,j===1?"pelvis":"tail_"+(j-1),...points[i].slice(0,2));
        stops.push([i,"tail_"+j]);
    }
    s.sweep("tail",sweepPath(points),stops,{
        sides:24,steps:3,distanceSteps:preview?3:1,
        shape:p=>{p.d*=1+.03*Math.cos(p.t*9)*(p.t/span);},
        map:p=>s.wild(look.skin,.067+.83*Math.acos(p.c)/Math.PI,.936-.871*p.t/span),
    });
    if(look.cinder||look.gill) {
        // A tapered flame grows out of the final four articulated spans.
        const root=span-3.745;
        for(let i=-2;i<=2;i++) {
            const curl=(t,r)=>{
                const [z,y,base]=curve(points,root+3.245*t);
                const size=look.gill?1.09:1.04,side=Math.abs(i);
                const wave=Math.sin(7.33*t+.968*i)*t, spread=Math.sin(t*2.213);
                return [z+(17*i*spread+wave*29)*size,
                    y-t*size*(92-28*side+10*i)+11*t*wave,
                    r*size,r*.874*size,i*(base*.128+2*spread)];
            };
            const tuft=[curl(0,5),curl(.24,9),curl(.46,18),curl(.646,17),
                curl(.79,10),curl(.92,5.48),curl(1,.41)];
            s.sweep("ember quill",sweepPath(tuft),p=>bind(stops,root+p.t*.541),
                {sides:14,steps:4,map:p=>s.wild("sunfire",.51+.359*p.c,.922-.139*p.t),
                    streak:[.315+.083*i,1,.167,.986]});
        }
    }
    if(d.tailcrest)for(let j=0;j<8;j++){
        const [x,y,r]=points[1+Math.floor(j*.5)];
        const g=j*.5+1;
        const [bx,by]=points[2+Math.floor(j*.5)];
        const z=mix(x,bx,g%1), yy=mix(y,by,g%1);
        const blade=(f,w)=>[z-f*31,yy-r*(.61+.84*f),r*w,r*w*.77];
        s.sweep("ridge",sweepPath([blade(0,.151),blade(.31,.31),blade(.63,.19),blade(1,.015)]),
            ()=>bind(stops,g),{
                sides:10,map:p=>s.wild(look.skin,.5+.407*p.c,.096+.23*p.t),
            });
    }
}

export function crawl(pet,low) {
    const d=pet.design,s=sculpt(pet,low);
    reptileBody(s,pet);
    for(const [side,sign] of [["L",1],["R",-1]]) {
        fingers(s,d,d.fore,side,sign,true,pet.trim);
        fingers(s,d,d.hind,side,sign,false,pet.trim);
    }
    reptileTail(s,d,pet.trim);
    const look=lagoonDress[pet.id];
    shellHead(s,pet,look);
    frill(s,d,look);
    return s.finish();
}
