import { jointGuard } from "./joint-guard.mjs";
import { ridgePlates } from "./dragon-forge.mjs";
import { reefDress } from "./reef-dress.mjs";
import { bind, mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// Contact pivots are at the ankle. A hind leg with a hock also has a
// separate metatarsus, which rolls over the planted toes on a long step.
export function strideLeg(s,d,front,side,sign,body){
    const [z,y,l,k,q,u,v,a,h,reach,width,muscle]=front?d.fore:d.hind;
    const parent=front?"chest":"pelvis",label=front?"front":"hind";
    const upper=label+"_upper."+side,lower=label+"_lower."+side,foot=label+"_paw."+side;
    const hock=!front&&v?"hock."+side:null;
    const x=l*sign,b=d.ground-h*.783;
    s.joint(upper,parent,z,y,x);
    s.joint(lower,upper,k,q,x);
    if(hock)s.joint(hock,lower,u,v,x);
    s.joint(foot,hock??lower,a,b,x);
    const section=(j,g,r,w)=>[j-r,g,j+r,g,w,x];
    const forearm=d.massive?muscle*.873:width*(front?.898:.749);
    const radius=width*(d.massive?.873:front?.686:.627);
    const m=muscle;
    const joint=[section(z,y-.74*m,.34*m,.38*m),
        section(z,y-.433*m,.851*m,.694*m),section(z,y,m,m*.814),
        section(mix(z,k,.448),mix(y,q,.41),m*1.047,m*.82),
        section(mix(z,k,.819),mix(y,q,.81),m*.858,m*.715),section(k,q,.668*m,.611*m)];
    const ax=hock?u:a,ay=hock?v:b;
    const shin=[section(mix(k,ax,.239),mix(q,ay,.288),forearm*1.174,forearm*1.018),
        section(mix(k,ax,.65),mix(q,ay,.675),forearm*.914,forearm*.896),
        section(ax,ay,radius*1.117,radius*1.021)];
    if(hock)shin.push(section(mix(u,a,.217),mix(v,b,.276),radius*.962,radius*.937),
        section(mix(u,a,.694),mix(v,b,.671),radius*.893,radius*.824),section(a,b,radius,radius*.932));
    shin.push(section(a+.047*reach,b+.313*h,.821*radius,.791*radius));
    // Spread the fold over the ankle when a long dragon shin lifts.
    const ankle=d.massive?(hock?[[7.153,lower],[8.637,hock],[10.278,hock],[11.961,foot]]:[[7.092,lower],[8.833,foot]]):
        hock?[[6.413,lower],[9.456,hock],[9.468,hock],[11.999,foot]]:[[6.679,lower],[8.754,foot]];
    const skin=[[0,parent],[2.441,upper],[4.41,upper],[5.803,lower],...ankle];
    // Keep a rounded heel at the end of the sloping shin. Horizontal
    // sections alone collapse to a knife edge if a hock bends deeply.
    const rows=[...joint,...shin];
    if(hock){
        const heel=(z,y,r,t)=>{
            const half=Math.sqrt(r*r-t*t*.82);
            return [z-half,y-t,z+half,y+t,r*.951,x];
        };
        const slope=Math.min(.752,(k-u)/Math.hypot(k-u,v-q)*.91);
        rows[6]=heel(mix(k,u,.257),mix(q,v,.291),forearm*1.118,forearm*slope);
        rows[7]=heel(mix(k,u,.618),mix(q,v,.66),forearm*1.109,forearm*slope);
        rows[8]=heel(mix(u,a,.061),v,radius*1.174,radius*slope*.426);
        if(!d.massive){
            rows[6]=heel(mix(k,u,.269),mix(q,v,.298),forearm*1.023,forearm*slope*.932);
            rows[7]=heel(mix(k,u,.603),mix(q,v,.629),forearm,forearm*slope*.851);
            rows[8]=heel(u+.114*(k-u),v+.032*(b-v),radius*1.044,radius*slope*.319);
            rows[9]=heel(mix(u,a,.311),mix(v,b,.414),radius*.931,-.074*radius);
        }
    }
    const attachment=body&&(front?body.shoulder:body.hip).leg(side,rows,skin);
    const sectionLeg=s.sweep(upper,rows,attachment?.weight??skin,{
        sides:attachment?24:32,steps:4,openStart:!!attachment,
        shape:p=>{
            if(attachment&&p.t<6)return attachment.shape(p);
            const grain=Math.sin(6.04*p.a+.996*p.t)*Math.sin(.786*p.t)*(d.massive?.097:.039*smooth(p.t-6));
            p.z+=(p.z-p.cz)*grain;
            p.d+=(p.d-x)*grain;
            if(d.massive&&front)p.d+=sign*m*.309*Math.sin(.396*p.t);
        },
        split:d.massive&&!d.lava&&front?p=>p.t>=5:null,
        map:(p,lower)=>{
            const look=reefDress[d.id];
            const key=lower?look.mane:look.skin;
            const moss=d.massive&&!d.lava&&front;
            const t=moss?(lower?(p.t-5)/4:p.t/5):p.t/(rows.length-1);
            if(p.anchor){
                const [u,w]=p.anchor.paint;
                const light=smooth(p.t/5.86);
                return s.wild(key,mix(.026+.945*w,.036+.926*Math.acos(p.c)/Math.PI,light),
                    mix(.047+.89*u,.047+.903*t,light));
            }
            return s.wild(key,.036+.926*Math.acos(p.c)/Math.PI,.047+.903*t);
        },
    });
    attachment?.stitch(sectionLeg,body.torso);
    const trim=reefDress[d.id].bracer;
    if(front&&trim)jointGuard(s,"dragon cuff",rows,skin,trim,d.massive?5.817:5.93,7.471,
        t=>d.massive?sign*m*.309*Math.sin(.396*t):0,d.massive?1.244:.828,d.massive?.122:0,
        d.massive?{sign,stone:reefDress[d.id].crest}:null);
    if(d.massive){
        // Wide, load-bearing shoulders overlap the shins. Let the
        // rounded cap turn with the upper arm as the hand plants.
        const cap=(g,z,r,w)=>section(z,g,m*r,m*w);
        const look=reefDress[d.id];
        const cx=mix(z,k,.121);
        const sectionAt=(h,r,w)=>{
            const row=cap(y+h*m,mix(cx,k,Math.max(0,h)*.436),r,w);
            if(front)row[5]+=sign*m*.192;
            return row;
        };
        const capRows=[sectionAt(-.994,.27,.273),sectionAt(-.82,.69,.67),
            sectionAt(-.46,1.019,.91),sectionAt(.026,1.154,1.051),
            sectionAt(.442,1.085,.914),sectionAt(.711,.916,.821),sectionAt(.848,.523,.517)];
        const capBones=[[0,parent],[3,upper]];
        if(front&&look.strata)ridgePlates(s,capRows,capBones,look.strata,m,sign,d.lava);
        s.sweep("shoulder plate",capRows,capBones,{
                sides:30,steps:4,
                shape:v=>{v.y-=v.c*m*.194;},
                map:p=>s.wild(look.skin,.051+.91*Math.acos(p.c)/Math.PI,.033+.151*p.t),
            });
    }
    clawFoot(s,d,foot,x,a,h,reach,width);
}

export function clawFoot(s,d,foot,x,a,h,reach,width){
    const floor=d.ground;
    const bottom=floor+h*.027;
    const row=(u,w,t)=>{
        const z=a+u*reach;
        return [z,bottom,z,floor-h*t,w*width,x];
    };
    const look=reefDress[d.id];
    const paint=p=>s.wild(d.massive?look.belly:look.skin,.499+.437*p.c,.053+.214*p.t);
    const sole=p=>{p.y=Math.min(floor,p.y);};
    s.sweep("pad",[row(-.429,.363,.519),row(-.307,.696,.991),row(-.073,.853,1.267),
        row(.123,.968,.989),row(.359,1,.814),row(.572,.774,.637),row(.631,.348,.41)],foot,{
        sides:24,steps:3,shape:sole,map:p=>s.wild(look.skin,.479+.412*p.c,.056+.149*p.t),
    });
    const count=d.massive?4:3;
    for(let i=0;i<count;i++){
        const j=(i-(count-1)*.5)*(d.massive?.796:1);
        const tip=(t,w,r,gap)=>{
            const z=a+(t-.091*Math.abs(j))*reach;
            return [z,bottom,z,floor-r*h,w*width*(d.massive?.878:1),x+j*gap*width];
        };
        const toe=[tip(.236,.242,.427,.494),tip(.421,.379,.739,.628),tip(.613,.408,.826,.721),
            tip(.719,.354,.722,.754),tip(.799,.183,.51,.769)];
        s.sweep("toe",toe,foot,{sides:16,steps:2,shape:sole,map:paint});
        const clawWidth=d.massive?.914:d.biped?.757:.889;
        const claw=(t,r,y,u)=>[a+(t-.091*Math.abs(j))*reach,floor-h*y,r*h,r*h*clawWidth,x+j*u*width];
        s.sweep("claw",sweepPath([claw(.627,.176,.429,.747),claw(.738,.289,.433,.749),
            claw(.876,.194,.376,.803),claw(.971,.101,.232,.826),claw(1,.013,.058,.834)]),foot,{
            sides:14,steps:3,shape:sole,map:p=>s.wild(look.nail,.141+.173*p.t,.472+.392*p.c),
        });
    }
}
