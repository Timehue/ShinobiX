import { bind, mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The manticore's long thumb forms the leading edge. The remaining
// digits support three pointed bays of taut skin. Their ends are on
// sampled rings, so even the smaller model keeps the concave cutouts.
function stormWing(s, bones, shape, drop, width) {
    const tips = [[0,.58],[.3125,1.018],[.625,1.096],[.84375,1.112],[1,1.016]];
    const web = f => {
        const bay = tips.findIndex(([end], i) => i && f <= end);
        const [a, start] = tips[bay-1], [b, end] = tips[bay];
        const k = (f-a)/(b-a);
        const arc = Math.sin(Math.PI * k);
        const top = .052 + f*(.252+.712*f);
        const bottom = mix(start,end,k) - [.22,.295,.233,.103][bay-1]*arc;
        const depth = 1.055+.37*f+.093*Math.sin(Math.PI*f);
        const bow = Math.max(.004,(bottom-top)*.079);
        return { top, bottom, depth, bow };
    };
    const rings = s.low ? 32 : 64;
    const rows = Array.from({length:rings+1}, (_,i) => {
        const f = i/rings, { top,bottom,depth,bow } = web(f);
        const row = shape(f,(top+bottom)/2,Math.max(.36,(bottom-top)*drop/2),1,depth);
        row[4] = drop * bow;
        return row;
    });
    s.sweep("sail",rows,v=>bones(v.t,rings),{
        sides:16, steps:1, streak:[.59,.71,.09,.96],
        map:p=>s.flank(354-178*p.t/rings,1209+68*p.t/rings-15*p.c),
    });
    for (const [index,[f]] of tips.slice(1).entries()) {
        const n = s.low ? 12 : 24;
        const path = Array.from({length:n+1}, (_,i) => {
            const t = i/n, u = t*f;
            const { top, bottom, depth, bow } = web(u);
            const crest = f === 1;
            const arc = mix(.126,tips[index+1][1],t*(.38+.62*t));
            const fraction = crest ? .035 : Math.max(.04,Math.min(.996,(arc-top)/(bottom-top)));
            const surface = depth + 2*Math.sqrt(fraction*(1-fraction))*bow*drop/width;
            const size = (.006 + (crest ? .127 : .079)*(1-t**2)) * width;
            const row = shape(u,mix(top,bottom,fraction),size,1,surface);
            row[4] = size*.77;
            return row;
        });
        s.sweep("wing_finger",path,v=>bones(v.t*f,n),{
            sides:10, steps:1, streak:[.24+.118*index,1,.14,.98],
            map:p=>s.flank(339-104*p.t/n,1187+41*p.t/n+3*p.c),
        });
    }
}

// The primaries overlap in a shingled fan. Both this fold and the
// membrane use three pivots, including an independently moving wrist.
export function foldedWings(s, pet, spec) {
    const { roots: [z, y, width], elbow: [elbow, crown], tip: [end, tip], membrane } = spec;
    const length = elbow - end, drop = tip - crown;
    const pegasus = pet.trim && pet.design.muzzle === "horse";
    for (const [side, sign] of [["L",1],["R",-1]]) {
        const bone = part => "wing_" + part + "." + side;
        const shoulder = bone("upper"), joint = bone("mid"), wrist = bone("tip");
        s.joint(shoulder,"chest",z,y,width * .58 * sign);
        s.joint(joint, shoulder,elbow,crown + drop * .19,width * 1.12 * sign);
        s.joint(wrist, joint,elbow - length * .5,crown + drop * .49,width * 1.22 * sign);
        const arm = (u, d, dz, r) => {
            const e = mix(z, elbow, u) + width * dz, h = mix(y,crown,u);
            return [e - width * r, h, e + width * r, h, width * r * .49, width * d * sign];
        };
        const storm = membrane && pet.trim;
        s.sweep("wing_arm", [arm(0,.61,0,.29),arm(.31,.83,-.29,.67),arm(.62,1,-.43,.79),
            arm(.84,1.12,-.37,.61),arm(.93,1.14,-.19,.33),arm(.98,1.12,-.18,.05)],
        [[0,"chest"],[1.6,shoulder],[4.5,joint]], { sides: 18, steps: 3,
            streak: storm ? [.48,.83,.045,.94] : pegasus && [.49,.746,.05,.89],
            map: v => s.flank(spec.carpal[0] + spec.carpal[2]*(.5+.48*v.c),
                spec.carpal[1] + spec.carpal[3]*(1-v.t/5)) });
        const shape = (f, u, w, span, d) => {
            const reach = elbow - f * length * span;
            const high = crown + drop * (u - (membrane ? .13 : .08) * Math.sin(f * Math.PI));
            return [reach, high + w, reach, high - w, Math.max(.32, w * .35), sign * width * d];
        };
        const bones = (i, n) => bind([[0, shoulder],[.21, joint],[.47, joint],[.78, wrist]],i/n);
        if (storm) {
            // Sweep the thumb back from the elbow. Its base follows the
            // radius until the last joint before curling free of the sail.
            const thumb = [arm(.29,.94,-.27,.10),arm(.52,1.22,-.23,.22),arm(.74,1.36,-.07,.25),
                arm(.91,1.27,-.11,.206),arm(1.02,1.22,-.22,.15),arm(1.102,1.24,-.44,.09),arm(1.145,1.28,-.72,.01)];
            s.sweep("thumb",thumb,[[0,shoulder],[3.5,joint]],{
                sides:12, steps:3, distanceSteps:2, streak:[.33,.95,.06,.98],
                map:v=>s.flank(336-12*v.t,1239-7*v.t+5*v.c),
            });
            stormWing(s,bones,shape,drop,width);
        } else if (membrane) {
            // A scallop between each two knuckles. The edge dips and
            // rises in physical space along the wing's outer fingers.
            const edge = f => {
                const upper = f*f*.765 + f*.18;
                const lower = Math.min(1.18, upper + .56*(1-f) + .15*Math.sin(3.17*Math.PI*f)**2);
                return [upper, lower];
            };
            const sections = [];
            for(let i = 0; i <= 32; i++){
                const f=i/32;
                const [a,b]=edge(f);
                sections.push(shape(f,(a+b)*.5,(b-a)*drop*.5,1,1.01+.32*f));
            }
            s.sweep("sail",sections,v=>bones(v.t,32),{sides:12,steps:1,
                map: p=>s.flank(354-178*p.t/32,1209+68*p.t/32-15*p.c),
            });
            // Keep the finger joints on the same rings as the membrane.
            // Hand and sail then share both depth and skin at each tip.
            for(const f of [.4375,.78125,1]) {
                const path=Array.from({length:9},(_,i)=>{
                    const t=i/8, u=t*f;
                    const [top, bottom]=edge(u);
                    const fraction=mix(.169, f === 1 ? .32 : .96, t**1.42);
                    const depth = 1.01+.32*u + .24*(bottom-top)*drop/width*Math.sin(Math.PI*fraction);
                    return shape(u,mix(top,bottom,fraction),(.075-.055*t)*width,1,depth);
                });
                s.sweep("wing_finger",path,v=>bones(v.t*f,8),{sides:8,
                    map:p=>s.flank(339-13*p.t,1187+5.13*p.t+3*p.c),
                });
            }
        } else {
            if (pegasus) {
                // Short layered shoulder feathers follow the folded arm.
                // Overlap the fan without covering the points of the long
                // primaries or closing the space above the hind legs.
                for (let i=0;i<6;i++) {
                    const k=i/5;
                    const run = .34+.038*Math.cos(i*2.46)+.072*Math.sin(k*Math.PI);
                    const covert = (t,r)=>shape(-.074+.044*k+run*t,
                        .071+.198*k+(.015+.21*k)*t+.052*Math.sin(t*Math.PI+.45*k),
                        width*r,1,1.101+(.382-.086*k)*Math.sin(t*2.12)+.12*(1-k));
                    const rows = [covert(0,.021),covert(.189,.165),covert(.433,.257),
                        covert(.614,.217),covert(.837,.116),covert(1,.009)];
                    s.sweep("lesser coverts",rows,p=>bones(p.t,17),{
                        sides:12,steps:3,distanceSteps:2,streak:[.25+.096*i,.78,.16,.94],
                        map:p=>s.flank(spec.mail[0]-spec.mail[2]*p.t/5,spec.mail[1]+spec.mail[3]*(.24+.42*k-.091*p.c)),
                        groom:{count:54,style:(t,c,l)=>t>1.25 && t<4.61
                            ? {along:1,across:l*.19,length:.174*width,lift:.19,spread:.096} : null},
                    });
                }
            }
            {
                const [u,v,w,h] = spec.carpal;
                const cover = [shape(-.016,.215,.071*drop,1,1.03),shape(.048,.184,.146*drop,1,1.11),
                    shape(.22,.263,.174*drop,1,1.2),shape(.41,.342,.11*drop,1,1.25),shape(.52,.417,.008*drop,1,1.29)];
                s.sweep("coverts",cover,p=>bones(p.t,8),{
                    sides:16, map:p=>s.flank(u+w*(1-p.t/4),v+h*(.49-.44*p.c)),
                });
                // The small upper feathers cover the shoulder hinge and
                // follow its rotation into the longer, folded primaries.
                for (let i=0;i<7;i++) {
                    const k=i/6;
                    const feather=(t,w)=>shape(.012+t*(.38+.09*k),.104+.188*k+t*(.083+.18*k),
                        w*width,1,1.15+.35*t+k*.054);
                    const rows=[feather(0,.116),feather(.18,.269),feather(.57,.276),feather(.84,.163),feather(1,.009)];
                    s.sweep("lesser coverts",rows,p=>bones(p.t,9),{sides:10,
                        map:p=>s.flank(u+w*(.97-.213*p.t),v+h*(.118+.411*k+.095*p.t-.117*p.c)),
                    });
                }
            }
            for(let row=0;row<3;row++)for(let i=0;i<7;i++) {
                const p=i/6;
                const base=.089 + .132*p;
                const run=(1 - row*.21) * (.53 + .47*p);
                const slope=(1 - row*.26) * (1.14 - .56*p);
                const crest = pet.trim && pet.id === "mythic-15";
                const feather = (f,w) => {
                    const lift = crest ? f*f*(.926*p+.075)*(1-.214*row)
                        : pegasus ? f*f*(.283+.277*p+.034*Math.cos(i*2.21))*(1-.213*row) : 0;
                    return shape(f,base + f*slope*.84-lift,w*width,run,
                        1.083 + .251*f + .093*row + .058*p + lift*.61);
                };
                const sections = crest ? [feather(.014,.064),feather(.21,.216),feather(.53,.362),
                    feather(.72,.369),feather(.913,.199),feather(1,.006)]
                    : [feather(.014,.064), feather(.21,.258), feather(.49,.339),
                    feather(.74,.269),feather(.9,.136),feather(1,.006)];
                s.sweep("primary",sections,v=>bones(v.t*run,5),{sides:10,
                    map: v => crest && row>0 ? s.wild("white",.5+.426*v.c,.924-.165*v.t)
                        : s.flank(spec.mail[0] - spec.mail[2]*v.t/5,
                        spec.mail[1] + spec.mail[3]*(.647*v.t/5 + .24*(2-row)*.5 - v.c*.072 + .091*(1-p))) });
            }
        }
    }
}

export function crests(s, pet) {
    const { head: h, design: d } = pet;
    if (!d) return;
    if (d.wings) foldedWings(s, pet, d.wings);
    const [ex, ey] = h.eye;
    if (d.quartz) for (const sign of [-1,1]) for (let i=0;i<5;i++) {
        const [a,b,w,r] = d.quartz;
        const x = d.body[4], z = d.body[0] + (i-.57)*x*.638;
        const grizzly = d.headStudy === "grizzly";
        const y = d.body[1] - x*(grizzly ? .856 : .65);
        const height = x * ((grizzly ? .49 : .24) + 1.05*Math.sin(Math.PI*(i+.5)/6)) * (sign === 1 ? .92 : 1.14) * (d.ridge ?? 1);
        const crystal = (t,u) => [z-x*t*(1.04-.092*i), y-t*height,x*u,x*u*.69,
            sign*x*((grizzly ? .256 : .23)+(.57-.06*i)*t)];
        s.sweep("quartz",sweepPath([crystal(-.1,.19),crystal(.28,.24),crystal(.69,.237),crystal(1,.01)]),
            v=>bind([[d.body[0],"pelvis"],[d.body[2],"chest"]],v.z),{
                sides:6, steps:1, map:v=>{
                    // The narrow row of slate on the badger shows one
                    // complete crystal. Follow its planes to the apex.
                    if (d.otter) {
                        const depth = 1 - v.t / 3;
                        return s.flank(a + w * depth * (.956 - .35 * v.c + .029 * i),
                            b + r * depth * (.86 + .346 * v.c - .081 * sign * v.s));
                    }
                    return s.flank(a+w*(.73-.131*v.t+.116*v.c),b+r*(.87-v.t*.356-.189*v.s));
                },
            });
    }
    for (const sign of [-1,1]) {
        if (d.ram && !pet.trim) {
            const rows = [[-41,-6,18,36],[-53,-27,17,51],[-85,-36,16,61],[-110,-25,15,62],
                [-117,0,13,64],[-103,25,12,66],[-84,32,9,67],[-62,26,6,72],[-50,10,1,73]];
            const horn = sweepPath(rows.map(([x,y,w,d])=>[ex+x*h.scale,ey+y*h.scale,w*h.scale,w*h.scale,d*sign*h.scale]));
            s.sweep("ram",horn,"head",{ sides:16, steps:6,
                shape(v){
                    const a=1+.073*Math.cos(v.t*Math.PI*6);
                    v.z=v.cz+(v.z-v.cz)*a;
                    v.y=v.cy+(v.y-v.cy)*a;
                    v.d=v.lateral+(v.d-v.lateral)*a;
                },
                map:v=>s.flank(449+42*Math.cos(v.t*.77+1.1)-8*v.c,476-37*Math.sin(v.t*.77+1.1)+6*v.s),
            });
        }
        if (d.lances) {
            const points=[[-26,-23,10,23],[-31,-42,10,25],[-40,-54,8,29],[-52,-74,6,33],[-69,-88,3,37],[-88,-99,.23,41]];
            s.sweep("lance", sweepPath(points.map(([z,y,w,d])=>[ex+z*h.scale,ey+y*h.scale,w*h.scale,w*h.scale,d*sign*h.scale])),
            "head", {sides:12,map:v=>s.face(858-13.8*v.t+6*v.c,1235-16*v.t+3*v.c)});
        }
    }
}
