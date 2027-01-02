import { birdFace, billPaint } from "./bird-face.mjs";
import { mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { phoenixCrest } from "./train.mjs";
import { petElements } from "./affinity.mjs";

// Fit the bill and the feathered part of the face separately. Keep the
// eye just below the orbital ridge and the sharp edge of the beak clear
// of the softer throat feathers. Coordinates are in the side painting.
const bird=[
    [-106,3,28,8],[-91,-13,42,29],[-74,-27,48,41],[-59,-33,49,45],
    [-37,-34,45,44],[-17,-29,39,39],[0,-22,33,32],
    [10,-17,27,25],[19,-11,24,18],[25,-4,21,11],[28,5,19,5],[28,10,17,.3],
];
const owl=[
    [-99,-7,19,9],[-93,-26,43,31],[-82,-38,51,48],[-66,-42,54,58],
    [-45,-43,54,63],[-16,-39,51,55],[0,-32,44,32],
    [7,-23,37,22],[12,-14,33,13],[15,-5,29,7],[17,4,25,3],[17,9,17,.3],
];

// Curved silver auricular feathers frame the harrier's dark mask. The
// roots lie below the eye and the tips lift clear of the scarf as it turns.
function facialDisc(s,d){
    const [ex,ey,,,f]=d.skull;
    for(const sign of [-1,1])for(let i=0;i<5;i++){
        const rows=[0,.129,.288,.467,.633,.812,.932,1].map((t,j)=>{
            const wave=Math.sin(Math.PI*t);
            const length=(1-.095*i)*t;
            const z=ex-f*(22+4*i+length*(71+12*wave));
            const y=ey+f*(-11+i*7.35+length*(49-7.8*i)+wave*(7+i*.7));
            const r=f*[3,9,12,12,10,6,3,.26][j];
            return [z,y,r,.71*r,sign*f*(29+5*wave+(23+2*i)*Math.sin(2.5*t)+t*18)];
        });
        s.sweep("hackle",sweepPath(rows),[[0,"head"],[2.37,"head"],[6.84,"crest"]],{
            sides:10,steps:2,map:p=>s.cloth(5,.11+.108*p.t,.099+.122*i+.084*p.c),
            groom:{count:39,style:(t,c,l)=>t>2.35&&t<6.82?{
                along:1.11,across:.4*l,lift:.23,length:f*9,spread:.154,
            }:null},
        });
    }
}

function tufts(s,d){
    const [ex,ey,,,f]=d.skull;
    if(d.crown){
        const [x,y,w,h]=d.crown;
        const section=(z,b,r)=>[ex+z*f,ey-17*f,ex+z*f,ey-b*f,r*f];
        s.sweep("cap",[section(-92,17,3),section(-78,31,21),section(-53,40,26),
            section(-31,42,24),section(-12,34,17),section(5,24,8),section(13,17.3,2)],
            "head",{sides:18,map:p=>s.face(x+w*(.04+.144*p.t),y+h*(.467+.188*p.c))});
    }
    if(d.filaments){
        const pale=d.crown?2:0;
        for(let i=0;i<d.filaments;i++){
            const curve=(t,r)=>[ex-23-t*(121+i*39),ey-10+t*(21+i*18)-13*Math.sin(7.2*t+i*.75)*Math.min(1,t*4),
                r,r,(1-i)*33*t];
            const points=Array.from({length:17},(_,j)=>curve(j/16,4.58*(1-(j/16)**3.891)+.142));
            s.sweep("streamer",sweepPath(points),[[0,"head"],[6.5,"crest"]],{
                sides:10,steps:3,map:p=>s.cloth(pale,.5+.46*p.c,.06+.144*p.t),
            });
        }
    }
    if(d.ears){
        const [u,v,w,h,rise]=d.ears;
        for(const sign of [-1,1]){
            for(let j=0;j<3;j++){
                const plume=(t,a)=>[ex+f*(-38-j*11-39*t),
                    ey+f*(-26-(rise-17*j)*t+7*j),a*f,a*.84*f,sign*f*(32+20*t+6*j)];
                const rows=[plume(-.29,7),plume(.014,15),plume(.28,16),plume(.57,10),plume(.88,4),plume(1,.12)];
                s.sweep("ear feather",sweepPath(rows),"head",{
                    sides:16,steps:3,
                    map:p=>s.face(u+w*(.776-.115*p.t+.126*p.c),v+h*(.946-.166*p.t-.088*p.c)),
                    groom:{count:132,style:(t,c,l)=>t>1&&t<4.7?{
                        along:1.33,across:.39*l,length:13*f,lift:.293,spread:.17,
                    }:null},
                });
            }
        }
    }
    if(d.topknot){
        const [x,y,w,h]=d.topknot;
        s.joint("crest","head",ex-21*f,ey-24*f);
        const crest=[[-23,-18,5],[-21,-32,3],[-13,-46,5],[7,-58,9],[31,-56,12],[47,-39,15],[48,-23,10],[43,-17,.3]];
        s.sweep("quail plume",sweepPath(crest.map(([z,b,r])=>[ex+z*f,ey+b*f,r*f,.974*r*f])),
            [[0,"head"],[3.7,"crest"]],{
                sides:18,steps:4,
                map:p=>s.face(x+w*(.12+.113*p.t),y+h*(.349+.138*p.c+.31*Math.cos(.847*p.t))),
                groom:{count:261,style:(t,c,l)=>t>3.4&&t<6.6?
                    {along:1.27,across:.42*l,length:9*f,lift:.27,spread:.129}:null},
            });
    }
}

// The central vane unfurls above the brow. Its side branches follow the
// existing crest joint, leaving the face and the hinge of the bill clear.
function elementalCrown(s,d) {
    if (d.ears || d.topknot || d.hood || d.fire || !d.nape) return;
    const [ex,ey,,,f] = d.skull;
    const element = petElements.get(d.id);
    const spark = element === "Lightning";
    const heat = element === "Fire";
    const stone = element === "Earth";
    const wave = element === "Water";
    const chick = d.id === "starter-wind";
    const reach = d.ruff ? 113 : chick ? 71 : d.crane ? 117 : Math.min(172, d.nape[4] / f * .92 + 37);
    const lift = d.ruff ? 98 : chick ? 38 : stone ? 43 : spark ? 37 : heat ? 47 : d.crane ? 16 : wave ? 32 : 26;
    for (let i = -1; i <= 1; i++) {
        const side = Math.abs(i);
        const tip = (d.plumage?.height ?? lift) * (1 - .54 * side);
        const spread = d.plumage?.spread ?? 27;
        const points = [0,.127,.264,.411,.533,.671,.791,.899,1].map((t,j) => {
            const crest = Math.sin(t * Math.PI);
            const hook = Math.max(0,(t-.67)/.33);
            const flow = spark ? [0,-1,5,1,-7,5,-2,3,0][j]
                : heat ? Math.sin(t*8.9)*11 - 13*hook : Math.sin(t*6.4+side*.31)*8;
            const z = -11 - reach * t * (1 - .19 * side) * (stone ? .64 : 1)
                + (chick ? 39 : heat ? 17 : wave ? 49 : 0) * hook ** 2;
            const y = -16 + 14*side - (stone ? 7 : 21)*crest - tip*t - (stone ? 0 : flow) - 15*hook - (wave ? 11*hook*hook : 0);
            const widths = stone ? [.29,.68,.89,1,.99,.95,.79,.44,.015] : [.17,.75,.98,1,.89,.64,.43,.21,.016];
            const radius = f * widths[j] * (chick ? 11 : stone ? 17 : 14);
            return [ex+f*z,ey+f*y,radius,radius*.78,i*f*(15+spread*t+10*crest)];
        });
        s.sweep("crown vane",sweepPath(points),[[0,"head"],[2.51,"head"],[5.48,"crest"]],{
            sides:stone ? 6 : 10, steps:stone ? 1 : 2, streak:[.38 + i*.148,1,.134,.979],
            map:p=>s.cloth(2,.091+.092*p.t,.459+.24*p.c),
        });
    }
}

export function rostrum(s,pet){
    const d=pet.design;
    const [ex,ey,nx,ny,f]=d.skull;
    const [px,py,tx,ty,ax,ay]=d.face;
    const span=nx-ex;
    const sections=d.faceShape??(d.ears?owl:bird);
    if(!d.plumes)tufts(s,d);
    const side=sections[6][3];
    const scale=d.resolution??Math.max(1.45,(ax-px)/((19*.657+side*.754)*f));
    const gap=sections.at(-1)[0]*f;
    const swept = d.nape && !d.fire && !d.crane;
    const path=sections.map(([z,a,b,w])=>[ex+z*f,ey+b*f,ex+z*f,ey+a*f,w*f]);
    if(d.plumes)birdFace(s,d);
    else s.sweep("skull",path,"head",{
        sides:36,steps:3,chart:"skull",
        shape(p){
            const a=(p.z-ex)/f,b=(p.y-ey)/f;
            const socket=Math.exp(-(a*a/178+b*b/103));
            const brow=Math.exp(-(a*a/412+(b+9)**2/34));
            p.d*=1-.116*socket+.155*brow;
            p.y+=.213*f*a*socket;
        },
        map(p,rear){
            if(d.mantle&&rear&&p.c<-.241)return s.cloth(2,.091+.82*Math.abs(p.s),.054+.078*p.t);
            if(d.fire&&rear&&p.c>.491){
                const t=Math.min(1,p.t/8.25);
                return s.face(px+scale*f*(-72*(1-t)+10*t-13*Math.abs(p.s)),py+scale*f*(-39+31*t*t));
            }
            if(rear)return s.cloth(0,.041+.902*p.t/(sections.length-1),
                .038+.923*Math.acos(p.c)/Math.PI);
            const a=p.z-ex,b=p.y-ey;
            const brow=d.fire?17*f*smooth((p.c-.358)/.614)*(1-smooth((p.t-6.482)/2.391)):0;
            const u=px+scale*(.657*a+(side*f-Math.abs(p.d))*.754-brow);
            const v=py+scale*b*(d.depth??(d.fire?.877:1.064))+.059*a;
            return s.face(Math.min(ax-2,Math.max(pet.front[0]+7,u)),v);
        },
        blend:p=>Math.max(smooth(((d.ears?4.59:3.91)-p.t)/2.38),smooth((p.c-.59)/.41)*(1-smooth((p.t-6.2)/2.161)),
            d.mantle?smooth((-.41-p.c)/.49)*smooth((p.t-2.9)/2):0),
        groom: {
            count: swept && !s.low ? 1734 : 842,
            style(t, c, l) {
                if (d.hood || d.plumage === false || t <= 1.215 || t >= 6.2 || (t >= 4.73 && c >= -.37)) return;
                if (swept && t > 2.56 && t < 4.69 && c > -.42) {
                    const crown = smooth((c - .37) / .59);
                    return { along: -1.12, across: l * (.16 - c * .31),
                        length: f * (24 - c * 3 - 6 * crown), lift: .584 - .29 * crown, spread: .142 };
                }
                return { along: -1.07, across: -.271 * l, length: f * (t < 3.8 ? 22 : c < -.54 ? 16 : 11),
                    lift: .378, spread: .164 };
            },
        },
    });
    const [bend,wide]=d.bill??[.78,1];
    const deep=d.plumes?.chick?16*f:ny-ey;
    const straight=d.rook||d.crane;
    const ridge=straight?.03:.15;
    const origin=gap*(straight?.462:.322);
    const row=(t,a,b,w)=>{
        const y=d.crane?mix(ey+8*f,ny,t):d.ears?mix(ey+14*f,ny,t*(.38+.62*t*t)):straight?mix(ey+8.7*f,ny,t*(.43+.57*t*t))
            :ey+f*(8-6*(1-bend))+(deep-8*f)*(t*.51+t**4*.49);
        const z=ex+origin+(span-origin)*t;
        if(d.id==="rare-38") {
            const along=ey+f*(17+5*t);
            return [ex+(z-ex)*.784,along+b*f*.749,ex+(z-ex)*.784,along-a*f*.749,w*f*.771];
        }
        if(d.plumes?.chick){
            const along=ey+f*(11+5*t);
            return [z,along+b*f*wide,z,along-a*f*wide,w*f*wide*1.124];
        }
        return [z,y+b*f*wide,z,y-a*f*wide,w*f*wide];
    };
    const top=straight?[
        row(-.018,4.5,3.4,6),row(.081,9.73,6,13),row(.216,12,6.3,14.021),
        row(.397,13.76,6.2,12.79),row(.583,13.37,5.2,10.91),row(.796,11.9,3.3,7.39),
        row(.906,8.23,1.98,4.205),row(.974,4.26,1.07,2.61),row(1,.54,.02,.24),
    ]:[row(.025,4,6,5),row(.114,9,11,13),row(.23,12,14,17.113),
        row(.412,12.9,11,15.18),row(.62,11.8,7,11.9),row(.804,10.8,3,7.3),
        row(.934,8.8,1.1,3.8),row(.994,4.1,.5,1.69),row(1,1.1,.3,.33)];
    const lip=straight?[
        row(-.126,-1,4,5),row(-.014,-3,12,12),row(.14,-4,15,13),
        row(.466,-3,12,11.3),row(.791,-2,6,6),row(.974,.24,.71,.47),
    ]:[row(-.075,-3,8,6),row(.012,-4,15,16),row(.246,-8,19,16),
        row(.436,-6,15,13),row(.653,-4,9,9),row(.812,-.92,2.2,.6)];
    const surface=(p,lower,base=false)=>{
        const t=(p.z-ex-origin)/(span-origin);
        if(d.plumes)return billPaint(s,d,p,t,lower,base);
        if(d.ears){
            const u=mix(ax,tx,t)-.427*Math.abs(p.d);
            const v=mix(ay,ty-11,t)+(lower?3.92:-3.19*p.c);
            return s.face(u,v);
        }
        if(d.crane){
            const u=mix(ax,tx,t)-scale*.206*Math.abs(p.d);
            const seam=mix(ay,ty-3,t);
            return s.face(Math.min(tx-1,u),seam+(lower?2.9:-4-4.95*p.c)*(1-t*t));
        }
        if(straight){
            // The two plates meet at the same painted gape. The central
            // ridge follows the upper edge of the bill in the portrait.
            const u=mix(ax,tx,t)-scale*.349*Math.abs(p.d);
            const h=wide*scale*f;
            const seam=mix(ay,ty-2,t*(.761+.239*t*t));
            return s.face(Math.min(tx-2,u),seam+((lower?3.4:-4.7)-4.92*p.c)*h*(1-t**3));
        }
        const u=mix(ax-.218*(tx-ax),tx,t)-scale*.724*Math.abs(p.d);
        const v=mix(ay-4,ty,t*.57+t**4*.43);
        const h=(p.y-p.cy)*scale*.923;
        return s.face(Math.min(tx-1,u),v+h+(lower?10:0));
    };
    if(d.plumes?.chick){
        const cusp=(t,h,a,r)=>[ex+(12+26*t)*f,ey+(h+a)*f,ex+(12+26*t)*f,ey+(h-a)*f,r*f];
        top.splice(0,top.length,cusp(0,14,6,10),cusp(.19,13,7,13),cusp(.32,14,6,14),
            cusp(.46,15,5,13),cusp(.61,16,4,10),cusp(.73,17,3,8),cusp(.85,18,2,6),
            cusp(.96,19,1,3),cusp(1,19.6,.2,.7));
        lip.splice(0,lip.length,cusp(0,22,3,8),cusp(.21,22,4,13),cusp(.362,23,4,13),
            cusp(.566,22.43,3,10),cusp(.791,21.22,2.18,6),cusp(.95,20,.66,.26));
    }
    s.sweep("bill",top,"head",{
        sides:26,steps:3,
        shape:p=>{p.z+=f*bend*p.c*3.8*smooth(p.t/3);p.y+=f*ridge*Math.cos(p.a*2);},
        split:d.plumes&&!d.plumes.chick&&d.plumes.beak!==(d.plumes.cere??"yellow scale")?p=>p.t<3.5:null,
        map:(p,base)=>surface(p,false,base),
    });
    // Seat the hinge inside the feathered base of the bill. Long bills
    // need less rotation for a comparable opening at the tip.
    s.joint("lower_bill", "head", lip[1][0], (lip[1][1] + lip[1][3]) * .5);
    s.joints.get("lower_bill").gape = d.crane ? .225 : d.rook ? .315 : .5;
    s.sweep("mandible",lip,"lower_bill",{sides:18,map:p=>surface(p,true)});
    if(d.plumes)return;
    if(d.hood){
        const [x,y,w,h]=d.hood;
        // The tip hangs down behind the neck. The bound edge curves up
        // above both brows and stays attached to the head on quick turns.
        const ring=(back,by,front,fy,r)=>[ex+f*back,ey+f*by,ex+f*front,ey+f*fy,r*f];
        const panels=[ring(-132,35,-128,31,3),ring(-135,12,-108,-11,21),
            ring(-135,-3,-81,-25,33),ring(-118,-15,-46,-41,46),
            ring(-112,18,-18,-50,52),ring(-111,35,4,-39,56),
            ring(-120,53,11,-28,56),ring(-121,56,15,-23,58),
            ring(-119,61,17,-21,59),ring(-112,54,13,-18,51)];
        s.sweep("hood",panels,"head",{
            sides:32,steps:3,shape:p=>{
                p.y+=f*Math.sin(p.a*3)*3;
                p.d+=f*2.63*Math.sin(p.t*1.4)*p.s;
            },
            map:p=>p.t>6.2?s.cloth(6,.5+.49*p.c,.842+.018*(p.t-6.2))
                :s.face(x+w*(.48+.427*p.c),y+h*(.171+.112*p.t-.227*p.c)),
        });
    }
    if(d.nape){
        const [u,v,w,h,length,bend=0]=d.nape;
        const head=d.cap??.95;
        s.joint("crest","head",ex-47*f,ey-15*f);
        if(d.fire)phoenixCrest(s,d,pet.trim && pet.id);
        if(d.ruff)facialDisc(s,d);
        elementalCrown(s,d);
        for(let i=0;i<4;i++)for(let j=-2;j<=2;j++){
            const lane=j*.5;
            const high=1-i/3, edge=lane*lane;
            const start=(d.crownStart??-25)-8*i;
            const reach=length*(1-.173*edge+.142*Math.sin(3.23*i+1.54*j+.34));
            const rise=(-19+13*i+19*edge+3*Math.sin(j*1.7+i))*f;
            const lock=(t,w0)=>{
                const z=ex+start*f-t*reach;
                const y=ey+rise-Math.sin(3.18*t)*(16+8*high)*head*f
                    +t*((17-19*high)*f+bend)+.066*reach*Math.sin(t*5.2+i*.3);
                const across=f*lane*(13+22*Math.sin(t*1.97)+5*i+7*t);
                return [z,y,w0*f,w0*f*1.307,across];
            };
            const feather=[lock(0,6),lock(.151,11),lock(.341,14),lock(.592,10),lock(.841,4),lock(1,.38)];
            s.sweep("hackle",sweepPath(feather),[[0,"head"],[1.31,"head"],[3.62,"crest"]],{
                sides:10,steps:3,map:p=>s.face(u+w*(.91-.17*p.t),v+h*(.198+.134*i+.085*p.t/5-.158*p.c)),
                groom:{count:38,style:(t,c,l)=>t>1.97&&t<4.68?{along:.91,across:.41*l,
                    lift:.4,length:f*9,spread:.16}:null},
            });
        }
    }
}
