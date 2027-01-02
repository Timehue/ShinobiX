import { mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// Keep the carapace rigid as the hips and shoulders roll underneath it.
// Each course follows the dome, leaving its lower lip above the next.
// The bottom skirt flexes with the nearest shoulder instead.
export function shell(s, pet, torso, look) {
    const d=pet.design;
    const [aft,bow,rim,top,radius,tilt=0]=d.shell;
    const r=(bow-aft)*.5, center=bow-r, height=rim-top;
    const iron=Boolean(look.armor);
    const kiln = pet.trim && pet.id === "standard-45";
    const ellipse=(frac,y,x=frac) => [center-r*frac,y,center+r*frac,y,radius*x];
    const edge = (v,t) => {
        const lane=Math.abs(Math.sin(6*v.a));
        return tilt*v.c + t*height*(.047*lane+.026*Math.cos(v.a*4));
    };
    // Separate overlapping lames, each with a bound edge. A continuous
    // circumference UV makes thin stripes at the wraps on a reduced mesh.
    const laps=iron?14:look.small?10:12;
    const dist=Boolean(s.low);
    for(let i=0;i<laps;i++){
        const a=(i+.5)*2*Math.PI/laps;
        const run=[[0,.53,.839],[.22,.87,.964],[.44,.98,1],[.7,1.045,1.027],
            [.936,1.084,1.045],[1,1.083,1.045],[1.015,1.061,1.005],[.974,1.037,.964],[.78,.91,.87]];
        s.sweep("skirt",(dist?[run[0],run[2],run[4],run[5],run[6],run[8]]:run).map(([t,w,R])=>[center-w,rim,center+w,rim,w,0,t,R]),torso,{
            sides:16,steps:2,
            shape(v) {
                const [t0,radial]=v.other;
                // The plates meet under the dome before they flare out.
                // A six-sided ring samples 60 and 120 degrees instead of
                // the widest point. Recover that width at either detail.
                const across = Math.sin(Math.round(v.n / 4) * 2 * Math.PI / v.n);
                const width = t0 <= 1 ? Math.max(v.radius, 1.065) : v.radius;
                const lane = v.s * width / across;
                const theta=a+lane*Math.PI/laps,side=Math.cos(theta);
                const t=t0*t0*(3-2*t0);
                const rad=radial+.029*v.c-.023*lane+t*.048;
                const opening=smooth((-side-.824)/.118);
                const bottom=(d.ground-rim)*(.34+.163*Math.cos(4*theta-.16)-.061*Math.abs(lane))*(1-.89*opening);
                v.y=rim+(tilt*side)-.263*height*(1-t)+bottom*t+.029*height*v.c;
                v.z=center+r*rad*side; v.d=radius*rad*Math.sin(theta);
                v.y-=.034*height*opening;
                if (iron) v.y+=t*height*(.064-.148*Math.abs(lane)**1.48);
            },
            split:v=>dist?v.t>=3&&v.t<4:v.t>=5&&v.t<(iron?6:7),
            map(v,edge) {
                if(iron)return s.wild(edge?"gilt":i%2?"cloud crest":"blue steel",
                    .5+.449*v.s*v.radius,.013+.964*v.other[0]);
                if(look.peak)return s.wild(edge?"gilt":i%3===1?"cloud crest":"navy braid",
                    .5+.437*v.s*v.radius,.03+.903*v.other[0]);
                if(look.pottery&&i%3===1)return s.wild(edge?"gilt":"ochre brocade",.5+.408*v.s*v.radius,.08+.89*v.other[0]);
                if(look.blade)return s.wild(edge?"gold":i%2?"stained leather":look.hook?"night satin":"ochre brocade",
                    .5+.438*v.s*v.radius,.046+.911*v.other[0]);
                return s.wild(edge?look.rim:look.shell,.5+.402*v.s,.026+.911*v.other[0]);
            },
        });
    }
    const skirt= (v,p) => {
        return s.wild(p?look.shell:look.rim,.5+.432*(v.z-center)/r,.046+.887*Math.abs(v.d)/radius);
    };
    const rings = [[.032,.01],[.32,.067],[.523,.16],[.696,.31],[.823,.47],
        [.919,.647],[.974,.848],[1,.969],[1.037,1.032],[.982,1.074],[.71,1.148],[.06,1.13]];
    s.sweep("carapace",rings.map(([a,t])=>ellipse(a,top+t*height)),"spine",{
        sides:56,steps:2,chart:"shell",map:skirt,blend:v=>smooth((6-v.t)/3.7),
        shape(v) {
            v.y+=edge(v,Math.min(1,v.t/8))*.82;
            // The hatchling's slate swatch has a pale mineral vein across
            // its middle. Keep the exposed base between the sage plates in
            // the moss band so their seams shade evenly as they flex.
            if (look.small) v.paint = [Math.min(v.j, v.n-v.j) * 2 / v.n, .31 * v.t / (rings.length-1)];
        },
    });
    const courses=3;
    for(let n=0;n<courses;n++) {
        const count=iron?[5,8,12][n]:[6,10,14][n];
        for(let i=0;i<count;i++) {
            const a=(i+(n%2?.5:0))*Math.PI*2/count;
            const upper=(n-.28)*1.48/courses;
            const lower=(n+1.09)*1.48/courses;
            const start=(n===0?.121:upper);
            const sections=[[0,.09,-.06],[.16,.73,.008],[.4,1.031,.032],[.72,1.05,.046],
                [.925,.961,.037],[1,.83,.029],[1.012,.764,-.021],[.98,.75,-.124],[.61,.45,-.283]];
            const rows=sections.map(([f,b,d])=>[center-b,top,center+b,top+.4,b,0,f,d]);
            const bumped=(v,theta,arc,h)=> {
                const m= Math.sin(arc)*(1+h);
                const centerZ = center+r*m*Math.cos(theta);
                const centerX = radius*m*Math.sin(theta);
                const y= rim-height*Math.cos(arc)*(1+h)+tilt*m*Math.cos(theta);
                v.z=centerZ;v.y=y;v.d=centerX;
            };
            s.sweep("scute",dist?[rows[0],rows[2],rows[3],rows[5],rows[6],rows[8]]:rows,"spine",{
                sides:16,
                shape(v) {
                    const [f,raised]=v.other;
                    const across=v.radius*v.s;
                    const angle=a+across*Math.PI/count;
                    const bottom=lower-(kiln?.165:.108)*Math.abs(across)**1.35+.033*Math.sin(a*3);
                    const arc=mix(start,bottom,f);
                    const bump = raised + .077*v.c+.012*Math.sin(3*a)
                        - .07*(1-v.c) - .038*Math.abs(across)-.101*(1-f)*(1-n*.36);
                    bumped(v,angle,arc,kiln?bump*.68:bump);
                    v.y+=.043*height*Math.abs(across)-height*(.028+.024*d.keel)*v.c*Math.cos(arc);
                    if (d.keel) v.y-=height*.063*f*(1-Math.abs(across));
                },
                split:v=>dist?v.t>=3&&v.t<4:v.t>=5&&v.t<(iron?6:7),
                map:(v,edge)=>s.wild(iron?edge?"gilt":n===1?"pattern steel":"blue steel":edge?look.rim:look.shell,
                    .5+.42*v.s*v.radius+.031*Math.sin(i*3.91),.075+.84*v.other[0]-.048*v.c),
            });
        }
    }
    const peak=top-height*.012;
    s.sweep("keystone",[[.27,.12],[.319,.035],[.303,-.036],[.184,-.089],[.019,-.12]]
        .map(([rad,t])=>ellipse(rad,peak+height*t)),"spine",{
        sides:24,shape:v=>{v.y+=Math.cos(6*v.a)*height*.018;},
        map:v=>s.wild(look.rock,.5+.37*(v.z-center)/(.32*r),.5+.37*v.d/(radius*.32)),
    });
    // Vary the mineral growth with the structure underneath. Leave a
    // clearing around the sprout and the final form's mountain pine.
    const clay = pet.id === "standard-45";
    const count = d.pine ? 3 : d.sprout || clay ? 2 : iron ? 5 : d.rocks ? 4 : 3;
    for (const sign of [-1, 1]) for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const z = center + r * (.57 - 1.23 * t);
        const x = radius * (d.rocks ? .51 : iron ? .31 : .26 + .12 * t);
        const h = Math.sqrt(1 - ((z-center)/r) ** 2 - (x/radius) ** 2);
        const y = rim - height * h - .012 * tilt;
        const size = height * (d.sprout ? .36 : d.pine ? .55 : d.rocks ? .72 : clay ? .28 : iron ? .52 : .49)
            * (iron && pet.trim ? 1.04+.61*Math.sin(Math.PI*t) : 1)
            * (.87 + .28 * Math.sin((t + .04) * Math.PI));
        const width = radius * (clay ? .32 : iron ? .148 : .201) * (.97 + .14 * Math.sin(i * 4));
        const row = (u, q) => {
            const arc = kiln ? .04*Math.max(0,u)**2 : 0;
            const a = z - (iron ? 1.02 : .48) * size * u, b = y - size * (u-arc);
            const flare = pet.trim && iron ? .26*Math.max(0,u)**2 : arc;
            return [a-q*width, b, a+q*width, b, width*q*.78, sign*(x + size*(u*(.36+.19*t)+flare))];
        };
        s.sweep("mineral", [row(-.37,.57),row(.16,1),row(.67,.82),row(1,.022)], "spine", {
            sides: 6, steps: 1, streak: [.26 + .39*t, 1, .22, .98],
            map: p => s.wild(iron?"blue steel":look.rock,.26 + p.c * .171,.79 - .22*p.t),
        });
    }
    if(d.rocks) {
        const chunk = (z,y,x,width,elev,j) => {
            const row=(f,t)=>[z-width*t+width*f*.14,y-elev*f,z+width*t+width*f*.14,y-elev*f,width*t*.947,x];
            const crag=d.sprout? [row(-.11,.56),row(.02,.87),row(.44,1),row(.76,.82),row(.94,.51),row(1,.1)]
                : [row(-.18,.56),row(.09,1),row(.61,.76),row(.82,.63),row(.98,.23),row(1,.119)];
            s.sweep("rock",crag,"spine",{
                sides:d.sprout?16:9,steps:d.sprout?2:1,
                shape(p){
                    p.y+=Math.sin(j+p.a*3+p.t*.8)*elev*(d.sprout?.047:.112);
                    p.z+=Math.sin(j*1.3+p.a*4)*width*.12;
                },
                map:p=>s.wild(look.rock,.51+.383*p.c+.064*Math.sin(j),.96-.88*p.t/5),
            });
        };
        for(let j=0;j<7;j++) {
            const a=j*.812;
            chunk(center+r*.533*Math.sin(a),top+.42*height,.49*radius*Math.cos(a),r*(.236+.07*Math.sin(j)),
                height*(d.sprout?.498:d.pine?1.143:.614)*(.84+.21*Math.cos(j)),j);
        }
        chunk(center+r*.156,top+.23*height,0,r*.35,height*(d.sprout?.385:d.pine?1.816:.835),4);
        if(d.pine) mountainPine(s,d);
        if (d.sprout) {
            const [z,y]=d.sprout;
            for(let j=-2;j<=2;j++){
                const leaf=(t,b)=>[z+t*22*j,y-t*(41-5*Math.abs(j)),b,b*.62,j*8*t];
                s.sweep("leaf",sweepPath([leaf(0,2),leaf(.42,5),leaf(.67,8),leaf(1,.26)]),"spine",
                    {sides:8,map:p=>s.wild("leaf",.5+.39*p.c,.91-.27*p.t)});
            }
        }
    }
}

