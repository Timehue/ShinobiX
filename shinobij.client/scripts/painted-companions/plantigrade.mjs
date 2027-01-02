import { bind, mix, interpolate, smooth } from "./sculpt.mjs";
import { gaiter } from "./gaiters.mjs";
import { sweepPath } from "./trail.mjs";
import { winterFur } from "./winter-paint.mjs";
import { forestCoat } from "./forest-heads.mjs";

// Bears, burrowers and river mammals put their heel on the ground.
// Their heel rolls into a broad sole instead of a long upright hock.
export function broadLeg(s, pet, pair, side, sign) {
    const front = pair === "front", l = front ? pet.fore : pet.hind;
    const { design:d } = pet;
    const [z,y,k,ky,p,py]=l.joint;
    const high = pair+"_upper."+side, low=pair+"_lower."+side, end=pair+"_paw."+side;
    const root=front?"chest":"pelvis";
    const x=l.x*sign, h=py-y, w=l.x * (d.stock ?? 1);
    const [a,b,top,bottom,pawWidth] = l.paw;
    const tapir = pet.trim && d.muzzle === "tapir";
    const bear = pet.trim && d.muzzle === "bear";
    const runner = pet.contour && d.river && d.slick;
    const pivot = runner && !front ? mix(k,p,.286) : k;
    const width = d.heavyMantle ? Math.min(pawWidth,l.x*(bear ? .939 : .812)) : pawWidth;
    s.joint(high,root,z,y,x);
    s.joint(low,high,pivot,ky,x);
    s.joint(end,low,p,py,x);
    const bend = front ? k : k - w*.54;
    const v = (t,ctr,length,radius)=>[ctr-w*length,y+t*h,ctr+w*length,y+t*h,radius*w,x];
    const rows = [v(d.profile ? -.29 : -.43,z,.54,.36),v(d.profile ? -.18 : -.27,z,1.12,.78),v(.03,z,1.29,.99),
        v(.21,mix(z,bend,.37),1.26,1),v(.38,mix(z,bend,.72),1.13,.95),v(.51,bend,1.05,.91),
        v(.65,mix(bend,p,.57)-w*.071,.94,.86),v(.81,mix(bend,p,.93)-w*.085,.81,.73),
        v(.92,p,.73,.69),v(1,p,.66,.64),v(1.043,p+.09*w,.54,.57)];
    if (tapir) {
        rows[6]=v(.65,mix(bend,p,.51)-w*.103,.81,.783);
        rows[7]=v(.79,mix(bend,p,.87)-w*.18,.659,.612);
        rows[8]=v(.91,p-w*.117,.611,.56);
        rows[9]=v(.983,p-w*.056,.56,.534);
        rows[10]=v(1.041,p+.05*w,.447,.424);
    }
    if(d.heavyMantle){
        // Roll the shoulder under the saddle before the arm emerges.
        rows[0]=v(-.261,z,.426,.302);
        rows[1]=v(-.143,z,.973,.718);
    }
    if (bear) {
        // A full forearm rolls back at the elbow, narrowing sharply to
        // the wrist before it widens over the planted heel.
        const adult = pet.pace === "guardian";
        const back = front ? .19 : .144;
        rows[4] = v(.38,mix(z,bend,.74)-w*back,adult ? 1.29 : 1.164,.975);
        rows[5] = v(.487,bend-w*back,1.135,.915);
        rows[6] = v(.646,mix(bend,p,.47)-w*.095,.897,adult && front ? .913 : .8);
        rows[7] = v(.79,mix(bend,p,.88)-w*.123,.706,.664);
        rows[8] = v(.916,p-w*.111,.713,.633);
        rows[9] = v(.994,p-w*.054,.761,.719);
        rows[10] = v(1.071,p+.157*w,.703,.617);
        if(!front && d.headStudy) {
            rows[1] = v(-.16,z,.93,.57);
            rows[2] = v(.009,z,1.24,.787);
            rows[3] = v(.208,mix(z,bend,.327),1.41,.949);
            rows[4] = v(.366,mix(z,bend,.641),1.376,1.02);
        }
    }
    if (runner) {
        // Rotate a full oval haunch out of the pelvic mass. The stifle sits
        // in front of the heel, with the calf narrowing into the gaiter.
        const flank = (t, center, span, depth, out) => {
            const row = v(t,center,span,depth);
            row[5] += out*w*sign;
            return row;
        };
        if (!front) {
            const knee = pivot;
            rows[0]=flank(-.361,z,.44,.32,-.27);
            rows[1]=flank(-.232,z-w*.14,1.15,.8,.05);
            rows[2]=flank(-.063,z-w*.151,1.686,1.011,.186);
            rows[3]=flank(.155,mix(z,knee,.39),1.78,1.126,.312);
            rows[4]=flank(.312,mix(z,knee,.65),1.614,1.143,.296);
            rows[5]=flank(.498,knee,1.388,1.025,.186);
            rows[6]=flank(.666,mix(knee,p,.643),1.087,.861,.073);
            rows[7]=flank(.804,p-w*.065,.859,.742,0);
        } else {
            rows[2]=flank(.018,z,.958,.97,.14);
            rows[3]=flank(.204,mix(z,bend,.392),1.188,1.035,.248);
            rows[4]=flank(.37,mix(z,bend,.772),1.121,.957,.225);
            rows[5]=flank(.502,bend-w*.185,1.015,.877,.153);
        }
    }
    const stops=runner && !front
        ? [[-.19,root],[.245,high],[.294,high],[.704,low],[.837,low],[.991,end]]
        : [[-.24,root],[.18,high],[.33,high],[.67,low],[.83,low],[.988,end]];
    if (d.vibrissae) {
        // A small rodent stands on a narrow wrist or heel and fans its
        // digits out from there. Keep the full mass of the thigh.
        for(let i=5;i<rows.length;i++){
            const ring = rows[i], t=Math.min(1,(i-5)*.43);
            const center=(ring[0]+ring[2])*.5;
            ring[0]=mix(ring[0],center,.41*t);
            ring[2]=mix(ring[2],center,.41*t);
            ring[4]*=1-.38*t;
        }
    }
    const trail = front ? d.forePaint : d.hindPaint;
    const at = (t,i)=>interpolate(trail.map(a=>[a[0],a[i]]), t);
    const skin = r => bind(stops,(r.y-y)/h);
    const prefix = front ? "fore" : "hind";
    const bound = pet.details?.binding != null;
    if (bound) gaiter(s, rows.map(([a, y, b, , radius]) => [a, y, b, radius]), x,
        py - h * (d.river ? .3 : .237), py + h * .044, skin);
    s.sweep(high,rows,skin,{
        sides:20, steps: runner ? 3 : 2, distanceSteps: runner && !front ? 2 : 1,
        chart: pet.charts[prefix + "leg"] ? prefix + "leg" : undefined,
        blend: r => Math.max(smooth((Math.abs(r.c) - .185) / .746), .82 * smooth((r.t - 5.19) / 2.19),
            d.heavyMantle ? smooth((4.46-r.t)/2.1)*.88 : 0),
        map: (r, edge) => d.headStudy ? forestCoat(s,pet,1-r.t/10,Math.acos(r.c)/Math.PI)
            : d.polar ? winterFur(s, .96 - .092 * r.t, .04 + .92 * Math.acos(r.c) / Math.PI)
            : edge ? s.cloth(8, .057 + .883 * Math.acos(r.c) / Math.PI, .02 + .095 * r.t)
            : trail ? s.flank(at(r.y,1)+at(r.y,2)*r.c,r.y) : s.flank(mix(r.cz,r.z,.77),r.y),
        groom: {count:d.slick ? 82 : 495, style:(t,c,lateral)=> t>.9 && t<(bound ? 6.6 : 8.65) ? {
            along:1,across:lateral*.21,length: Math.min(.099*h, w*(d.slick ? .19 : .325)) * Math.min(1,(9-t)*.38),
            spread:.139,lift:.23,
        } : null},
    });
    const row = (t,left,right,wide) => [mix(a,b,left),mix(top,bottom,t),mix(a,b,right),mix(top,bottom,t),width*wide,x];
    const [cx,cy,sw,sh] = pet.footPaint;
    const count = bear || d.dig ? 5 : (front ? d.foreToes : d.hindToes) ?? d.toes ?? 4;
    const digitStudy = pet.charts[prefix + "toe"];
    if (d.dig && front) {
        // The palm turns outward into a spade. Five flat tines fan away
        // from the short wrist, each with its own knuckle and rooted claw.
        const palm=(t,back,tip,span,offset)=>{
            const q=row(t,back,tip,span);
            q[5]+=offset*width*sign;
            return q;
        };
        s.sweep(end,[palm(-.69,.07,.52,.5,0),palm(-.35,.028,.719,.75,.16),
            palm(-.02,-.064,.92,1.18,.36),palm(.304,-.098,.987,1.38,.487),
            palm(.683,-.047,.96,1.34,.556),palm(.93,.068,.894,1.183,.541),
            palm(1,.18,.757,.887,.472)],end,{
            sides:28,steps:3,
            shape(r){r.z-=27*sign*r.s;},
            map:r=>forestCoat(s,pet,.59+.33*r.c,.75-.097*r.t),
        });
        for(let i=-2;i<=2;i++) {
            const t=i*.5;
            const digit=(u,e,w)=>{
                const offset=width*(.895+.94*t+u*(.643+.176*t));
                const reach=1-.26*t*t;
                return [b-11-21*t-13*t*t+u*49*reach,mix(top,bottom,e),w,w*.823,x+sign*offset];
            };
            s.sweep("nail",sweepPath([digit(-.52,.32,6),digit(-.22,.32,12),digit(.11,.262,12.4),
                digit(.51,.361,9.8),digit(.848,.642,5.52),digit(1,.932,.37)]),end,{
                sides:10,steps:3,map:r=>s.cloth(1,.5+.443*r.s,.056+.17*r.t),
            });
        }
        return;
    }
    if (tapir) {
        // The three central toes splay around a broad pad. A smaller
        // fourth toe sits farther back on the outside of each forefoot.
        const paint = r=>s.flank(cx+sw*(.78*r.c-.13),cy+sh*(r.y-top)/(bottom-top));
        s.sweep(end,[row(-.55,-.04,.46,.65),row(-.16,-.035,.59,.855),row(.17,.026,.71,1.02),
            row(.56,.053,.788,1.129),row(.86,.1,.719,1.104),row(1,.166,.658,.923)],end,{
            sides:24,steps:3,map:paint,
        });
        for (const lane of (front ? [-1,0,1,2] : [-1,0,1])) {
            const outer = lane === 2;
            const start = outer ? .357 : lane === 0 ? .728 : .654;
            const size = outer ? .73 : lane === 0 ? 1.07 : .938;
            const center = outer ? .886 : .484*lane;
            const toe = (t, length, radius) => {
                const depth = x + sign*width*center*(1+Math.sin(t*1.51)*.62);
                const y = mix(top,bottom,t);
                return [mix(a,b,start-length*size),y,mix(a,b,start+length*size),y,radius*width*size,depth];
            };
            s.sweep("toe",[toe(-.02,.046,.117),toe(.22,.162,.317),toe(.55,.246,.416),
                toe(.86,.27,.429),toe(1,.203,.349)],end,{sides:14,steps:3,distanceSteps:2,map:paint});
        }
        return;
    }
    // The sole and heel roll as a single mass. Mark the toe valleys in
    // relief and seat each individual nail under its knuckle.
    const pad = bear ? [row(-.42,.02,.489,.513),row(-.18,-.017,.607,.711),row(.114,-.04,.814,.893),
        row(.407,-.039,.969,1.011),row(.711,.011,1,1.057),row(.922,.053,.959,1.008),row(1,.127,.887,.862)]
        : [row(-.31,.04,.47,.54),row(-.07,.01,.6,.78),row(.15,0,.84,.95),
            row(.44,.02,.98,1.03),row(.69,.06,1,1.04),row(.91,.12,.94,.99),row(1,.16,.89,.86)];
    s.sweep(end,pad,end,{
        sides:48, steps:2, chart: digitStudy ? prefix + "toe" : undefined,
        blend: r => smooth((r.c+.28)/.85),
        map: (r, toes) => d.headStudy ? forestCoat(s,pet,.5+.41*r.c,.12+.12*r.t)
            : d.polar ? winterFur(s, .45 + .36 * r.c, .22 + .59 * r.t/6)
            : toes ? s.cloth(5, .5 + .45 * (r.d-x)/width, .09 + .892 * (r.y-top)/(bottom-top))
            : pet.details ? s.cloth(digitStudy ? 8 : 5,.06 + .874 * Math.acos(r.c)/Math.PI,.25 + .729 * (r.y-top)/(bottom-top))
            : s.flank(cx+sw*(.88*r.c-.16),cy+sh*(r.y-top)/(bottom-top)),
        shape(r) {
            const u = (r.d-x)/width, near = Math.max(0,r.c);
            const crease = Math.cos(Math.PI*count*(u+1)) * near * Math.sin(Math.PI * r.t / 6);
            r.z -= (b-a)*(count === 3 ? .095 : .062)*crease;
            r.y += (bottom-top) * .107 * crease;
        },
    });
    if (d.claw) for(let i=0;i<count;i++) {
        const lane=(i+.5)/count*2-1;
        const start = b - (b-a) * (bear ? .088+.295*lane*lane : .089 + .24*lane*lane);
        const length = (b-a)*(bear ? d.claw*(front ? 1.17 : .924)*(1-.22*lane*lane)
            : d.dig ? .132 : d.claw*1.09);
        const claw = (t,e,r)=>[start + length*t,mix(top,bottom,e),width*r,width*r*.91,x+width*lane*(.93+t*.18)];
        const arc = bear ? [claw(-.44,.515,.095),claw(-.082,.393,.142),claw(.203,.369,.14),
                claw(.551,.427,.116),claw(.875,.652,.071),claw(1,.906,.007)]
            : d.vibrissae ? [claw(-.38,.46,.14),claw(.17,.54,.172),claw(.61,.61,.146),
                claw(.84,.67,.073),claw(1,.94,.01)]
            : [claw(-.37,.35,.113),claw(.11,.34,.152),claw(.46,.41,.129),claw(.79,.608,.084),claw(1,.875,.011)];
        s.sweep("nail",sweepPath(arc),end,{
            sides:10, map(r) {
                // A sixth ring rounds the bear's knuckle. Keep the claw
                // inside the same strip of nail paint all the way to its tip.
                const t = r.t * 4 / (arc.length - 1);
                return pet.details?.nail != null ? s.cloth(1,.52+.46*r.s,.095+.21*t)
                    : d.dig ? s.flank(400+8*t+6*r.c,1461+9*t+4*r.s)
                    : s.flank(cx+sw*(.49+.07*t+.06*r.c),cy+sh*(.25+.21*t));
            },
        });
    }
}
