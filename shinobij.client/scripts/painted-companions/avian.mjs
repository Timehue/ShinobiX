import { carriedSword } from "./meadow.mjs";
import { cravat } from "./bird-face.mjs";
import { beltKnife, crossBelts, regalia, wingMantle } from "./falconry.mjs";
import { birdDress, fittings } from "./bird-dress.mjs";
import { bind, mix, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { neckTie } from "./mantle.mjs";
import { flightFeathers, tailFan } from "./primaries.mjs";
import { rostrum } from "./rostrum.mjs";
import { plumage } from "./plumage.mjs";

// Guard and scarf in flight-paint, then breast and throat in plumage-paint.
const colors = {
    "standard-3": [0, 8, 1, 8],
    "rare-3": [0, 4, 0, 2],
    "rare-27": [2, 11, 1, 8],
    "rare-35": [2, 4, 0, 2],
    "rare-36": [3, 6, 0, 1],
    "rare-44": [0, 8, 8, 6],
    "legendary-1": [1, 8, 0, 2],
    "legendary-21": [1, 5, 1, 11],
    "starter-wind": [0, 7, 1, 1],
    "starter-wind-r": [0, 6, 0, 0],
    "starter-wind-l": [3, 6, 1, 1],
    "standard-7": [1, 4, 4, 11],
    "rare-7": [2, 9, 6, 4],
    "legendary-10": [1, 10, 5, 5],
    "standard-38": [0, 4, 0, 1],
    "standard-10": [3, 6, 8, 8],
    "rare-10": [1, 4, 2, 0],
    "standard-44": [0, 11, 1, 8],
    "standard-43": [0, 8, 0, 1],
    "standard-35": [3, 7, 1, 1],
    "standard-36": [2, 8, 1, 1],
    "standard-37": [0, 7, 10, 1],
    "standard-39": [0, 4, 2, 1],
    "standard-14": [0, 8, 0, 1],
    "rare-14": [1, 4, 3, 1],
    "legendary-14": [1, 8, 1, 1],
    "standard-33": [3, 6, 11, 0],
    "standard-17": [0, 8, 0, 1],
    "rare-17": [3, 7, 1, 11],
    "rare-33": [3, 11, 7, 7],
    "rare-37": [0, 10, 0, 1],
    "rare-38": [2, 5, 1, 8],
    "rare-39": [0, 8, 1, 1],
    "legendary-6": [2, 8, 10, 1],
    "legendary-16": [1, 4, 6, 1],
    "mythic-5": [2, 4, 9, 1],
    "mythic-10": [1, 9, 2, 1],
};

export function birdStudy(d) {
    const plumes=birdDress[d.id];
    if(plumes) {
        const [x,y,nx,ny,scale]=d.skull;
        const f=plumes.size??(plumes.chick?1.471:d.crane?1.14:d.fire?1.26:1.267);
        const span=plumes.plump?.939:1;
        d={...d,plumes,skull:[x,y,x+(nx-x)*f*span,y+(ny-y)*f,scale*f]};
        if(plumes.plump){
            d.bill=[.33,.994];
            const [a,b,c,e,h,j,k,p]=d.wing;
            const [root,v,,q,w,width]=d.fan;
            d.wing=[a,b,c,e+45,h,j,k,p+73,h+67];
            d.fan=[root,v,root-111,q-31,w*.794,width*.749,17];
        }
    }
    const pet=study(d);
    pet.flightPaint = colors[d.id];
    if (!pet.flightPaint) throw Error("Missing flight materials for " + d.id);
    pet.coat = { ...pet.coat, 3: undefined };
    const [hip]=d.leg;
    pet.origin=[hip,d.ground];
    pet.charts={skull:[362,232],throat:[214,161],breast:[354,214]};
    return pet;
}

function talons(s,d,side,sign) {
    const [hip,y,hock,hy,ankle,x,bulk,claw]=d.leg;
    const look=d.plumes;
    const foot=look?.heel??"yellow scale";
    const clawPaint=p=>s.wild(foot,.469+.412*p.c,.067+.119*p.t);
    const upper="hind_upper."+side, lower="hind_lower."+side,paw="hind_paw."+side;
    const sole=d.ground-1.125*claw;
    s.joint(upper,"pelvis",hip,y,sign*.848*x);
    s.joint(lower,upper,hock,hy,sign*x);
    s.joint(paw,lower,ankle,sole,sign*x);
    const thigh=(t,f,a)=>{
        const z=mix(hip,hock,t)+bulk*a;
        return [z,mix(y,hy,t),bulk*f,bulk*f*.898,x*sign*(.883+.122*t)];
    };
    const trousers=d.crane?[thigh(-.43,.728,-.36),thigh(-.115,1.071,.052),thigh(.285,1.132,.207),
        thigh(.515,.508,.163),thigh(.638,.285,.109),thigh(.957,.296,.007),thigh(1,.296,0)]
        :[thigh(-.64,.461,-.22),thigh(-.133,.991,.112),thigh(.17,1.116,.336),
        thigh(.42,.95,.337),thigh(.711,.731,.176),thigh(.907,.543,.033),thigh(1,.287,.021)];
    s.sweep("thigh",sweepPath(trousers),[[0,"pelvis"],[1.29,upper],[4.62,upper],[6.67,lower]],{
        sides:18,steps:3,
        split:d.crane?p=>p.t>=3:null,
        map:(p,bare)=>look?bare?clawPaint(p):
            s.wild(look.trouser??look.front,.5+.376*p.c,.051+.134*p.t):d.crane&&p.t>3?s.flank(hock+claw*p.c*.6,hy-6*(6-p.t))
            :s.cloth(d.coat?.[9]?9:2,.07+.854*Math.acos(p.c)/Math.PI,.083+.865*p.t/6),
        groom:{count:312,style:(t,c,l)=>t>1.1&&t<(d.crane?3.12:5.29)?
            {along:1.26,across:l*.247,lift:.357,length:bulk*(d.crane?.24:.46),spread:.168}:null},
    });
    const shank=(t,r)=>{
        const z=mix(hock,ankle,t);
        const radius=d.crane?r*(.855+.48*Math.exp(-t*t*183)):r;
        return [z,mix(hy,sole,t),radius*claw,radius*claw,x*sign];
    };
    const shin=[shank(-.11,.77),shank(-.015,1.094),shank(.123,1.146),shank(.318,.949),
        shank(.574,.877),shank(.82,.877),shank(.968,1.092),shank(1.049,.567)];
    s.sweep("shank",sweepPath(shin),[[0,upper],[1.077,lower],[5.713,lower],[7,paw]],{
        sides:18,steps:3,
        shape:p=>{
            const a=.072*Math.sin(12.8*p.t);
            p.z+=claw*a*p.c;p.d+=claw*a*p.s;
            p.y=Math.min(d.ground-claw*.161,p.y);
        },
        map:look?clawPaint:p=>s.flank(mix(p.z,p.cz,.714),Math.min(sole,p.y)),
    });
    const digits=d.webbed?[-1,0,1]:[-1,0,1,2];
    for(const toe of digits){
        const rear=toe===2, lane=rear?.01:toe, length=claw*(rear?-2.86:4.217-.618*lane*lane)*(d.crane?1.538:1);
        const digit=(t,h,r)=>[ankle+t*length,d.ground-claw*h,r*claw,r*claw,
            sign*x+claw*lane*(.31+2.42*t)];
        const pad=[digit(-.146,1.21,.676),digit(.14,.928,.937),digit(.37,.77,.758),
            digit(.681,.727,.676),digit(.885,.793,.619),digit(1,.846,.431)];
        s.sweep("toe",sweepPath(pad),paw,{sides:12,steps:3,
            shape:p=>{p.y=Math.min(d.ground,p.y);},
            map:look?clawPaint:p=>s.flank(ankle+claw*(.242+.426*p.t),d.ground-claw*(.991+.494*p.c)),
        });
        const hook=[digit(.857,.75,.283),digit(.961,1.042,.51),digit(1.081,1.123,.545),
            digit(1.198,.889,.366),digit(1.273,.474,.185),digit(1.312,.019,.02)];
        s.sweep("talon",sweepPath(hook),paw,{sides:12,shape:p=>{p.y=Math.min(d.ground,p.y);},
            map:p=>look?s.wild(look.claw??'pitch',.59+.31*p.s,.07+.14*p.t):s.cloth(6,.456+.078*p.c,.554+.037*p.t),
        });
    }
    if(d.webbed) {
        const pad=(t,w,r)=>[ankle+t*claw*4,d.ground-claw*r,claw*r,claw*w,sign*x];
        s.sweep("web",sweepPath([pad(0,.58,.72),pad(.27,1.34,.38),pad(.65,2.18,.26),
            pad(.814,2.365,.19),pad(.889,2.407,.051)]),paw,{
            sides:32,steps:2,shape:p=>{
                p.y=Math.min(d.ground,p.y);
                p.z+=claw*(.543*Math.cos(p.s*2*Math.PI)-.39*p.s*p.s)*smooth(p.t/4);
            },map:look?clawPaint:p=>s.flank(ankle+claw*p.t*.712,d.ground-claw*(.92+.461*p.c)),
        });
    }
}

// Close the gap between the folded wings with short scapulars. These
// follow the animal's back when it pitches forward to launch, while the
// larger coverts on either side follow the raised wing.
function scapulars(s,d,spine) {
    const line=d.back;
    const arm=d.wing[0], span=arm-line[0][0];
    const at=(z,k)=>{
        const j=Math.max(1,line.findIndex(v=>v[0]>=z));
        const a=line[j-1], b=line[j];
        return mix(a[k],b[k],Math.max(0,Math.min(1,(z-a[0])/(b[0]-a[0]))));
    };
    for(let layer=0;layer<2;layer++)for(let i=-2;i<=2;i++) {
        const lane=i/2;
        const lock=(t,r)=>{
            const f=.247*layer-.206-(.87-.067*layer-.09*lane*lane)*t;
            const z=Math.min(line.at(-1)[0],arm+f*span);
            const width=Math.max(at(z,3),at(arm*.47+line[0][0]*.53,3)*.648);
            const edge=lane*(.79+.133*t);
            const y=at(z,1)+width*(.292*edge*edge+.207-.39*t-.183*Math.sin(2.82*t)-.109*layer);
            return [z,y,width*r*.173,width*r*.377,width*edge];
        };
        const plume=[lock(0,.232),lock(.29,.892),lock(.543,1),lock(.808,.624),lock(1,.015)];
        s.sweep("scapular",sweepPath(plume),spine,{
            sides:10,steps:3,
            shape:p=>{p.y+=p.radius*.282*Math.abs(p.s);},
            map:p=>d.plumes?s.wild(d.plumes.cover??d.plumes.wing,.5+.435*p.s,.058+.196*p.t):s.cloth(4,.124+p.t*(.158-.027*lane*lane),.499+.436*p.s),
        });
    }
}

export function avian(pet,low) {
    if (pet.trim) pet = { ...pet, design: { ...pet.design, plumage: plumage(pet.id) } };
    const d=pet.design,s=sculpt(pet,low);
    const [hip,hy]=d.leg;
    const look=d.plumes;
    const [z,y,r,tilt=.338]=d.collar;
    const [ex,ey,,,f]=d.skull;
    const [arm,ay]=d.wing;
    const mid=mix(arm,hip,.441);
    s.joint("pelvis","root",hip,hy);
    s.joint("spine","pelvis",mid,mix(ay,hy,.541));
    s.joint("chest","spine",arm,ay);
    s.joint("neck","chest",z,y);
    s.joint("head","neck",ex-39*f,ey+16*f);
    const spine=v=>bind([[hip-13,"pelvis"],[mid,"spine"],[Math.max(arm,mid+23),"chest"]],v.z);
    const body=d.back.map(([z,top,bottom,r],i)=>{
        const belly = ((d.plumage?.breast ?? 1)-1) * Math.sin(i*Math.PI/(d.back.length-1));
        return [z, bottom + .43*belly*(bottom-top), z, top, r*(1+belly)];
    });
    s.sweep("breast",body,spine,{
        sides:30,steps:3,chart:"breast",
        map:(p,down)=>look?s.wild(down?look.front:look.cover??look.wing,
            .051+.899*Math.acos(p.c)/Math.PI,.06+.87*(1-p.t/(body.length-1))):down?s.cloth(5,.502+.456*Math.abs(p.s),.056+.887*(1-p.t/(body.length-1)))
            :d.fire?s.cloth(0,.093+.813*Math.abs(p.s),.883-.09*p.t):s.flank(p.z,p.y),
        blend:p=>smooth((.357-p.c)/.612+(look?.ruff?smooth((p.z-arm)/47):0)),
        groom:{count:d.fire&&s.low?950:1370,style:(t,c,l)=>t>.423&&t<body.length-1.1&&c<.18&&!(d.ears&&look.belt)?
            {along:-.946,across:l*.42,lift:.29,length:r*.248,spread:.17}:null},
    });
    scapulars(s,d,spine);
    if(d.fire&&!look.scarf||look?.ruff)breastVanes(s,d);
    const center=ex-46*f;
    const neck=d.neck??[[arm-24,ay+41,r*.635],[arm,ay+19,r*1.24],[mix(arm,z,.77),y+r*.39,r*1.185],
        [z,y,r*.963],[mix(z,center,.648),mix(y,ey,.56),r*.811],[center,ey+16*f,38*f],[ex-23*f,ey+8*f,21*f]];
    const n=neck.length-1;
    if(d.mantle&&!d.neck){
        neck[0]=[arm-19,ay+8,r*.344];
        neck[1]=[arm,ay+3,r*.917];
        neck[2]=[mix(arm,z,.639),y+r*.381,r*.998];
        neck[4]=[mix(z,center,.566),mix(y,ey,.56),Math.min(r*.678,39*f)];
        neck[5]=[center,ey+16*f,31*f];
    }
    // Sweep a sequence of level rings through the shoulder into the
    // occiput. A tangent to a short, sharply bent throat crosses itself
    // under a perched bird's beak.
    const throat=look && !d.neck ? [
        [arm-19,ay+41,r*.416],[arm,ay+13,r*1.041],
        [mix(arm,z,.52),mix(ay,y,.54),r*1.169],[z,y,r*1.015],
        [mix(z,center,.656),mix(y,ey,.443),Math.min(r*.845,42*f)],
        [center,ey+22*f,38*f],[ex-36*f,ey+7*f,21*f],
    ].map(([x,h,b])=>[x+b,h+b*.17,x-b,h-b*.17,b]) : sweepPath(neck);
    s.sweep("neck",throat,[[0,"chest"],[1.52,"chest"],[.527*n,"neck"],[n-.49,"head"]],{
        sides:26,steps:3,chart:"throat",blend:p=>smooth((.186-p.c)/.612),
        map(p, throat) {
            // Below the collar, continue the breast feathers around the
            // keel. A clamped row of neck paint left stripes on the chest.
            const upper = p.t >= .49 * n;
            const swatch = upper && !d.crane ? 7 : 5;
            const v = d.crane ? .977 - .939 * p.t / n : upper
                ? .936 - .875 * (p.t / n - .49) / .51 : .975 - .901 * p.t / (.49 * n);
            const arc = Math.acos(throat ? -p.c : p.c);
            if(look) {
                if(throat&&look.marks)return s.wild(look.front,.058+.875*Math.abs(p.s),.966-1.421*p.t/n);
                const high=look.tippet&&(d.fire?p.t>1.94:d.crane?p.t>=2.634:d.topknot?p.t>1.52:upper&&(look.scarf||d.hood||d.id==="standard-37"));
                return s.wild(throat?(high?look.tippet:look.front):look.neck??look.head,.023+.948*Math.abs(p.s),.969-.921*p.t/n);
            }
            return s.cloth(swatch, .492 + .295 * arc, v + .023 * p.c);
        },
        groom:{count:d.fire&&s.low?476:701,style:(t,c,l)=>t>.791&&t<n-.473&&(!(d.id.endsWith("-17")||look?.veil||d.fire&&look.scarf)||t<1.89||c>.56)&&(((look?look.scarf:true)&&t>2&&t<3.367)?c>0:true)?{along:-1,across:l*.336,
            lift:.289,length:(d.crane?.127:look?.marks?.11:look?.veil?.121:.347)*r,spread:.143}:null},
    });
    if(look) {
        if(look.scarf)cravat(s,d);
        if(look.stole||look.straps&&d.id!=="rare-17")crossBelts(s,d);
        else if(look.sash||look.belt||look.straps)breastBand(s,d);
        if(look.knife)beltKnife(s);
        if(look.blade)carriedSword(s,{blade:"pitch",sash:"indigo",frog:true},[arm+4,ay+21,-r*1.024],r);
    } else {
    const fold=(t,b)=>{
        if(d.mantle&&!d.neck){
            t=t*.866+.153;
            b*=.941;
        }
        return [z-r*b-r*t*tilt,y+r*t-r*b*tilt,z+r*b-r*t*tilt,y+r*t+r*b*tilt,r*b];
    };
    pet.shawl=[fold(-.465,.794),fold(-.391,1.025),fold(-.238,1.126),
        fold(.131,1.203),fold(.247,1.18),fold(.368,1.116),fold(.459,.953)];
    s.sweep("collar",pet.shawl,[[0,"neck"],[6,"chest"]],{sides:34,steps:3,
        shape(p) {
            const gather = Math.sin(2.1 * p.t + .74 * p.s + .53 * p.c);
            const bulk = 1 + .064 * gather * Math.sin(p.t * Math.PI / 6);
            p.d *= bulk;
            p.z = mix(p.cz, p.z, bulk);
            p.y -= r * (.101 * Math.abs(p.s) + .053 + .094 * Math.sin(p.a * 2 + p.t * .784) + .026 * gather);
        },
        map: p => s.cloth(3, .022 + .955 * Math.acos(Math.cos(2 * p.a + .468)) / Math.PI,
            .083 + .141 * p.t + .062 * Math.sin(2 * p.a + p.t * .9)),
    });
    neckTie(s,pet);
    }
    for(const [side,sign] of [["L",1],["R",-1]]){
        talons(s,d,side,sign);
        flightFeathers(s,d,side,sign);
        wingMantle(s,d,side,sign,fittings[d.id]);
    }
    tailFan(s,d);
    rostrum(s,pet);
    regalia(s,d,fittings[d.id]);
    return s.finish();
}

// The sides of the chest wrap tuck behind the wings. The crossed
// straps and the sash ride on the same chest as the shoulder sockets.
function breastBand(s,d){
    const [x,y]=d.collar;
    const belt=d.plumes.belt;
    if(d.id==="rare-17"||belt)return keelWrap(s,d);
    const path=[];
    for(let j=0;j<=16;j++){
        const a=(j-8)*.164,lane=Math.sin(a);
        const fall=79-12*lane;
        const z=x+51-.5*fall-79*(1-Math.cos(a))-58*lane**6;
        path.push([z+4,y+fall+17,z+10,y+fall-17,4.78,(85-23*lane**6)*lane]);
    }
    s.sweep("sash",path,"chest",{
        sides:12,steps:2,
        shape(v){
            const a=(v.t-8)*.164,shift=v.s*5;
            v.d+=Math.sin(a)*shift;
            v.z+=Math.cos(a)*shift;
        },
        map:v=>s.wild("scarlet fold",.037+.058*v.t,.49+.464*v.c),
    });
}

// Continue the strap past the widest part of each gull's breast before
// hiding the ends beneath the folded wings. The gulls share a keel line,
// but only the Stormfin has a diagonal leather sling across its collar.
function keelWrap(s,d) {
    const leather=d.plumes.straps;
    const [,y]=d.collar;
    const side=d.ears ?
        [[499,0],[494,28],[479,56],[449,81],[410,101],[371,108],[342,108],[310,89],[294,42]]:leather ?
        [[512,0],[509,26],[493,57],[465,81],[430,94],[391,104],[350,107],[311,82],[302,36]]:
        [[495,0],[492,27],[477,52],[451,76],[420,88],[378,95],[347,96],[310,75],[294,38]];
    const profile=side.slice(1).reverse().map(([z,w])=>[z,-w]).concat(side);
    const shape=profile.map(([z,w],i)=>{
        const lane=(i-8)/8;
        const h=d.ears?y+91+7*lane:leather?y+81+72*lane:y+94+12*lane*lane;
        const depth=leather?z-39*Math.max(0,lane):z;
        const half=d.ears?14:12;
        return [depth-3,h+half,depth+3,h-half,5.2,w];
    });
    s.sweep(leather?"harness":"sash",shape,"chest",{
        sides:14,steps:3,
        shape(v){
            const a=(v.t-8)*.237;
            v.d+=5*v.s*Math.sin(a)+(leather?-4*v.c:0);
            v.z+=5*v.s*Math.cos(a);
        },
        map:v=>s.wild(leather||d.ears?"leather trim":"blue fold",.04+.057*v.t,.5+.449*v.c),
    });
}

// The longest breast feathers grow down the midline. Their roots stay
// on the throat while their tips rest on the moving keel.
function breastVanes(s,d) {
    const [x,y,r]=d.collar;
    const look=d.plumes;
    const rows=look.ruff?1:2;
    for(let layer=0;layer<rows;layer++) for(let i=-3;i<=3;i++) {
        const a=i*.367, end=Math.abs(a);
        const neck=(t,radius)=>{
            const depth=(1.249-.597*t*t-.361*(1-t)**5+.134*layer)*Math.cos(a);
            const dip=-.2-.318*layer+(2.17-.589*end-.271*layer)*t;
            const w=r*radius;
            return [x+r*depth,y+r*dip,w*.376,w*.534,r*Math.sin(a)*(.668+.691*t-.119*layer)];
        };
        const feather=[neck(0,.307),neck(.277,.697),neck(.497,.807),neck(.749,.479),
            neck(.89,.263),neck(1,.018)];
        const key=look.ruff?look.front:layer===0?look.wing:look.tippet??look.side??look.front;
        s.sweep("breast vane",sweepPath(feather),[[0,"neck"],[2.14,"chest"]],{
            sides:12,steps:3,map:v=>s.wild(key,.504+.433*v.s,.055+.176*v.t),
        });
    }
}
