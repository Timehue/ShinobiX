import { sculpt, mix } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { reptileBody, fingers } from "./splay.mjs";
import { lagoonDress } from "./lagoon-dress.mjs";
import { shellHead } from "./shell-guard.mjs";
import { cloth } from "./companion-silk.mjs";
import { petElements } from "./affinity.mjs";

export function frog(d){
    const p=study(d);
    p.origin=[mix(d.hind[0],d.fore[0],.48),d.ground];
    d.frog=true;d.pad=true;
    p.charts={skull:[448,271],throat:[238,203]};
    return p;
}

function dome(s,pet) {
    const d=pet.design,look=lagoonDress[pet.id];
    const [ex,ey,,,f]=d.skull;
    shellHead(s,pet,look);
    if(look.hood) {
        const c=f*look.scale;
        const hat=(a,b,u,r)=>[ex+c*a,ey+c*u,ex+c*b,ey+c*u,r*c];
        s.sweep("hood",[hat(-39,-28,-77,6),hat(-59,-9,-74,32),
            hat(-79,7,-65,53),hat(-93,20,-55,69),hat(-101,31,-45,81),hat(-96,26,-34,77)],"head",{
            sides:40,steps:4,distanceSteps:2,
            shape:v=>{v.y+=c*Math.min(1,v.t*.55)*((1-v.c)*4+Math.sin(3*v.a+.877*v.t)*2.1);},
            map:cloth(s,"cobalt",5),
        });
    }
    if(look.moss) {
        const c=f*look.scale;
        for (let i=0;i<12;i++) {
            const a=i*Math.PI/6, ca=Math.cos(a),sa=Math.sin(a);
            const l=1.03-.24*ca;
            const blade=(t,w)=>[ex+c*(-36+86*ca*t),ey+c*(-59-19*Math.sin(Math.PI*t)+t*t*l*44),
                c*w,c*w,83*c*t*sa];
            const bladeRows=[blade(.01,7),blade(.34,21),blade(.64,22),blade(.91,14),blade(1.01,.24)];
            s.sweep("leaf",sweepPath(bladeRows),"head",{
                sides:12,steps:3,
                shape(v){
                    const width=(v.d-v.lateral)*1.131, height=.237*(v.y-v.cy);
                    v.d=v.lateral+width*ca+height*sa;
                    v.z=v.cz-width*sa+height*ca;
                    v.y=v.cy+height+Math.abs(width)*.31;
                },map:v=>s.wild("reed",.5+.329*v.s,.043+.225*v.t),
            });
        }
    }
    // Roots sit behind the orbital bulges. Keep the lower part of the
    // cheek smooth so the lip line can be read all the way round the head.
    const stone = petElements.get(pet.id) === "Earth";
    if(!look.hood)for (const sign of [-1,1]) {
        for (let i = 0; i < (d.moss ? 2 : 3); i++) {
            const size = (stone?1:d.peak?.85:.714) - i * .119;
            const sail = pet.trim && d.peak;
            const point = (z,h,w) => [ex - (36 + size*z)*f, ey - f * (h*size - 21 - i*13),
                w*f*size, w*f*size*.81, f*sign*(67 + 8*i + (sail ? .447 : .343)*z)];
            const path = stone
                ? [point(0,-3,8), point(21,14,18), point(43,29,14), point(69,47,.36)]
                : sail ? [point(0,-3,9),point(27,8,21),point(58,29,19),point(89,63,14),
                    point(126,81,9),point(161,77,5),point(182,57,.2)]
                : [point(0,-3,7),point(28,9,16),point(58,28,15),point(79,42,10),
                    point(96,47,7),point(113,41,3),point(115,35,.12)];
            s.sweep("brow wake",sweepPath(path),"head",{
                streak:[.25+.225*i,1,.15,1], sides:stone?6:14, steps:stone?1:3,
                map:p=>s.wild(look.moss?"reed":look.skin,.46+.33*p.c,.12+.11*p.t),
            });
        }
    }
    if (pet.trim && stone && !d.moss) {
        // Small overlapping mineral growths follow the arch of Mud Toad's
        // back. The largest leans toward the rump, away from the cheek.
        for (const [z, y, size] of [[154,873,39],[217,858,54],[282,838,37]]) {
            const ridge = (t,w) => [z-size*t*.53,y-t*size,size*w,size*w*1.51];
            s.sweep("mineral", sweepPath([ridge(-.63,.47),ridge(-.24,.66),ridge(.22,.63),
                ridge(.58,.41),ridge(.86,.25),ridge(1,.033)]), z < 230 ? "pelvis" : "spine", {
                sides:10, steps:2, streak:[.51,1,.16,.88],
                map:p=>s.wild(look.spike,.51+.392*p.c,.06+.168*p.t),
            });
        }
    }
    if(d.moss){
        for(let j=0;j<12;j++){
            const x=146+14*j,y=1271-5.12*j+Math.sin(j)*5;
            const r=27+Math.cos(j*4)*6;
            const row=(t,w)=>[x-r*w,y+r*t,x+r*w,y+r*t,r*w,r*Math.sin(j*2)];
            s.sweep("moss",[row(-.84,.23),row(-.57,1.19),row(.21,1.16),row(1.11,.65)],
                [[0,"spine"],[2,"pelvis"]],{
                    sides:14,map:v=>s.wild("reed",.516+.356*v.c,.069+.271*v.t),
                    groom:{count:61,style:(t,c,l)=>t<1.36?{along:-.84,across:.57*l,lift:.76,length:12}:null},
                });
        }
        for(const [z,y] of [[164,1271],[261,1230]]){
            const arc = pet.trim ? (z < 200 ? 1.76 : 1.07) : 1;
            const stem = pet.trim ? (z < 200 ? -43 : 12) : 1;
            const bone = pet.trim && z > 200 ? "spine" : "pelvis";
            s.sweep("stalk",sweepPath([[z,y+24,5],[z+7,y-14,5],[z+stem,y-44*arc,3]]),bone,{
                sides:8, steps:4, map:v=>s.wild("reed",.437+.262*v.c,.936-.39*v.t),
            });
            // Overlapping lotus fans spring from the moss bed. Give the
            // taller one a drooping outer rim and a raised centre leaf.
            if (pet.trim) {
                for (let i=0; i<7; i++) {
                    const theta = 2*Math.PI*i/7 + (z < 200 ? .27 : -.23);
                    const cos = Math.cos(theta), sin = Math.sin(theta);
                    const reach = arc*(56+10*Math.cos(5*theta));
                    const lift = arc*(i === 0 ? 34 : 10+9*Math.sin(4*theta));
                    const point=(t,r)=>{
                        const depth=z+stem-reach*t*cos;
                        const level=y-arc*44-lift*t-arc*Math.sin(Math.PI*t)*19;
                        return [depth,level+arc*r*.19,depth,level-arc*r*.19,r*arc,reach*t*sin];
                    };
                    // Rotate each leaf across its own midrib so the lateral
                    // blades keep their width from the front and the side.
                    s.sweep("leaf",[point(0,1.4),point(.19,7),point(.44,12),point(.67,10),
                        point(.87,5.4),point(1,.18)],bone,{
                        sides:10, steps:2,
                        shape(v){
                            v.d=v.lateral + v.s*v.radius*cos;
                            v.z=v.cz + v.s*v.radius*sin;
                            v.y+=Math.abs(v.s)*v.radius*.47;
                        },
                        map:v=>s.wild("reed",.514+.228*v.s,.026+.186*v.t),
                    });
                }
                continue;
            }
            for(let i=-1;i<=1;i++) {
                const point=(t,r)=>[z+stem+t*i*29,y-39-t*(35-22*i*i),r,r*.73,i*t*17];
                s.sweep("leaf",sweepPath([point(0,1),point(.33,9),point(.61,10),point(1,.34)]),bone,{
                    sides:10,steps:3,map:v=>s.wild("reed",.459+.374*v.s,.035+.284*v.t),
                });
            }
        }
    }
}

