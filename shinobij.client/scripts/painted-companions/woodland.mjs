import { curve, interpolate, mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// Radial growth from the coat. The normal follows the roll of the rib cage.
// Each blade keeps a cambered cross section all the way to its pointed tip.
function blade(s, bind, key, origin, angle, turn, length, breadth, curl) {
    const [z,y,d] = origin;
    const ny = -Math.cos(angle), nx = Math.sin(angle);
    const dz = Math.cos(turn), dx = Math.sin(turn);
    const petal = key === "petal";
    const marks = petal ? [[0,.13],[.37,.75],[.724,1],[.932,.671],[1,.08]]
        : [[0,.08],[.32,.923],[.547,.967],[.824,.474],[1,.027]];
    const path = marks.map(([t,w]) => {
        const rise = length * t * (curl + (petal ? .34 - .57*dz : .49) * t);
        const h = y + ny*rise + nx*dx*t*length;
        const x = d + nx*rise - ny*dx*t*length;
        const a = z + length * (t*dz + .093*Math.sin(t*Math.PI));
        return [a,h,a,h,w*breadth,x,t];
    });
    s.sweep(petal ? "blossom" : "spring leaf", path, bind, {
        sides: 8, steps: 2,
        shape(p) {
            const across = p.s * p.radius;
            const high = p.radius * (p.c*.197 + .387*p.s*p.s);
            p.z -= across*dx;
            p.y += across*dz*nx + ny*high;
            p.d += high*nx - across*dz*ny;
        },
        map: p => s.wild(key,.5+.473*p.s,.98-.935*p.other[0]),
    });
}

export function woodland(s, pet, torso) {
    const [hip, , shoulder, , r] = pet.design.body;
    const onBack = (z,i) => interpolate(pet.back.map(p=>[p[0],p[i]]), z);
    const rib = (z,a,h) => {
        const top=onBack(z,1), bottom=onBack(z,2);
        return [z,(top+bottom)*.5 - Math.cos(a)*((bottom-top)*.5+h*r),
            (onBack(z,3)+h*r)*Math.sin(a)];
    };
    if (pet.id === "standard-46") {
        // Nest the bases below the wind-combed spines. The small stamens
        // emerge from one rounded calyx, following precisely its skinning.
        for (const [t,a,rise,size] of [[.22,.677,.397,1.26],[.22,-.677,.397,1.26],
            [.61,.417,.644,.911],[.61,-.417,.644,.911],[.104,0,.519,.863]]) {
            const z=mix(hip,shoulder,t), pos=rib(z,a,rise);
            const root=rib(z,a,rise-.65);
            const owner=()=>torso({z});
            const stalk = (f,rad) => {
                const m=mix(pos[1],root[1],f);
                return [z-r*rad,m,z+r*rad,m,r*rad,mix(pos[2],root[2],f)];
            };
            s.sweep("flower bud",[stalk(-.17*size,.01),stalk(-.093*size,.118*size),
                stalk(0,.141*size),stalk(.23,.105*size),stalk(1,.165*size)],owner,{
                sides:10,steps:2,map:p=>s.wild("amber",.52+.421*p.c,.133+.178*p.t),
            });
            for(let i=0;i<5;i++){
                const theta=i*Math.PI*.4+t*2.3;
                blade(s,owner,"petal",pos,a,theta,.354*r*size,.175*r*size,.12);
            }
            if (t<.5) for (const angle of [1.67,3.4]) {
                const leaf = rib(z,a,rise-.18);
                blade(s,owner,"leaf",leaf,a,Math.sign(a||1)*angle,.77*r*size,.164*r*size,-.043);
            }
        }
    } else if (pet.id === "rare-49") {
        // A climbing vine, two arches with the tips turned away from the
        // neck. Place each thorn and leaf directly on its parent curve.
        for (const sign of [-1,1]) {
            const knots = [
                [-.3,.31,-.32,.134],[-.15,.36,.214,.162],[.045,.46,.49,.158],
                [.186,.58,.441,.152],[.337,.77,.176,.121],[.51,.837,.202,.149],
                [.72,.666,.49,.135],[.897,.429,.48,.114],[.986,.241,.274,.082],
                [.945,.174,.071,.058],[.837,.166,-.113,.021],
            ].map(([t,a,h,w])=>[...rib(mix(hip,shoulder,t),a*sign,h),r*w,a*sign]);
            s.sweep("bramble",sweepPath(knots.map(([z,y,d,w])=>[z,y,w,w,d])),torso,{
                sides:14,steps:4,distanceSteps:2,
                map:p=>s.wild("vine",.17+.67*p.t/10+.111*p.s,.882-.757*p.t/10+.087*p.c),
            });
            for (const [index,u] of [1.25,2.31,3.34,4.74,5.64,6.72,7.79].entries()) {
                const [z,y,d,w,a] = curve(knots,u);
                const owner=()=>torso({z});
                const reach=[.69,1.14,.578,.793,.549,1.07,.728][index];
                const outer = index%2===0;
                const stab = (t,rad) => [z-r*t*(.01+.347*t)*reach,y-r*t*.449*reach,
                    w*rad*.84,w*rad*.68,d+r*t*sign*(outer ? .343 : .166)];
                s.sweep("thorn",sweepPath([stab(0,1),stab(.3,.913),stab(.622,.57),stab(1,.02)]),owner,{
                    sides:10,steps:2,map:p=>s.wild("amber",.51+.433*p.s,.956-.308*p.t),
                });
                const point=[z,y,d];
                if(outer) {
                    blade(s,owner,"leaf",point,a,sign*2.71,.671*r,.152*r,-.112);
                    blade(s,owner,"leaf",point,a,sign*1.72,.483*r,.121*r,-.239);
                } else {
                    blade(s,owner,"leaf",point,a,sign*2.12,.766*r,.193*r,-.379);
                    blade(s,owner,"leaf",point,a,sign*1.48,.779*r,.197*r,-.337);
                }
            }
        }
    } else if (pet.id === "rare-9") {
        // A line of progressively longer ember spines, growing into the
        // rough hackles at the shoulders of the boar.
        for (let lane=-2; lane<=2; lane++) for (let i=0;i<7;i++) {
            if (s.low && (Math.abs(lane)===1 && i%2===0)) continue;
            const f=i/6, a=lane*.329;
            const z = mix(hip-r*.09,shoulder+r*.38,f) - .17*r*(lane%2);
            const [ ,y,d] = rib(z,a,-.132);
            const depth=(1.01+f*.68-.114*Math.abs(lane))*r;
            const barb=(t,w)=>[z-depth*t*(.94-.239*f),y-depth*t*(.32+.21*t+.211*f)*Math.cos(a),
                w*r,w*r*.79,d+depth*t*.83*Math.sin(a)];
            s.sweep("ember quill",sweepPath([barb(0,.08),barb(.24,.154),barb(.583,.123),
                barb(.811,.074),barb(1,.004)]),()=>torso({z}),{
                sides:10,steps:2,streak:[.52,.91,.445,.997],
                map:p=>s.wild(i%3===0?"amber":"magma",.498+.436*p.s,.978-.237*p.t),
            });
        }
    }
}
