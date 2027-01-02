import { mix, bind, curve, smooth } from "./sculpt.mjs";
import { lagoonDress } from "./lagoon-dress.mjs";
import { shellClothes } from "./shell-guard.mjs";
import { carriedSword } from "./meadow.mjs";
import { sweepPath } from "./trail.mjs";

// Low shoulders and turned-out elbows. The ankle is a separate pivot
// across the palm. Each digit starts well inside the pad and ends on
// the sole plane, including the outer two, which angle away sideways.
export function fingers(s,d,leg,side,sign,front,refined) {
    const look=lagoonDress[d.id];
    const [z,y,bend,knee,ankle,end,r,x]=leg;
    const key=front?"front_":"hind_", root=front?"chest":"pelvis";
    const upper=key+"upper."+side, lower=key+"lower."+side, paw=key+"paw."+side;
    const floor=d.ground, wrist=floor-r*.506;
    const outer=x*(front?1.177:1.31);
    s.joint(upper,root,z,y,x*.429*sign);
    s.joint(lower,upper,bend,knee,outer*sign);
    s.joint(paw,lower,ankle,wrist,x*sign);
    const row=(Z,Y,u,lateral)=>[Z,Y,u*r,u*r*.933,lateral*sign];
    const rows=[row(z,y-r*.617,.56,.397*x),row(z,y,1.042,.513*x),
        row(mix(z,bend,.26),mix(y,knee,.238),1.162,mix(x*.482,outer,.318)),
        row(mix(z,bend,.61),mix(y,knee,.59),1.017,mix(x*.482,outer,.65)),
        row(bend,knee,.81,outer),
        row(mix(bend,ankle,.293),mix(knee,wrist,.281),.867,mix(outer,x,.38)),
        row(mix(bend,ankle,.68),mix(knee,wrist,.64),.717,mix(outer,x,.776)),
        row(ankle,wrist-r*.235,.591,x),row(ankle+r*.26,wrist,.407,x)];
    const skin=[[0,root],[1.5,upper],[3.23,upper],[4.8,lower],[6.65,lower],[8,paw]];
    const limb=sweepPath(rows);
    if(front && look.wrap) {
        const cut=(t,k)=>{
            const [a,h,b,y,w,x]=curve(limb,t),z=(a+b)/2,l=(h+y)/2;
            return [z+(a-z)*k,l+(h-l)*k,z+(b-z)*k,l+(y-l)*k,w*k,x,t];
        };
        const pleats=[cut(4.47,.92),cut(4.54,1.14),cut(4.91,1.14),cut(5.06,1.06),cut(5.18,1.154),
            cut(5.45,1.16),cut(5.71,1.099),cut(5.84,1.174),cut(6.21,1.141),cut(6.27,.947)];
        s.sweep("cuff",pleats,p=>bind(skin,p.other[0]),{sides:22,steps:3,
            shape:p=>{p.y+=1.92*p.s*p.c+1.34*p.c*Math.sin(1.24*p.t);},
            split:look.edge?p=>p.t<2||p.t>=7:undefined,
            map:(p,rim)=>s.wild(rim?look.edge:look.wrap,.071+.853*Math.acos(p.c)/Math.PI,.06+.095*p.t),
        });
    }
    if(front&&look.scutes) {
        // Short overlap above the elbow. Turn the outer edges back
        // under so the free ends still read from the rear camera.
        for(const [i,paint] of look.scutes.entries()) {
            const piece=(t,w)=>{
                const at=1.47+i*.734+t*1.682;
                const [a,h,b,y,width,d]=curve(limb,at);
                const z=(a+b)*.5,l=(h+y)*.5;
                return [z+(a-z)*w,l+(h-l)*w,z+(b-z)*w,l+(y-l)*w,r*.127*w,d+sign*width,at];
            };
            const scales=[piece(0,.463),piece(.127,.918),piece(.394,1.105),piece(.562,1.139),
                piece(.739,1.138),piece(.918,1.077),piece(1,.815),piece(.986,.564)];
            s.sweep("scale guard",scales,p=>bind(skin,p.other[0]),{
                sides:24,steps:3,
                shape(p){
                    p.d+=sign*r*(.262-i*.151-.486*p.c*p.c);
                    p.y+=r*(.272*p.c*p.c-.124*p.c);
                },
                split:(p,q)=>p.t>=5||Math.abs(p.c+q.c)>1.842,
                map:(p,lip)=>s.wild(lip?look.edge:paint,.501+.468*p.c,.062+.122*p.t),
            });
        }
    }
    s.sweep(upper,limb,skin,{
        sides:22,steps:3,
        shape:p=>{p.y=Math.min(p.y,floor-.04*r);},
        map:p=>s.wild(look.skin,.5+.43*p.c,.05+.109*p.t),
    });
    const span=end-ankle;
    const pad=(z,t,w,h)=>[ankle+z*span,floor-t*r,r*h,r*w,sign*x];
    s.sweep("palm",sweepPath([pad(-.267,.62,.32,.19),pad(-.088,.55,.531,.464),
        pad(.21,.359,.76,.352),pad(.369,.259,.758,.24),pad(.58,.17,.33,.11)]),paw,{
        sides:18,shape:v=>{v.y=Math.min(floor,v.y);},
        map:p=>s.wild(look.skin,.5+.377*p.s,.06+.21*p.t),
    });
    const amphibian=d.frog || d.dorsal || d.gill;
    const gecko=refined && d.pad && !amphibian;
    const count=refined ? (amphibian && front ? 4 : 5) : (d.frog && front ? 3 : 4);
    for(let i=0;i<count;i++) {
        const lane=2*i/(count-1)-1, curl=lane*lane;
        const radius=Math.min(r*(refined ? .151 : d.frog?.166:.195),.17*span);
        const length=span*(refined && count===5 ? [.56,.79,.938,1.04,.666][i] : 1-.362*curl+.041*Math.sin(5*i));
        const digit=(t,v,a,spread)=>[ankle+t*length,floor-v*radius,a*radius,
            a*radius*(gecko && t>.75 ? 1.81 : d.pad?1.25:1),sign*(x+r*lane*(spread-.01*curl))];
        const path=[digit(.13,1.675,.753,.34),digit(.362,1.061,1.111,.711),
            digit(.593,1,.94,.971),digit(.81,.82,.79,1.238),
            digit(.929,.76,d.pad?1:.845,1.303),digit(1,.727,d.pad?.678:.33,1.362)];
        if(!d.pad) path.push(digit(1.094,.27,.054,1.376));
        s.sweep("toe",sweepPath(path),paw,{sides:12,steps:2,
            shape:v=>{v.y=Math.min(floor,v.y);},
            split:p=>p.t>=4,
            map:(p,tip)=>s.wild(tip?look.nail:look.skin,.49+.19*p.c+.195*lane,.07+.122*p.t),
        });
    }
}

