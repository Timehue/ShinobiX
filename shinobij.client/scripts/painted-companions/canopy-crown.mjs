import { branch, pair } from "./walker.mjs";
import { sweepPath } from "./trail.mjs";

function fan(s,name,z,y,x,span,width,direction,bone,phase) {
    for(let i=0;i<7;i++){
        const tilt=(i-3)*.397+phase;
        const bend=Math.sin(i*5.89+phase);
        const lock=(t,r)=>{
            const reach=span*(.954+.194*bend);
            return [z-reach*t*Math.cos(tilt)*.814,
                y-reach*(.216+.429*Math.sin(t*3.23)+.173*bend)*Math.sqrt(t),
                r*width*.562,r*width*1.119,x+direction*reach*t*Math.sin(tilt)];
        };
        s.sweep(name,sweepPath([lock(0,.118),lock(.193,.719),lock(.412,1),
            lock(.58,.888),lock(.817,.479),lock(1,.018)]),bone,{
            sides:12,steps:3,streak:i%5===2?[.49,.569]:[.5,.064],
            map:p=>s.wild((i===0||i%3===1)?"canopy":i%3===2?"sun leaf":"pine leaf",.54+.281*p.c+.081*bend,.194+.116*p.t-.112*p.s),
        });
    }
}

function treant(s,d) {
    const [z,y]=d.crown;
    for(const [side,sign] of pair){
        const fork=(a,b,c,w)=>[sign*a,y-b,z+c,w];
        branch(s,"antler",[fork(39,43,39,24),fork(77,74,20,29),fork(119,116,9,17),
            fork(151,138,-17,13),fork(162,166,-21,8),fork(164,201,-32,6),fork(157,232,-47,.39)],
            "head",p=>s.wild("heartwood",.5+.378*p.c,.061+.144*p.t),{sides:14,steps:3});
        branch(s,"twig",[fork(109,104,11,14),fork(146,128,-4,13),fork(193,142,-11,8),
            fork(222,165,-19,4),fork(229,189,-20,.1)],"head",
            p=>s.wild("oak bark",.5+.378*p.c,.081+.19*p.t));
        const [a,b,x]=d.shoulder;
        fan(s,"leaf",a+33,b-7,sign*x,132,27,sign,"front_upper."+side,.778);
        fan(s,"leaf",d.hip[0]+21,d.hip[1]-11,d.hip[2]*sign,100,16,sign,"hind_upper."+side,.723);
    }
    fan(s,"crown lock",z+29,y-91,0,214,44,1,"head",0);
    fan(s,"crown lock",z+72,y-113,0,183,43,-1,"head",.058);
    fan(s,"crown lock",z+44,y-137,0,161,37,1,"head",-.29);
}

// A second, older tree carries an actual branching canopy. Its timber is
// rigid to the brow. Only the pads of foliage respond to the wind.
function oldGrowth(s,d) {
    const [z,y]=d.crown;
    const limb=(profile)=>branch(s,"bough",profile,"head",
        p=>s.wild("oak bark",.493+.377*p.c,.062+.213*p.t),{sides:14,steps:3,streak:[.48,.283]});
    for(const [x,h,q,w,i] of [[0,-162,-77,129,1],[-161,-139,-85,103,-1],
        [147,-121,-168,133,1],[-219,-72,-106,109,-1],[193,-59,-54,128,1],[-33,-91,-268,136,-1]]){
        limb([[x*.18,y-47,z-19,43],[x*.367,y-74,z+q*.33,34],[x*.724,y+h*.53,z+q*.872,26],
            [x*.855,y+h*.734,z+q,22],[x,y+h-26,z+q,19]]);
        for(let j=0;j<4;j++){
            const a=i*1.661*j;
            const radial=j===0?0:w*.511;
            const u=x+radial*Math.cos(a),v=z+q+radial*Math.sin(a);
            const top=y+h+(j===0?-41:-11);
            const r=w*(j===0?.79:.604);
            const pad=(b,l)=>[v-l*r,top+b*r,v+l*r,top+b*r,l*r*1.071,u];
            s.sweep("leaf", [pad(.408,.081),pad(.269,.651),pad(.141,1),pad(-.037,.932),
                pad(-.238,.671),pad(-.367,.223),pad(-.4,.049)], "head",{
                sides:16,steps:3,
                shape:p=>{
                    p.y+=r*.076*Math.sin(5*p.a+2*p.t);
                    const q=r*.087*Math.cos(3*p.a-1.21*p.t);
                    p.d+=p.s*q;
                    p.z+=p.c*q;
                },
                streak:j===3?[.48,.28]:[.51,.019],
                map:p=>s.wild("moss leaves",.511+.412*p.c,.042+.144*p.t),
            });
        }
    }
}

export function forest(s,d) {
    if(d.treant)treant(s,d);
    else oldGrowth(s,d);
}
