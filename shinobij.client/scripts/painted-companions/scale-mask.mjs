import { interpolate, mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The skull has a broad cheek behind the eyes and a flatter underside.
// Lens and snout lengths are independent of the length of the throat.
const snake=[
    [-92,-1,22,8],[-84,-11,26,17],[-71,-19,29,28],[-46,-26,32,36],
    [-24,-27,32,39],[-10,-24,31,38],[0,-19,29,35],[11,-13,28,32],
    [23,-8,27,28],[35,-3,25,23],[46,1,21,17],[53,5,17,12],[56,8,15,5],[57,10,12,.41],
];

export function scaledHead(s,d){
    const [ex,ey,nx,ny,f]=d.brow;
    const [px,py,mx,my]=d.face;
    const shape=d.snout??snake;
    const eye=shape.find(row=>row[0]===0)[3]*f;
    const depth=(nx-ex)/shape.at(-1)[0];
    const angle=d.view??.684;
    const u=Math.sin(angle),v=Math.cos(angle);
    const mag=(mx-px)/((nx-ex)*u+eye*v);
    const rows=shape.map(([z,high,low,r])=>[ex+(z<0?f:depth)*z,ey+f*low,ex+(z<0?f:depth)*z,ey+f*high,f*r]);
    s.sweep("skull",rows,"head",{
        sides:40,steps:4,chart:"skull",
        shape:p=>{
            const a=(p.z-ex)/f,b=(p.y-ey)/f;
            const orbit=Math.exp(-(a*a/152+b*b/77));
            const ridge=Math.exp(-((a+7)**2/587+(b+11)**2/31));
            p.d*=1-.092*orbit+.113*ridge;
            p.y+=f*(.118*a*orbit+.051*a*ridge);
            if(!d.fish&&!d.primate){
                const jaw=6+.102*a;
                p.d*=1-.081*Math.exp(-((b-jaw-6)**2)/6.31)+.051*Math.exp(-((b-jaw-10)**2)/12);
                p.y+=f*(.151*b*smooth((a-17)/41)+.771*Math.sin(p.a*4.8)*smooth((-a-18)/42));
            }
        },
        map:(p,back)=>{
            if(back&&d.primate)return s.cloth(0,.071+.842*smooth(.722+.006*(p.z-ex)/f+.006*Math.abs(p.d/f)),
                .052+.896*smooth(.508+.0087*(p.y-ey)/f));
            if(back)return s.cloth(0,.052+.896*p.t/(shape.length-1),.884-.785*Math.acos(-p.c)/Math.PI);
            const a=p.z-ex,b=p.y-ey;
            const z=Math.abs(p.d);
            const t=smooth(Math.max(0,a)/(nx-ex));
            const offset=mag*(u*a+v*(eye-z));
            const x=px+offset;
            if(d.primate){
                const dy=b/f;
                const nose=my-py;
                const h=interpolate([[-58,-124],[-11,-22],[0,0],[8,nose*.463],
                    [17,nose],[33,nose+(d.bat?30:46)],[48,nose+(d.bat?57:93)]],dy);
                const limit=mx-(mx-px)*.253*(1-smooth((dy-5)/12));
                const u=Math.min(x,limit);
                const t=smooth((a/f+7)/22);
                const bridge=Math.exp(-((dy-2)**2)/68)*t;
                return s.face(Math.min(mx,u+bridge*4.6),py+h-bridge*4.7);
            }
            const h=mag*(d.zoom??1);
            const y=py+b*h+t*(my-py-(ny-ey)*h);
            // Keep the far orbit out of the projection on a broad forehead.
            const avoidEye=d.fish?smooth((x-px-36)/62)*(1-smooth((y-py+26)/35)):0;
            const local=d.dragon?.342*Math.exp(-(((x-px)**2+(y-py)**2)/948)):0;
            return s.face(Math.min(mx,Math.max(px-188,mix(x,px,local)-35*avoidEye)),mix(y,py,local));
        },
        blend:p=>Math.max(d.primate?smooth((5.152-p.t)/2.772):0,
            d.lava?smooth((p.y-ey-23)/12)*smooth((43-(p.z-ex))/31)*smooth((Math.abs(p.d)-22)/13):0,
            smooth((4.756-p.t)/2.79),
            smooth((p.c-.579)/.396)*(1-smooth((p.t-5.41)/2.168))),
    });
    // Crests spring from between the orbital ridges. The long side fins
    // begin behind the jaw socket, leaving the slit pupils unobstructed.
    if (d.line && !d.ocean) {
        const curl = (path, sign, shade) => {
            const line = path.map(([z,y,x,r]) => [ex+z*f,ey-y*f,r*f,r*.71*f,x*sign*f]);
            s.sweep("foamy fin",sweepPath(line),"head",{
                steps:2,sides:12,streak:[shade,.98],
                map:p=>s.chart("skull",.29+.23*p.t/(line.length-1),.191+.116*p.c),
            });
        };
        if (!d.crystal) for (const sign of [-1,1]) {
            const wave=d.fish ? 1.17 : d.hood ? 1.46 : .92;
            if (!d.horns) curl([[-26,17,7,6],[-42,35,12,12],[-57,42,17,9],
                [-73,46*wave,18,5],[-93,(d.eel?37:53)*wave,16,.14]],sign,.24);
            curl([[-23,-1,31,5],[-47,-1,40,9],[-69,5,46,12],[-91,24*wave,51,7],
                [-107,(d.horns?38:29)*wave,49,.2]],sign,.65);
        }
        if (d.hood || d.eel || d.crystal) curl([[-5,13,0,5],[-11,31,0,11],
            [-28,47,0,7],[-47,51,0,5],[-53,d.eel?56:72,2,.25]],1,.38);
    }
    if(d.horns){
        const [x,y,w,h]=d.horns;
        for(const sign of [-1,1]){
            const horn=(z,b,r,l)=>[ex+(z-8)*f,ey+(b+1)*f,r*f,r*f*.92,sign*f*l];
            const points=[horn(-4,-11,6,22),horn(-6,-17,11,24),horn(-12,-24,10,27),
                horn(-23,-34,7,31),horn(-35,-42,4,32),horn(-46,-47,.17,35)];
            s.sweep("horn",sweepPath(points),"head",{
                sides:24,steps:4,shape:p=>{p.z+=.929*f*Math.sin(6.914*p.t)*p.c;},
                map:p=>s.face(x+w*(.914-.169*p.t-.073*p.c),y+h*(.907-.161*p.t+.081*p.c)),
            });
        }
    }
    if(d.crystal){
        const [a,b,w,h]=d.crystal;
        for(const sign of [-1,1])for(let j=0;j<3;j++){
            const section=(t,r)=>[ex-f*(27+(103-j*21)*t),ey+f*(1+j*8-t*(43-j*22)),r*f,r*f*.49,sign*f*(29+44*t)];
            const rows=[section(-.021,4),section(.118,11),section(.481,14),section(.694,8),section(1,.071)];
            s.sweep("glass fin",sweepPath(rows),"head",{
                sides:8,steps:1,map:p=>s.face(a+w*(.964-.231*p.t),b+h*(.34+.179*j-.062*p.t+.111*p.c)),
            });
        }
    }
}
