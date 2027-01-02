import { bind, interpolate, mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// Follow the centre of the spine and plant the roots below the skin.
// Adjacent rings of quills are staggered, shorter towards the sides.
export function backCover(s, pet, torso, tail) {
    const { design: d, back, head } = pet;
    const [hip, , shoulder, , r] = d.body;
    const onBack = (z,k)=>interpolate(back.map(b=>[b[0],b[k]]),z);
    const onRib = (z, a, rise) => {
        const top = onBack(z,1), bottom = onBack(z,2);
        return [z, (top+bottom)*.5 - (.5*(bottom-top)+rise)*Math.cos(a), (onBack(z,3)+rise)*Math.sin(a)];
    };
    if (d.quills) {
        const moss = pet.trim && pet.id === "standard-46";
        const { long, dark, light } = d.quills;
        const sample = ([x,y,w,h], t,c) => s.flank(x + w * (1-t+.045*c), y + h * (.86-.66*t+.16*c));
        const rows = long ? 9 : 12;
        for (let i=0;i<rows;i++) {
            const f = i/(rows-1), span = 1.61 - f * .81;
            const lanes = Math.floor(span * (long ? 4.1 : 5.9));
            for (let j=-lanes;j<=lanes;j++) {
                if (s.low && i%3===1 && j%2===0) continue;
                if (moss && s.low && i % 4 === 2 && Math.abs(j) < lanes) continue;
                const n=Math.sin(i*4.22+j*2.85);
                const a=span*((j+(i%2 ? .31 : -.25)+.11*n)/lanes);
                const start = mix(hip-.62*r, shoulder+.53*r,f)+n*.074*r;
                const [z,y,x]=onRib(start,a,-r*.21);
                const size= r*(.97+.131*n)*(1-.17*Math.abs(a));
                const reach = (long ? 2.04+.79*f : 1.04+.245*f) * size;
                const lift = long ? 1.43+f*.4 : 1.22-.15*f;
                const quill = (t,w) => {
                    const rise = size * (t*(lift-.71*(1-f)) + (long ? .48 : .143) * Math.sin(Math.PI*t));
                    const width = w * size * (long ? .136 : moss ? .198 : .162);
                    return [z-reach*t, y-rise*Math.cos(a)+size*t*.39*(1-f),width,width*.78,
                        x+rise*.71*Math.sin(a)];
                };
                const strip = (i*2+j+192)%3 === 1 ? light : dark;
                const line = [quill(0,.42),quill(.18,.96),quill(.42,1),
                    quill(.69,.67),quill(.88,.34),quill(1,.018)];
                s.sweep("quill",sweepPath(line),()=>torso({z}),{sides:8,steps:1,
                    map:v=>moss && (i*3+j+21)%5 ? s.wild("moss",.487+.41*v.s,.94-.17*v.t)
                        : sample(strip,v.t/5,v.c),
                });
            }
        }
        if (!long) {
            const [ex,ey]=head.eye;
            const q=head.scale;
            for(let k=0;k<4;k++)for(let i=-3;i<=3;i++){
                if (k<3 && Math.abs(i)>1) continue;
                const a=i*.238+.055*Math.cos(k*.5+i);
                const start = ex-(25+k*13)*q;
                const shaft=(t,w)=>{
                    const r=q*(36+(32-k*3+4*Math.cos(i+k))*t);
                    return [start-(32+4*k)*q*t,ey-r*Math.cos(a),w*q,w*q,Math.sin(a)*r];
                };
                s.sweep("crest",sweepPath([shaft(0,6),shaft(.4,9),shaft(.8,5.5),shaft(1,.1)]),"head",
                    {sides:8,steps:1,map:v=>moss ? s.wild("moss",.485+.42*v.s,.873-.27*v.t)
                        : sample(i%2?light:dark,v.t/3,v.c)});
            }
        }
    }
    if (d.scales) {
        // Domed transverse bands on the armadillo, a separate fan of
        // overlapping pointed scales on each of the pangolin's ribs.
        const { banded, tile:[u,v,w,h] } = d.scales;
        const n = banded ? 7 : 6;
        for(let i=0;i<n;i++){
            const f = i/(n-1), z = mix(hip-.84*r,shoulder-.3*r,f);
            if (banded) {
                const span=1.81-.61*f;
                const dome = (t,growth) => {
                    const a=z+t*r*.53;
                    return [a,onBack(a,2)+growth*r,a,onBack(a,1)-growth*r,onBack(a,3)+growth*r];
                };
                s.sweep("band",[dome(-.6,.061),dome(-.48,.126),dome(-.36,.164),dome(.23,.145),
                    dome(.38,.089),dome(.46,-.073)],torso,{
                    sides:26,start:-span,arc:2*span,
                    shape(p) {
                        p.z+=r*.143*p.c-r*.25*Math.abs(p.s);
                        p.y-=r*.027*Math.cos(6*p.a);
                    },
                    map:p=>s.flank(u+w*(.01+.978*p.t/5),v+h*(Math.abs(p.a)/span*.92)),
                });
            } else {
                const size = r*(1.16-.18*f);
                const span=1.53-.54*f;
                const lanes=Math.round(span*2.33);
                for(let j=-lanes;j<=lanes;j++){
                    const a=(j+(i%2===1?.23:-.21))*.41;
                    const [base,y,x]=onRib(z,a,.043*r);
                    scale(s,"lamella",()=>torso({z}),[base,y,x],a,size,[u,v,w,h],0);
                }
            }
        }
        // Root each scale in the right moving portion of the tail, never
        // in the nearest part of the pelvis when the tail is curved.
        const points=d.plume;
        const m = (points.length-1)*2;
        for(let i=1;i<m-1;i++) {
            const t=i*.5, k=Math.floor(t);
            const [z,y,width]=points[k].map((n,j)=>mix(n,points[k+1][j],t-k));
            const slope = Math.atan2(points[k+1][1]-points[k][1],points[k][0]-points[k+1][0]);
            const size = Math.max(width,r*.097);
            if (banded) {
                const plate=(t,l)=> [z- Math.cos(slope)*t*r*.23,y+Math.sin(slope)*t*r*.23,size*l];
                s.sweep("tail_band",sweepPath([plate(-.69,.86),plate(-.54,1.04),plate(.38,1.14),
                    plate(.58,1.06),plate(.68,.91)]),()=>bind(tail,t),{
                    sides:16,map:p=>s.flank(u+w*(1-p.t/4),v+h*(.14+.71*Math.acos(p.c)/Math.PI)),
                });
            } else {
                for(let j=-2;j<=2;j++){
                    const a=(j+(i%2?.1:-.1))*.7;
                    scale(s,"tail_scale",()=>bind(tail,t),
                        [z-Math.sin(slope)*width*.86*Math.cos(a),y-Math.cos(slope)*width*.86*Math.cos(a),width*Math.sin(a)*.87],
                        a,Math.max(size*1.49,r*.41),[u,v,w,h],slope);
                }
            }
        }
        if (!banded) {
            const [ex,ey]=head.eye;
            for(let i=0;i<5;i++)for(let j=-2;j<=2;j++){
                const z=ex-head.scale*(50-i*11);
                const a=j*.43;
                scale(s,"brow_scale","head",
                    [z,ey-(41-i*4)*head.scale*Math.cos(a),head.scale*(42-i*2)*Math.sin(a)],a,head.scale*45,[u,v,w,h],-.28);
            }
        }
    }
}

function scale(s,name,skin,[z,y,x],a,r,[u,v,w,h],slope) {
    const point=(t,across,depth,rise)=>{
        const cx=z-r*t*Math.cos(slope), cy=y+r*t*Math.sin(slope);
        return [cx,cy+r*(depth-rise),cx,cy-r*(depth+rise),r*across,x,t];
    };
    const rows=[point(-.09,.09,.041,-.104),point(.07,.196,.084,.03),
        point(.26,.267,.098,.115),point(.48,.234,.079,.139),point(.68,.119,.057,.167),point(.81,.012,.01,.195)];
    s.sweep(name,rows,skin,{sides:10,steps:1,
        shape(p){
            const l=p.d-x,t=p.other[0];
            const height=y+r*t*Math.sin(slope)-p.y;
            const Y=height*Math.cos(a)-l*Math.sin(a);
            p.y=y+r*t*Math.sin(slope)-Y*Math.cos(slope);
            p.z-=Y*Math.sin(slope);
            p.d=x+l*Math.cos(a)+height*Math.sin(a);
        },
        map:p=>s.flank(u+w*(.94-.17*p.t-.063*p.s),v+h*(.5-.42*p.s-.08*p.c)),
    });
}