function haunch(s,pet,side,sign) {
    const d=pet.design;
    const [z,y,knee,kneeY,hock,ankle,end,r,x]=d.hind;
    const hip="hind_upper."+side, shin="hind_lower."+side,heel="hock."+side,paw="hind_paw."+side;
    const top=d.ground-r*.856,low=d.ground-r*.294;
    s.joint(hip,"pelvis",z,y,x*.51*sign);
    s.joint(shin,hip,knee,kneeY,x*sign);
    s.joint(heel,shin,hock,top,x*1.243*sign);
    s.joint(paw,heel,ankle,low,x*sign);
    const line=(a,b,t,lat)=>[a,b,t*r,t*r*.87,x*lat*sign];
    // Fold the femur forward beside the body while the tibia returns
    // past the rump. Keep both fleshy shapes joined around the knee.
    const thigh=[line(z-47,y+18,.21,.482),line(z-29,y+8,.893,.636),line(z,y,1.154,.792),
        line(mix(z,knee,.42),mix(y,kneeY,.51),1.19,.93),line(knee-15,kneeY,1.02,.979),
        line(knee+22,kneeY,.714,1.017),line(knee+33,kneeY,.254,1.026)];
    const calf=[line(knee+13,kneeY,.573,.992),line(knee-8,kneeY-.02*r,.767,1.048),
        line(mix(knee,hock,.38),mix(kneeY,top,.23),.76,1.22),
        line(mix(knee,hock,.733),mix(kneeY,top,.53),.623,1.294),
        line(hock+7,top-.26*r,.497,1.279),line(hock,top,.406,1.229),line(hock+6,top+.21*r,.233,1.193)];
    const tarsus=[line(hock,top-r*.14,.329,1.229),line(hock,top+r*.11,.427,1.177),
        line(mix(hock,ankle,.6),mix(top,low,.72),.347,1.118),
        line(ankle,low,.293,1.01),line(ankle+9,low,.201,.96)];
    const {skin}=lagoonDress[pet.id];
    s.sweep("thigh",sweepPath(thigh),[[0,"pelvis"],[1.6,hip],[4.26,hip],[6.65,shin]],{
        sides:26,steps:3,map:p=>s.wild(skin,.072+.142*p.t,.512-.42*p.c),
    });
    s.sweep("tibia",sweepPath(calf),[[0,hip],[1.47,shin],[4.56,shin],[6.6,heel]],{
        sides:20,steps:3,map:p=>s.wild(skin,.92-.135*p.t,.516-.42*p.c),
    });
    s.sweep("ankle",sweepPath(tarsus),[[0,shin],[1.14,heel],[2.71,heel],[4,paw]],{
        sides:18,steps:3,shape:p=>{p.y=Math.min(p.y,d.ground-r*.046);},
        map:p=>s.wild(skin,.079+.206*p.t,.453-.402*p.c),
    });
    const digits=pet.trim?5:4;
    for(let i=0;i<digits;i++) {
        const lane=i*2/(digits-1)-1;
        const length=(end-ankle)*(pet.trim?[.55,.795,.94,1.03,.64][i]:1-.28*lane*lane);
        const digit=(t,a,r0)=>[ankle+t*length,d.ground-a*r,r0*r,1.11*r0*r,
            sign*(x+lane*r*(.164+t*1.17))];
        s.sweep("toe",sweepPath([digit(-.14,.347,.116),digit(.14,.21,.201),digit(.37,.147,.141),
            digit(.733,.117,.113),digit(.89,.137,.173),digit(.974,.106,.146),digit(1,.09,.036)]),paw,{
            sides:12,steps:2,shape:p=>{p.y=Math.min(d.ground,p.y);},
            map:p=>s.wild(skin,.479+.183*lane+.14*p.s,.075+.139*p.t),
        });
    }
}

export function toad(pet,low){
    const s=sculpt(pet,low);
    reptileBody(s,pet);
    for(const [side,sign] of [["L",1],["R",-1]]){
        fingers(s,pet.design,pet.design.fore,side,sign,true,pet.trim);
        haunch(s,pet,side,sign);
    }
    dome(s,pet);
    return s.finish();
}
