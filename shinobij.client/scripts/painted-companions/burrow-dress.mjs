import { bind, curve, mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// Sweep the long guard hairs out of their actual follicles. A small
// rounded hedgehog carries short overlapping fans. The porcupine carries
// distinct rows of longer, sharper quills over its shoulders and rump.
function mantle(s,pet,look,frame,profile) {
    const {hip:[a],shoulder:[b]}=frame;
    const long=pet.id==="rare-48";
    const start=long?1.88:1.23, bank=long?6:5;
    const count=9;
    for(let row=0;row<bank;row++)for(let i=0;i<count;i++) {
        const u=row/(bank-1), t=2*i/(count-1)-1;
        const angle=(1.291+.066*Math.sin(row*3.17))*t+(row%2)*.093;
        const c=Math.cos(angle),d=Math.sin(angle);
        const wave=Math.sin(5.449*row+2.35*i);
        const rib=mix(start,9.21,u)+.24*wave;
        const [z,y,r,w]=curve(profile,rib);
        const locks=bind([[a,"pelvis"],[(a+b)*.5,"spine"],[b,"chest"]],z);
        const length=(long?133:99)*(1.02-.222*t*t+.14*wave);
        const tip=(v,width)=>{
            const curl=Math.sin(v*2.84);
            const back=length*v*(1.21-.409*u+.161*t*t);
            const rise=length*(v*(1.045*u-.148)+.246*curl+.15*v);
            return [z-back, y-(r*.644+rise)*c,
                width*(long?.932:1.011),width*(long?.81:1.24),
                d*(w*.679+rise*.613+14*curl)+v*wave*9];
        };
        const points=[tip(0,9),tip(.21,18),tip(.456,long?14:21),
            tip(.727,long?9:13),tip(.88,long?5:7),tip(1,.21)];
        s.sweep("quill",sweepPath(points),()=>locks,{
            sides:10,steps:3,distanceSteps:1,
            map:v=>s.wild((row+i)%4===0?look.under:look.quills,.47+.186*wave+.254*v.c,
                .923-.176*v.t),
        });
    }
}

// Split the climbing vine at the same stations as the twigs, keeping
// every stem on the skull. Only the blades of the leaves flutter.
function brambles(s,pet) {
    const {eye:[z,y],scale:f}=pet.head;
    for(const sign of [-1,1]){
        const point=(a,h,d,r,w=r)=>[z+f*a,y+f*h,r*f,w*f,d*f*sign];
        const shoot=(kind,coords,tone)=>{
            s.sweep(kind,sweepPath(coords.map(row=>point(...row))),"head",{
                sides:10,steps:3,distanceSteps:1,
                map:v=>s.wild(tone,.51+.361*v.s,.048+.862*v.t/(coords.length-1)),
            });
        };
        shoot("bramble",[[-30,-33,9,8],[-37,-47,14,8],[-52,-56,17,7],[-73,-62,23,7],
            [-85,-76,27,5],[-101,-80,29,4],[-117,-90,34,.12]],"twig");
        shoot("bramble",[[-72,-63,23,6],[-81,-58,33,5],[-95,-56,42,4],[-104,-62,52,.34]],"twig");
        shoot("bramble",[[-52,-55,17,5],[-55,-68,23,4],[-48,-81,22,3],[-52,-91,22,.27]],"twig");
        shoot("leaf",[[-85,-77,27,2],[-91,-88,34,5,9],[-93,-100,41,4,7],[-99,-106,48,.1]],"leaf");
        shoot("leaf",[[-95,-56,42,3],[-108,-54,45,6,8],[-122,-50,50,4,7],[-128,-42,53,.2]],"leaf");
        shoot("leaf",[[-52,-84,22,2],[-50,-90,30,4,8],[-47,-93,36,3,5],[-40,-101,42,.1]],"leaf");
    }
}

export function burrowDress(s,pet,look,frame,profile) {
    if(look.quills)mantle(s,pet,look,frame,profile);
    if(look.bramble)brambles(s,pet);
}