function mountainPine(s,d) {
    const [base,level] = d.pine;
    const z=base-43,y=level-16,f=.83;
    const trunk = [[0,23,23],[1,-8,17],[11,-29,13],[3,-49,11],[-27,-66,9],[-20,-80,7],[9,-94,5],[5,-119,2]];
    const limb=(path,name)=>s.sweep(name,sweepPath(path.map(([u,v,r,x=0])=>[z+u*f,y+v*f,r*f,r*f,x*f])),
        "spine",{sides:10,steps:2,map:p=>s.wild("cedar",.5+.39*p.c,.937-p.t/path.length*.84)});
    limb(trunk,"trunk");
    for(const [j,[u,v,x]] of [[-98,-44,6],[-73,-81,-21],[63,-94,5],[1,-116,12],[-37,-89,44]].entries()) {
        const ay=j===0?-31:-70;
        limb([[j===0?2:-21,ay,6],[.38*u,v+17,5,x*.31],[.69*u,v+12,3.9,x*.67],[u,v,2,x]],"branch");
        for(let k=-2;k<=2;k++) {
            const cx=z+f*(u+17*k),cy=y+f*(v+1.72*k*k),tx=f*(x+11*Math.sin(k*3+j));
            const p=(g,r)=>[cx-r*f,cy+g*f,cx+r*f,cy+g*f,.86*r*f,tx];
            s.sweep("bough",[p(4,8),p(2,26),p(-7,23),p(-12,11),p(-15,2)],"spine",{
                sides:14,steps:1,shape:q=>{q.y+=Math.sin(5*q.a+1.04*k)*3*f;},
                map:q=>s.wild("leaf",.5+.38*q.c,.932-.199*q.t+.062*q.s),
                groom:{count:29,style:(t,c,l)=>t>.66?{along:.88,across:.36*l,length:12*f,spread:.18,lift:.54}:null},
            });
        }
    }
}
