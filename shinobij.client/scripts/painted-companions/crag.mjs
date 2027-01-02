import { sculpt, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { reefDress } from "./reef-dress.mjs";
import { trunk } from "./wyrm.mjs";
import { strideLeg } from "./guardian.mjs";

// The lava seam runs continuously across both cheeks. The crags
// articulate at the neck and breathe through this seam.
function cragFace(s,d) {
    const look=reefDress[d.id];
    const [cx,cy,px]=look.eyes;
    const [z,y,,,unit]=d.brow;
    const f=unit*look.scale;
    const rows=[
        [-49,-51,-29,14],[-45,-69,-4,33],[-38,-79,11,45],
        [-26,-86,22,51],[-13,-89,27,56],[-6,-91,29,57],
        [0,-91,30,58],[8,-89,34,58],[14,-85,39,57],
        [19,-81,42,56],[24,-74,44,54],[30,-69,43,49],
        [36,-68,41,46],[43,-64,38,42],[51,-53,34,35],
        [58,-47,28,31],[63,-34,22,24],[65,-21,17,17],[66,-11,8,7],
    ].map(([h,a,b,r])=>[z+a*f,y+h*f,z+b*f,y+h*f,r*f]);
    s.sweep("skull",rows,"head",{
        chart:"skull",sides:64,steps:4,distanceSteps:2,
        shape(v){
            const a=Math.acos(v.c);
            const brow=(v.y-y)/f+9+22*(a-.62);
            const ridge=Math.exp(-((brow/6.6)**2+((a-.64)/.414)**2));
            const chin=smooth((v.t-9.8)/5.41);
            const notch=4.86*Math.exp(-(((v.t-12.31)/1.14)**2));
            const jaw=d.lava?1:.779;
            const snout=smooth((v.t-5.11)/4.17)*Math.max(0,v.c);
            v.z+=f*(9.03*ridge-notch)*v.c+snout*(v.z-z)*(jaw-1);
            v.d+=f*4.637*ridge*v.s;
            v.y-=f*v.s*v.s*(6.41+4.912*chin)*smooth((v.t-7.42)/5);
        },
        map(v,side){
            const a=Math.acos(v.c);
            if(side)return s.wild(look.skin,.048+.904*a/Math.PI,.049+.897*v.t/18);
            return s.wild("en face",(cx-Math.min(144,(cx-px)*a/.649))/362,
                (cy+(v.y-y)/f*2.442)/362);
        },
        blend:v=>Math.max(smooth((Math.acos(v.c)-1.069)/.564),
            smooth((2.289-v.t)/1.83),smooth((v.t-15.1)/2.38)),
    });
}

function headgear(s,d,sign){
    const [ex,ey,,,f]=d.brow;
    const look=reefDress[d.id];
    const row=(p,q,r,l)=>[ex+p*f,ey+q*f,r*f,r*f*.853,l*f*sign];
    const horn=d.lava?[row(-25,-19,7,29),row(-36,-29,24,39),row(-59,-44,21,47),row(-75,-64,16,55),
        row(-78,-87,12,56),row(-71,-103,6,54),row(-87,-137,.21,58)]:[
        row(2,-11,14,28),row(-6,-24,37,51),row(-22,-49,38,66),
        row(-52,-79,32,78),row(-69,-110,23,81),row(-62,-145,14,78),
        row(-44,-172,8,71),row(-23,-194,.173,61),
    ];
    s.sweep("stone horn",sweepPath(horn),"head",{
        sides:24,steps:4,
        shape(p){
            const grain=1+.041*Math.cos(5*p.a+1.68*p.t);
            p.z=p.cz+(p.z-p.cz)*grain;
            p.y=p.cy+(p.y-p.cy)*grain;
        },
        map:p=>s.wild(look.crest,.501+.412*p.c,.946-(d.lava?.144:.126)*p.t),
    });
    for(let i=0;i<9;i++){
        const p=-15-4*i,q=-32+i*9;
        const section=(t,r)=>row(p-t*(51+17*Math.cos(i)),q+t*(7*i-63),r,43+9*Math.sin(i*.841)+30*t);
        const strip=[section(-.226,9),section(.128,26),section(.438,27),section(.768,14),section(1,.071)];
        s.sweep("shale",sweepPath(strip),"head",{
            sides:16,steps:3,map:p=>s.wild(i%3===0?look.skin:look.crest,.51+.408*p.c,.871-.191*p.t),
        });
    }
}

export function crag(pet,low){
    const d=pet.design,s=sculpt(pet,low);
    const {skin}=trunk(s,pet);
    cragFace(s,d);
    for(const [side,sign] of [["L",1],["R",-1]]){
        strideLeg(s,d,true,side,sign);
        strideLeg(s,d,false,side,sign);
        headgear(s,d,sign);
    }
    const look=reefDress[d.id];
    for(const [i,[x,y,r]] of d.spikes.entries())for(const sign of [-1,0,1]){
        // Lava plates stream back in a low arc. The mountain peaks have
        // one high central summit flanked by two lower buttresses.
        const peak = pet.trim && !d.lava;
        const height = peak ? [ .81, 1.21, 1.65, 1.26, .84 ][i] - sign*sign*.24 : 1;
        const prong=(t,m)=>{
            const free=Math.max(0,t);
            const bend=peak ? free*(.056+.106*Math.sin(i*3.59)-.14*sign) : pet.trim ? .61*free*free : 0;
            return [x-r*((.436+.16*Math.sin(x))*t+sign*sign*.371+bend),
                y-r*(t+(height-1)*free-.304*sign*sign)-r*.127*Math.sin(r),
                r*m,r*m*.856,sign*r*(.224+.454*t+(peak?.18*free:0))];
        };
        const rows=[prong(-.251,.203),prong(.089,.461),prong(.267,.492),
            prong(.624,.334),prong(.834,.148),prong(1,.014)];
        s.sweep("peak",sweepPath(rows),()=>skin({z:x}),{
            sides:pet.trim?12:8,steps:pet.trim?2:1,
            // Taper the fluting with the stone. A fixed offset at the
            // apex flattens the summit and folds the last few triangles.
            shape:p=>{
                const cut=.141*Math.cos(p.a*5+1.393*p.t);
                p.z+=cut*(p.z-p.cz);
                p.d+=cut*(p.d-p.lateral);
                p.y+=cut*(p.y-p.cy);
            },
            // The tallest crags break through the moss. Angle the vein
            // across each face instead of stretching green to the tip.
            split:peak?p=>p.t>=2.56+.692*Math.cos(2*p.a+i*.961):null,
            map:(p,tip)=>{
                const tone=!sign||i%2===0?look.mane:look.crest;
                if(!peak)return s.wild(tone,.5+.416*p.c,.936-.173*p.t);
                const u=Math.acos(Math.cos(p.a+.381*p.t+1.373*i))/Math.PI;
                const v=tip?.173+.268*(p.t-2):.914-.246*p.t;
                return s.wild(tip?look.crest:tone,.061+.868*u,v+.052*p.s);
            },
        });
    }
    return s.finish();
}
