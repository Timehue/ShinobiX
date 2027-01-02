import { windTail } from "./steed.mjs";
import { bind, clamp, mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { scaleTail } from "./earthwalk.mjs";

// The pelvis carries the root. Each suspended lock picks up the weight
// of the underlying vertebra at its base, then passes it on to flow bones.
// This preserves a continuous tail even when the tip reverses direction.
const curl = [[-22,-18,23],[-64,-14,24],[-99,-11,34],[-130,-30,44],[-144,-73,46],
    [-122,-119,42],[-85,-136,32],[-51,-129,18],[-31,-108,.51]];
const storm = [[-22,-31,24],[-70,-38,29],[-114,-47,48],[-146,-84,54],[-137,-139,56],
    [-102,-176,53],[-54,-190,41],[-13,-181,30],[6,-159,18],[3,-139,9],[-14,-124,.3]];
const flash = [[-25,-21,23],[-65,-32,28],[-103,-57,33],[-120,-88,40],[-127,-119,35],
    [-113,-153,29],[-90,-182,17],[-81,-198,8],[-69,-203,.23]];
const blaze = [[-27,-27,24],[-69,-44,31],[-112,-70,37],[-147,-118,49],[-143,-167,50],
    [-117,-208,44],[-84,-231,38],[-52,-247,26],[-37,-266,18],[-47,-296,.18]];
const lines = {
    curl, storm, blaze:flash, pyre:blaze,
    cat:[[-24,-11,14],[-61,-18,16],[-96,-38,15],[-119,-73,14],[-127,-126,13],
        [-118,-167,13],[-96,-189,14],[-72,-188,13],[-61,-169,11],[-67,-159,1]],
    bob:[[-18,-7,18],[-52,-17,20],[-78,-32,21],[-93,-61,22],[-90,-93,21],
        [-87,-130,19],[-99,-155,17],[-121,-158,12],[-141,-148,.42]],
    ring:[[-19,-11,21],[-58,-28,17],[-97,-39,16],[-119,-47,14],[-143,-62,13],
        [-162,-85,15],[-169,-106,16],[-170,-117,11],[-167,-124,1]],
    short:[[-18,-5,17],[-54,-17,16],[-91,-23,14],[-119,-19,11],
        [-141,-19,10],[-165,-30,9],[-181,-48,8],[-187,-66,6],[-186,-77,1]],
    frost:[[-28,-31,23],[-71,-14,23],[-108,-16,29],[-126,-37,35],[-124,-78,39],
        [-104,-114,36],[-97,-143,27],[-102,-173,14],[-119,-187,1.2]],
    tassel:[[-18,-16,14],[-59,-17,13],[-89,-7,11],[-117,21,10],[-132,72,11],
        [-138,102,13],[-152,123,14],[-167,133,9],[-174,136,1]],
    fox:[[-18,-6,21],[-61,6,24],[-109,3,38],[-161,-3,51],[-194,-27,57],
        [-211,-68,52],[-207,-112,37],[-183,-151,22],[-149,-167,.43]],
    sickle:[[-25,-9,22],[-66,6,29],[-117,11,39],[-162,-13,49],[-179,-58,51],
        [-170,-104,43],[-128,-123,31],[-92,-112,15],[-71,-86,.13]],
    thorn:[[-27,-19,20],[-64,-26,24],[-109,-29,32],[-151,-43,41],[-177,-75,44],
        [-182,-118,34],[-168,-159,24],[-143,-184,14],[-123,-208,.2]],
    ghost:[[-24,-16,25],[-60,-23,27],[-106,-24,38],[-150,-48,49],[-159,-86,55],
        [-138,-128,51],[-105,-164,43],[-92,-194,26],[-98,-224,14],[-120,-245,.23]],
    dire:[[-18,-15,20],[-56,-16,23],[-89,-7,28],[-113,18,32],[-143,42,32],
        [-176,59,28],[-204,54,23],[-227,38,14],[-246,18,.8]],
    panther:[[-24,-12,17],[-64,-24,18],[-122,-31,15],[-174,-46,14],[-207,-81,14],
        [-217,-121,14],[-203,-157,13],[-166,-175,13],[-129,-168,13],[-114,-144,9],[-119,-133,.59]],
    regent:[[-23,-13,18],[-61,-14,14],[-114,3,11],[-157,34,10],[-195,42,10],
        [-225,29,10],[-238,-7,11],[-227,-34,15],[-195,-51,23],[-169,-78,27],
        [-171,-108,22],[-191,-124,14],[-216,-123,.57]],
    sting:[[-24,-18,21],[-65,-7,19],[-108,-3,17],[-155,-18,17],[-187,-62,18],
        [-190,-107,15],[-169,-148,14],[-128,-186,16],[-82,-199,20],[-56,-191,26],
        [-39,-172,22],[-28,-144,12],[-24,-138,.15]],
};

export function plume(s,pet,look,frame){
    const {hip:[z,y]}=frame;
    if (look.crescent) return eclipse(s,z,y);
    const data=look.trail??lines[look.plume];
    const plume=look.plume==="storm", cat=look.cat;
    const fire=look.tip==="sunfire";
    const length=look.tailLength??(look.young?.827:1);
    const rows=data.map(([a,b,r,w=r,d=0])=>[z+length*a,y+length*b,r*length,w*length,d*length]);
    const n=rows.length-1;
    const stations=[1,Math.round(n*.355),Math.round(n*.579)];
    for(let i=0;i<3;i++){
        const [a,b,,,d]=rows[stations[i]];
        s.joint("tail_"+(i+1),i===0?"pelvis":"tail_"+i,a,b,d);
    }
    const skin=[[0,"pelvis"],...stations.map((r,i)=>[r,"tail_"+(i+1)])];
    const shade=look.tailBase??look.locks;
    const tip=look.tip??shade;
    const edge=look.endAt??(plume?.42:fire?.374:.58);
    const bare=look.tailBase==="pink leather";
    s.sweep("tail",sweepPath(rows),skin,{
        sides:bare?18:28,steps:bare?8:5,distanceSteps:bare?4:3,
        chart:"brush",
        blend:v=>smooth((v.t/n-edge+.083+.096*Math.sin(17*v.a+v.t*.33))/.145),
        map:(v,light)=>s.wild(light?tip:shade,.094+.816*Math.acos(v.c)/Math.PI,
            light?.919-.84*clamp((v.t/n-edge+.11)/(1.1-edge)):.09+.811*clamp(v.t/(edge*n))),
        groom:bare?undefined:{count:s.low?144:591,style:(t,c,l)=>t>.53&&t<(look.sting?7.23:n-.6)?
            {along:1,across:.176*l,length:(look.tailNap??(fire?19:21))*length,lift:.296,spread:.16}:null},
    });
    if(look.equine)windTail(s,look,rows,skin);
    if(look.plates)scaleTail(s,rows,skin,look);
    if(look.flag||look.firetip){
        // A jerboa's tail is a thin counterweight with a tuft only at
        // its very end. A fire crest grows up the length of the brush.
        const count=look.flag?5:7;
        for(let i=0;i<count;i++){
            const t=2*i/(count-1)-1,angle=2.39996*i;
            const start=(look.flag?.72:.12+.154*(i%3))*n;
            const end=n-(look.flag?.447:.591+.92*(i%3));
            const tuft=(u,r)=>{
                const k=mix(start,end,u),j=Math.floor(k);
                const [a,h,d]=rows[j].map((v,c)=>mix(v,rows[j+1][c],k-j));
                const flare=(look.flag?16:36)*u*u;
                const wave=flare*Math.sin(4.54*u+angle);
                const w=r*(look.flag?.848:1);
                return [a+(d*.71+flare)*t*u+wave,h-flare*(1-.53*t*t),w,w*.94,
                    (d*.72+flare*.476)*Math.sin(angle)*u];
            };
            s.sweep("brush",sweepPath([tuft(0,3),tuft(.28,10),tuft(.55,14),tuft(.78,8),tuft(.92,4),tuft(1,.21)]),
                v=>bind(skin,mix(start,end,v.t/5)),{sides:10,steps:3,distanceSteps:2,
                    map:v=>s.wild(look.flag?i%2?"cream lock":"sun lock":pet.id==="standard-26"?"scarlet":"sunfire",
                        .52+.42*v.s,.96-.181*v.t),
                    groom:{count:58,style:t=>t>1.22&&t<4?{along:1,across:.219,length:11,lift:.24}:null},
                });
        }
    }
    if (look.bald) return;
    const locks = look.fanSize??(look.young?7:plume||look.blaze?13:10);
    const len=look.young?.91:1;
    for(let i=0;i<locks;i++){
        const a=i*2.39996, d=Math.sin(a), r=Math.cos(a);
        const start=.71+.45*(i%5);
        const end=Math.min(n+.1,n*(.543+(look.blaze?.371:.515)*(i%5)/4));
        const lock=(u,w)=>{
            const t=mix(start,end,u);
            const j=Math.min(n-1,Math.floor(t));
            const [h,k,b]=rows[j].map((x,index)=>mix(x,rows[j+1][index],t-j));
            const f=rows[Math.min(n,j+1)],e=rows[Math.max(0,j-1)];
            const dy=f[1]-e[1],dz=f[0]-e[0];
            const fan=(24+14*Math.cos(i*2.68))*u**2*length*(look.blaze&&end>n-.3?.54:1);
            const offset=(b*(.24+.54*Math.sin(u*2.69))+fan)*r;
            const curl=(fire?16:9.73)*Math.sin(u*Math.PI*2+a)*u+(look.blaze?9*u*u*r:0);
            const inv=1/Math.max(.01,Math.hypot(dy,dz));
            const width=w*len*(fire?1.09:1)*(plume?1.1:1)*(cat?.74:1)*Math.min(1,length+.12);
            const lift=look.blaze?16+13*d:fire?32:look.plume==="dire"?5:18;
            return [h+offset*dy*inv+curl,k-offset*dz*inv-u**2*lift*length,
                width,.86*width,d*(b*(.32+.48*Math.sin(u*2.7))+22*u*u*length)];
        };
        const q=[lock(0,7),lock(.19,16),lock(.41,17),lock(.64,14),lock(.85,8),lock(.951,4),lock(1,.14)];
        s.sweep("brush",sweepPath(q),v=>bind(skin,mix(start,end,v.t/6)),{
            sides:12,steps:3,
            map:v=>s.chart("brush",.5+.217*d+.207*v.c,
                clamp(mix(start,end,v.t/6)/n+.073*r+.025*Math.sin(v.t))),
            groom:{count:s.low?19:57,style:(t,c,l)=>t>1&&t<5?
                {along:1,across:.13*l,length:14*length,lift:.19,spread:.15}:null},
        });
    }
}

// The upper and lower flight of tails curl towards the head and ground
// respectively. Each one bends behind the root, with the painted crescent
// carried by the same vertices as the coat. No detached markings.
function eclipse(s,z,y){
    const base=[z-39,y-16];
    s.joint("tail_1","pelvis",...base);
    s.joint("tail_2","tail_1",z-119,y-169);
    s.joint("tail_3","tail_2",z-129,y-262);
    const shape=[
        [52,-247,36],[-26,-289,18],[-186,-285,-5],[-272,-246,-27],
        [-338,-172,-41],[-361,-84,-19],[-357,14,6],[-267,93,15],[-106,-307,9],
    ];
    for(const [i,[a,b,d]] of shape.entries()){
        const central=i===8;
        const hinge="fan_"+i;
        if(!central)s.joint(hinge,"tail_1",...base);
        const axis=central?[[0,"pelvis"],[1,"tail_1"],[3.3,"tail_2"],[5.2,"tail_3"]]
            : [[0,"pelvis"],[1,"tail_1"],[2.56,hinge]];
        const p=(t,r)=>{
            const lateral=d*(1.06*Math.sin(t*1.87)+.29*t);
            const wave=Math.sin(t*3.79);
            const curl=(i>5&&i<8?-1:1)*(i>3&&i<8?27:9)*Math.sin(t*4.69);
            const dz=central?-46*wave:i<2?-59*wave:-26*wave;
            return [z-18+t*(a+18)+dz,y-16+t*(b+16)+curl,r*.846,.77*r,lateral];
        };
        const rows=[p(0,17),p(.17,23),p(.35,37),p(.48,43),p(.61,46),p(.73,42),
            p(.85,30),p(.938,15),p(1,.21)];
        s.sweep(central?"tail":"plume",sweepPath(rows),axis,{
            sides:central&&!s.low?52:central?24:16,steps:central?12:4,distanceSteps:2,
            chart:central?"brush":undefined,
            map:(v,mark)=>central
                ? s.wild(mark?"ghost":"midnight",.06+.88*Math.acos(v.c)/Math.PI,.06+.88*v.t/8)
                : s.chart("brush",Math.acos(v.c)/Math.PI,v.t/8),
            blend:v=>{
                const h=(v.t-5.21)/1.18,d=v.c*1.22;
                const disk=smooth((1-h*h-d*d)*10);
                return disk*smooth(((h-.481)**2+(d-.152)**2-.772)*10);
            },
            groom:{count:s.low?29:84,style:(t,c,l)=>t>1&&t<6.71&&(t<3.96||Math.abs(c)>.84)?
                {along:1,across:.211*l,length:17,spread:.1,lift:.26}:null},
        });
    }
}
