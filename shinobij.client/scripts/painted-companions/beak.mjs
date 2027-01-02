import { mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// Ordinates measured relative to the centre of the eye. Sweep from the
// nape to the end of the jaw, then wrap the socket and the bridge into
// separate halves of the same UV island.
const turtle = [
    [-103,-1,16,8],[-92,-15,34,32],[-75,-26,47,45],[-53,-31,55,52],
    [-30,-33,55,54],[-13,-30,51,51],[0,-26,48,45],
    [11,-19,44,41],[26,-12,37,36],[39,-8,33,28],
    [48,-4,33,22],[54,1,31,16],[58,7,27,9],[60,16,25,1],
];

export function beak(s,pet) {
    const d=pet.design;
    const [ex,ey,nx,ny,f]=d.skull;
    const [px,py,mx,my]=d.face;
    const sections=d.cranium ?? turtle;
    const side = sections[6][3];
    const scale = (mx-px)/((nx-ex)*.711 + side*f*.701);
    const gap = Math.max(1,nx-ex);
    const length = sections.at(-1)[0];
    const zScale = gap/length;
    const local = sections.map(([z,top,bottom,width])=>{
        const x=ex+z*(z>0?zScale:f);
        const down=(ny-ey-20*f)*smooth(z/length);
        return [x,ey+bottom*f+down,x,ey+top*f+down,width*f];
    });
    s.sweep("skull",local,"head",{
        sides:36,steps:3,chart:"skull",
        shape(v) {
            const a=(v.z-ex)/f,b=(v.y-ey)/f;
            const socket=Math.exp(-(a*a/217+b*b/133));
            const shelf=Math.exp(-(a*a/505+(b+13)*(b+13)/39));
            v.d*=1-.083*socket+.119*shelf;
            if(!d.cranium) {
                const ridge=Math.exp(-((a+13)**2)/400);
                v.y-=f*ridge*2.4*(1-v.c*v.c);
                v.d*=1-.172*smooth((a-19)/33)*smooth((b-19)/9);
            }
        },
        map:(v,back)=>{
            const t=v.t/(sections.length-1);
            if(back) return s.cloth(0,.036+.93*t,.02+.96*Math.acos(v.c)/Math.PI);
            // The nose and eye fix both ends of the perspective fit.
            const u=px+scale*((v.z-ex)*.711+(side*f-Math.abs(v.d))*.701);
            const weight=smooth((v.z-ex)/gap);
            const h=py+(v.y-ey)*scale+(my-py-(ny-ey)*scale)*weight;
            const limit=d.cranium?mx-3-23*smooth((v.y-ny)/(.41*gap)):Infinity;
            return s.face(Math.min(limit,Math.max(pet.front[0]+6,u)),h);
        },
        blend:v=>Math.max(smooth((3.73-v.t)/2.69),
            smooth((v.c-.63)/.37)*(1-smooth((v.t-7.63)/2.28))),
    });
    if (!d.cranium) {
        const points = d.crown ? 1 : d.keel ? 3 : 2;
        for (let i = 0; i < points; i++) {
            const splay = (i - (points - 1) * .5) * 24;
            const size = 1 - Math.abs(splay) / 93;
            const crystal = (a,w) => [ex - f*(21 + size * a * 37), ey - f*(22 + a * 41 * size),
                w*f*size, w*f*size, f*splay*(.72+a*.54)];
            s.sweep("mineral", sweepPath([crystal(-.14,7),crystal(.37,12),crystal(.68,10),crystal(1,.17)]),
                "head", { sides:6,steps:1,streak:[.26 + .22*i,1,.2,1],map:q=>s.cloth(0,.4 + .265*q.c,.14 + .21*q.t) });
        }
        // Layer the cheek scutes down the hinge of the jaw. The roots
        // follow the head and the lower edges give way as the neck turns.
        for (let j=0;j<3;j++) for(let i=0;i<5;i++) for(const sign of [-1,1]) {
            const along=i/4, z=-34-i*14+j*1.8;
            const y=-21+j*21+.8*i*i;
            const out=47+8*Math.sin(j*1.4)-.71*i*i;
            const tip=d.crown?1.264:d.keel?1.08:.796;
            const path=(a,w)=>[ex+f*(z-29*a*tip),ey+f*(y+tip*a*(13+8*along)),
                w*f,(w*.39+1)*f,sign*f*(out-6.5+a*(15.6-5*along))];
            s.sweep("cheek",sweepPath([path(0,6),path(.27,13),path(.58,13),
                path(.86,6.1),path(1,.29)]),[[0,"head"],[2,"head"],[6.8,"neck"]],{
                sides:10,map:p=>s.face(px-56-.559*i*21-(p.t*10+10*p.c),
                    py-31+25*j+7*i+8*p.t-14*p.c),
            });
        }
    }
    if(d.crown) {
        const [u,v,w,h]=d.crown;
        for(const sign of [-1,1]) {
            const rows=[[-32,-16,11,22],[-46,-27,13,27],[-67,-39,11,32],
                [-89,-50,9,37],[-107,-53,5,41],[-121,-51,.32,47]];
            s.sweep("horn",sweepPath(rows.map(([z,y,r,x])=>[ex+z*f,ey+y*f,r*f,r*f,x*f*sign])),
                "head",{sides:14,steps:3,map:p=>s.face(u+w*(.87-.14*p.t),v+h*(.77-.12*p.t-.12*p.c))});
        }
    }
    if(d.hackle) {
        const [u,v,w,h]=d.hackle;
        s.joint("crest","head",ex-39*f,ey-26*f);
        for(let j=-2;j<=2;j++) {
            const lane=j/2, curl=lane*lane;
            const lock=(a,b,r)=>[ex-f*a,ey+f*(b+17*curl),f*r,f*r,f*lane*(19+.13*a)];
            const path=[lock(23,-21,5),lock(49,-39,13),lock(81,-41,14),
                lock(124,-28,12),lock(155,-26,9),lock(178,-32,5),lock(187,-42,.5)];
            s.sweep("crest",sweepPath(path),[[0,"head"],[1,"head"],[3,"crest"]],{sides:12,steps:3,
                map:t=>s.face(u+w*(.94-.15*t.t),v+h*(.36+.18*Math.cos(1.2*t.t)-.17*t.c))});
        }
    }
}