// Fit the crossed tunic to the moving rib cage. Reuse the skin weights
// at each station, including the rolled hem just behind the shoulders.
function tunic(s, d, look, torso, points) {
    const last=points.length-1;
    const row=(t,k)=>{
        const [z,b,,a,w]=curve(points,t);
        const mid=(b+a)/2;
        return [z,mid+(b-mid)*k,z,mid+(a-mid)*k,k*w];
    };
    const hip=last*.229;
    if (look.vest) {
        const body=[row(hip,.94),row(hip+.06,1.06),row(hip+.237,1.071),
            row(hip+.41,1.056),row(last*.445,1.089),row(last*.541,1.076),
            row(last*.638,1.114),row(last*.717,1.119),row(last*.843,1.077),row(last*.886,.869)];
        s.sweep("tunic",body,torso,{sides:40,steps:4,distanceSteps:2,
            shape:p=>{
                p.z+=Math.sin(p.a*2+.5)*5+5.634*Math.sin(p.a)*Math.sin(.88*p.t);
                p.d*=1+.014*Math.sin(3*p.a+p.t*2.15);
            },map:p=>s.wild(look.vest,.5+.418*p.s,.036+.099*p.t)});
        const belt=[row(hip+.537,1.031),row(hip+.559,1.127),row(hip+.73,1.166),
            row(hip+.832,1.109),row(hip+.94,1.164),row(hip+1.135,1.169),row(hip+1.198,1.019)];
        s.sweep("belt",belt,torso,{sides:36,steps:3,
            shape:p=>{p.z+=4*p.c+7.13*p.s;},
            map:p=>s.wild(look.belt??"indigo",.076+.136*p.t,.078+.843*Math.acos(p.c)/Math.PI),
        });
    }
    if(look.blade) {
        const w=curve(points,last*.571)[4];
        const pad=look.vest?1.154:1.076;
        const station=last*.491;
        const path=[row(station-.274,.933),row(station-.21,pad),row(station-.093,pad+.052),
            row(station+.18,pad+.05),row(station+.273,pad),row(station+.309,.93)];
        s.sweep("sling",path,torso,{sides:36,steps:3,
            shape:v=>{
                v.z+=w*(.227*v.c+.377*v.s);
                v.d+=w*.037*v.s;
            },
            map:v=>s.wild(look.belt??look.sash,.052+.166*v.t,.08+.843*Math.acos(v.c)/Math.PI),
        });
        // Hang the upper binding of the scabbard on the upper return
        // of the sling. A broad frog's back puts this point much further
        // out than the narrow saddle on a newt. Sample that actual fold
        // and share its two torso weights through the leap.
        const [a,b,,h,r]=curve(path,2.53);
        const c=look.frog?.463:.504, side=-Math.sqrt(1-c*c);
        const z=a+w*(.227*c+.377*side), y=mix(b,h,(1+c)/2);
        const depth=(r+.037*w)*side-3.37;
        const t=.274*(look.frog?.671:.757);
        const attached=torso({z});
        carriedSword(s,look,[z+164*t,y+226*t,depth],w,()=>attached);
    }
    if (look.ridge) {
        for(let i=0;i<7;i++) {
            const [z,,,y,w]=curve(points,last*(.264+.074*i));
            const fin=(t,k)=>[z-w*(.152+.66*t),y+w*(.197-.684*t-.14*Math.sin(4*t)),w*k,.69*w*k];
            s.sweep("shoulder plume",sweepPath([fin(0,.14),fin(.26,.274),fin(.517,.183),fin(.85,.096),fin(1,.004)]),
                ()=>torso({z}),{sides:14,steps:3,streak:[.27+.19*(i%3),.95,.09,1],
                    map:p=>s.wild(look.skin,.512+.442*p.c,.059+.204*p.t)});
        }
    }
}

