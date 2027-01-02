import { mix, bind, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { tortoiseDress } from "./carapace-dress.mjs";
import { shell } from "./shell.mjs";
import { shellClothes, shellCuffs, shellHead } from "./shell-guard.mjs";

export function carapace(d) {
    const pet=study(d);
    const [a,b]=d.shell;
    pet.origin=[mix(a,b,.54),d.ground];
    pet.charts={skull:[389,257],throat:[249,176],shell:[344,232]};
    return pet;
}

function tread(s, d, front, side, sign) {
    const look=tortoiseDress[d.id];
    const root=front?"chest":"pelvis";
    const key=front?"front_":"hind_";
    const upper=key+"upper."+side,lower=key+"lower."+side,paw=key+"paw."+side;
    const [z,y,end,left,right,bulk,x]=front?d.fore:d.hind;
    const floor=d.ground, top=floor-.61*bulk;
    const h=top-y;
    const bend=mix(z,end,.61)+(front?-1:1)*bulk*.25;
    const joint=x+bulk*.39;
    s.joint(upper,root,z,y,x*.68*sign);
    s.joint(lower,upper,bend,y+.47*h,joint*sign);
    s.joint(paw,lower,end,top,sign*x);
    const row=(t,a,w,l)=>{
        const Y=y+t*h;
        return [a-w*bulk,Y,a+w*bulk,Y,w*bulk*.92,sign*l];
    };
    const roots=[[0,root],[2,upper],[3,upper],[5,lower],[6,lower],[7.33,paw]];
    const rings=[row(-.36,z,.56,x*.54),row(-.18,z,1,x*.62),row(.09,z,1.16,x*.77),
        row(.32,mix(z,bend,.61),1.05,x*.94),row(.51,bend,1,joint*.94),
        row(.7,mix(bend,end,.68),.934,x*1.08),row(.92,end,.854,x),row(1.17,end,.67,x)];
    shellCuffs(s,look,front,rings,roots);
    s.sweep(upper,rings,roots,{
            sides:24,steps:3,map:p=>{
                const t=Math.min(1,Math.max(0,(p.t-1)/6));
                return s.wild(look.skin,.037+.913*Math.acos(p.c)/Math.PI,.051+.896*t);
            },
            shape:p=>{
                const relief=Math.sin(5*p.a+Math.cos(6*p.t))*.018*bulk;
                p.d+=p.s*relief;p.z+=p.c*relief;
            },
        });
    for(let i=0;i<(look.peak&&!front?2:look.wrap?1:3);i++)for(let j=-1;j<=1;j++){
        const f=(front&&look.cuirass?.116:.187)+i*.165-.033*Math.abs(j);
        const a=f<.51?mix(z,bend,f/.51):mix(bend,end,(f-.51)/.49);
        const shift=.263*j*bulk;
        const line=(t,r)=>{
            const g=f+t*.24;
            const outward=g<.51?mix(.72*x,joint*.957,g/.51):mix(joint*.95,x,(g-.51)*2);
            const depth=sign*(outward+bulk*(.726-.038*i-.204*j*j+.236*t));
            return [a+shift+bulk*(-r+.282*j)-t*.27*bulk,y+h*g,
                a+shift+bulk*(r+.282*j)-t*.27*bulk,y+h*g,.54*r*bulk,depth,g];
        };
        s.sweep("scale",[line(0,.21),line(.27,.335),line(.54,.342),line(.87,.192),line(1,.025)],
            p=>bind(roots,1.68+4.72*p.other[0]),{
                sides:8,steps:1,
                map:p=>s.wild(look.skin,.521+.235*j+.17*p.c,.128+.724*f+.044*p.t),
            });
    }
    const w = bulk;
    const digit=(t,width,rise)=>{
        const a=mix(left,right,.47),b=mix(top,floor,t);
        return [a-(a-left)*width,b,a+(right-a)*width,b,rise*w,x*sign];
    };
    const reach=right-left;
    s.sweep(paw,[digit(-.28,.43,.51),digit(.07,.79,.79),digit(.29,.91,.93),
        digit(.68,1,1),digit(.93,.964,.98),digit(1,.795,.87)],paw,{
        sides:24,steps:2,
        map:p=>s.wild(look.skin,.5+.421*p.c,.069+.174*p.t),
        shape:p=>{p.z+=p.c*.042*reach*Math.cos(4*Math.PI*p.s);},
    });
    const n=3;
    for(let i=0;i<n;i++){
        const u=2*(i+.5)/n-1;
        const start=right-(.213+.24*u*u)*reach;
        const arc=(t,a,r)=>{
            const y=mix(top,floor,a);
            return [start+t*reach*.286,y,bulk*r*1.256,w*r*1.384,x*sign+w*u*(.98+.275*t)];
        };
        const path=[arc(0,.368,.149),arc(.34,.396,.201),arc(.74,.573,.189),arc(.91,.714,.121),arc(1,.94,.02)];
        s.sweep("claw",sweepPath(path),paw,{sides:12,
            map:p=>s.wild(look.claw,.517+.412*p.c,.071+.201*p.t)});
    }
}

export function tortoise(pet,low) {
    const look=tortoiseDress[pet.id];
    const d=pet.design,s=sculpt({...pet,character:true},low);
    const [hip,hy]=d.hind,[shoulder,sy]=d.fore;
    const [ex,ey,,,f]=d.skull;
    const [a,b,rim,,w,tilt=0]=d.shell;
    const [nz,ny]=d.collar;
    const middle=mix(hip,shoulder,.5);
    s.joint("pelvis","root",hip,hy);
    s.joint("spine","pelvis",middle,mix(hy,sy,.5));
    s.joint("chest","spine",shoulder,sy);
    s.joint("neck","chest",nz,ny);
    s.joint("head","neck",ex-55*f,ey+16*f);
    const torso = p=>bind([[hip,"pelvis"],[middle,"spine"],[shoulder,"chest"]],p.z);
    const depth=(d.ground-rim)*.643;
    const rib=(u,t,width)=>{
        const z=mix(a,b,u);
        // Tuck the upper ribs beneath the descending rear of the shell.
        // Leave the deepest part of the belly and the neck opening fixed.
        const drop = Math.max(0, tilt * (2 * u - 1));
        return [z,rim+t*depth+drop*(1-t),z,rim-.19*depth+drop,width*w];
    };
    s.sweep("plastron",[rib(.032,.19,.09),rib(.129,.65,.49),rib(.29,.91,.781),
        rib(.5,1,.897),rib(.76,.94,.81),rib(.91,.71,.51),rib(1,.344,.11)],
        torso,{sides:24,map:p=>s.wild(look.belly,.08+.82*p.t/6,.49-.42*p.c)});
    const points=d.neck;
    const neck=sweepPath(points);
    s.sweep("throat",neck,[[0,"chest"],[1.54,"chest"],[3.11,"neck"],[4.93,"neck"],[6.22,"head"]],{
        sides:26,chart:"throat",blend:p=>smooth((.26-p.c)/.73),
        map:(p,b)=>b?s.wild(look.belly,.07+.81*Math.abs(p.s),.945-.909*p.t/(points.length-1)):
            s.wild(look.skin,.053+.877*Math.acos(p.c)/Math.PI,.93-.873*p.t/(points.length-1)),
    });
    shellClothes(s,pet,look);
    for(const [side,sign] of [["L",1],["R",-1]]) {
        tread(s,d,true,side,sign);
        tread(s,d,false,side,sign);
    }
    const tail=d.plume.map(([z,y,r],i)=>[z,y+[0,5,12,13,10][i],r]);
    for(let i=0;i<3;i++)s.joint("tail_"+(i+1),i?"tail_"+i:"pelvis",...tail[i+1].slice(0,2));
    s.sweep("tail",sweepPath(tail),[[0,"pelvis"],[1,"tail_1"],[3,"tail_2"],[4,"tail_3"]],{sides:18,steps:5,distanceSteps:3,
        map:p=>s.wild(look.skin,.518+.41*p.c,.079+.22*p.t)});
    shell(s,pet,torso,look);
    shellHead(s,pet,look);
    return s.finish();
}