export function reptileBody(s,pet){
    const look=lagoonDress[pet.id];
    const d=pet.design;
    const [hip,hy]=d.hind,[arm,ay]=d.fore;
    const [nz,ny]=d.collar;
    const [ex,ey,,,f]=d.skull;
    const mid=mix(hip,arm,.51);
    s.joint("pelvis","root",hip,hy);
    s.joint("spine","pelvis",mid,mix(hy,ay,.5));
    s.joint("chest","spine",arm,ay);
    s.joint("neck","chest",nz,ny);
    s.joint("head","neck",ex-52*f,ey+19*f);
    const torso=p=>bind([[hip,"pelvis"],[mid,"spine"],[arm,"chest"]],p.z);
    const points=d.back.map(([z,t,b,w])=>[z,b,z,t,w]);
    const rump=pet.trim && d.frog;
    if (rump) {
        const [z,b,,t,w]=points[0];
        const mid=(t+b)/2;
        points.unshift([z-w*.31,mid+.4,z-w*.31,mid-.4,.73]);
    }
    s.sweep("chest",points,torso,{sides:44,steps:4,chart:"chest",
        blend:p=>smooth((-.193-p.c)/.624),
        map:(p,front)=>s.wild(front?look.belly:look.skin,.049+.866*p.t/(points.length-1),.489+.422*p.s),
    });
    const len=d.neck.length-1;
    s.sweep("neck",sweepPath(d.neck),[[0,"chest"],[1.4,"chest"],[len*.56,"neck"],[len,"head"]],{
        sides:32,steps:3,chart:"throat",blend:p=>Math.max(0,Math.min(1,.43-1.65*p.c)),
        map:(p,front)=>s.wild(front?look.belly:look.skin,.08+.832*Math.acos(p.c)/Math.PI,.945-.867*p.t/len),
    });
    tunic(s,d,look,torso,points);
    shellClothes(s,pet,look);
}
