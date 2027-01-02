import { bind, curve, mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// [centre, pupil, pupil height, nares height, chin, profile temple, cheek, jaw].
// Each registration is in one original 362px study cell.
const eyes = {
    "mythic-3":[183,123,158,287,324,194,105,227],
    "legendary-5":[183,133,151,289,322,236,145,211],
    "mythic-12":[184,133,154,292,327,226,143,207],
    "mythic-13":[184,139,148,287,331,239,155,211],
    "legendary-22":[186,138,160,299,343,205,111,230],
};
const ridge=[-89,-82,-68,-54,-39,-26,-14,-3,9,22,39,56,69,77,83,86,87];
const upper=[-9,-27,-42,-49,-51,-48,-41,-31,-21,-9,5,17,24,28,34,39,44];
const lower=[12,25,37,43,46,47,46,45,44,44,47,53,60,60,56,51,46];
const breadth=[4,22,33,41,44,44,42,39,34,29,24,19,19,18,15,9,.46];

// Skin the jaw all the way through the nostrils. A narrower bridge
// leaves the crests of the eye sockets proud of the forehead.
export function steedFace(s,pet,look){
    const {eye:[z,y],scale:f}=pet.head;
    const [cx,pupil,eye,nose,chin,temple,cheek,jaw]=eyes[pet.id];
    const length=look.deer?.694:look.pegasus?.982:.897;
    const width=look.deer?1.041:look.pegasus?1.151:1.086;
    const rows=ridge.map((a,i)=>{
        const at=z+f*(a>0?a*length:a);
        return [at,y+f*lower[i],at,y+f*upper[i],f*breadth[i]*look.width*mix(1,width,smooth((i-7)/5))];
    });
    const bulb=(a,h)=>Math.exp(-(a*a+h*h));
    const level=v=>(v.y-y)/f;
    const station=v=>(v.z-z)/f*(v.z>z?1/length:1);
    s.sweep("skull",rows,"head",{
        chart:"skull",sides:56,steps:4,distanceSteps:2,
        shape(v){
            const a=station(v),h=level(v);
            const orbit=bulb((a+1)/18,(h-.18*a)/9);
            const brow=bulb((a+1)/24,(h+12-.21*a)/8);
            const point=bulb((a-72)/10,(h-39)/7);
            v.d*=1+.089*orbit+.092*brow+.164*point-.086*bulb((a-66)/21,(h-51)/2.3);
            v.y-=f*(3.4*brow+2.71*point+.073*Math.max(0,h-22));
            v.z+=f*(4.39*orbit+2.18*brow+2.7*point);
        },
        map(v,side) {
            const a=station(v),h=level(v);
            if(side && a>24) {
                const gap=Math.min(43,Math.abs(v.d)/f*(look.deer?1.82:1.902));
                return s.wild("en face",(cx-gap)/362,Math.min(chin-4,nose+2.35*(h-39)+.84*(a-79))/362);
            }
            if (side){
                const u=mix(cheek,temple-58,smooth((a+78)/61));
                return s.wild("profile",u/362,mix(eye-71,jaw,smooth((h+42)/84))/362);
            }
            const brow=(cx-pupil)*1.337-1.624*a;
            const width=Math.abs(v.s)**.741;
            const distance=smooth((a-13)/21);
            const socket=eye+(look.deer?1.514:1.112)*(h+2.461)+.266*a;
            const snout=mix(eye+62,nose-49,smooth((a-33)/55))+.682*(h-40);
            const lower=mix(socket,snout,distance);
            const u=mix(Math.max(7,brow),Math.max(0,(87-a)*1.563),smooth((a-37)/20))*width;
            const lip=smooth((h-42)/14)*smooth((a-62)/19);
            return s.wild("en face",(cx-Math.min(117,u))/362,
                Math.min(chin-4,mix(lower,chin-5,lip))/362);
        },
        blend:v=>smooth((-station(v)-13)/16)+smooth((station(v)-63)/12),
        overlay:v=>{
            const a=station(v), h=level(v);
            if (a>39){
                // Follow the lower lip round the muzzle. Leave a fine
                // crease in the painted albedo instead of a loose strip.
                const line=41.4+.19*(a-46)+3.9*Math.sin((a-51)/13);
                const crease=smooth((a-45)/12)*smooth((87-a)/7)*smooth((2.69-Math.abs(h-line))*.79);
                return [...s.wild("en face",(pupil+14)/362,(eye+8)/362),.858*crease];
            }
            const cover=Math.max(smooth((-a-47)/29),smooth((h-14)/26)*smooth((37-a)/16));
            return [...s.wild(look.locks,.5+.406*v.c,.069+.043*v.t),cover];
        },
        groom:{count:s.low?49:263,style:(t,c,d)=>t>1.23&&t<6&&c<.59?
            {along:-1,across:d*.29,length:11*f,spread:.107,lift:.282}:null},
    });
}

export function windMane(s,pet,look){
    const {eye:[z,y],scale:f}=pet.head;
    const tint=look.mane;
    if(!tint)return;
    s.joint("mane","neck",z-78*f,y+42*f);
    if(!look.glass&&!look.pegasus&&!look.gilt) {
        // Pale rolling surf under the throat of the Azure Kirin.
        for(let i=-2;i<=2;i++){
            const lock=(t,w)=>{
                const h=18+t*(174-10*i*i);
                const a=-38-(39+i*i*9)*t+21*Math.sin(t*4.65+1.218*i)+41*Math.sin(t*2.49);
                return [z+a*f,y+f*h,w*f,w*f,i*(8+13*t)*f];
            };
            const shape=sweepPath([lock(0,9),lock(.19,24),lock(.413,33),lock(.646,29),
                lock(.743,21),lock(.867,12),lock(1,.312)]);
            s.sweep("mane",shape,[[0,"head"],[1.844,"neck"],[5,"chest"]],{
                sides:12,steps:3,distanceSteps:1,
                map:v=>s.wild(i%2?"jade curls":i?"tide mane":"ice fluff",.5+.429*v.c,.914-.141*v.t),
            });
        }
    }
    // Roll the crest in three staggered waves. Roots stay with the
    // forehead, nape and shoulder, while their ends pick up the gust.
    for(let j=0;j<8;j++)for(let i=-1;i<=1;i++){
        const at=j/7, angle=i*1.889+j*.902;
        const part=j<3, side=Math.abs(i);
        const length=(look.pegasus?169:look.glass?183:161)+31*Math.sin(angle)+26*(1-side);
        const curl=look.gilt?39:look.glass?48:25;
        const tuft=(u,w)=>{
            const drop=-37+at*(look.glass?154:175);
            const lift=(1-at)*24*Math.sin(u*3.46)-at*u*18;
            const wave=u*(curl*Math.sin(6.96*u+angle)-lift);
            const fall=Math.max(.16,1-.85*at);
            const h=drop-32*(1-at)*Math.sin(3.741*u)+wave+34*u*fall;
            const a=-48-at*60-length*u+u*u*24*Math.sin(angle+u*4.52);
            const d=i*(12+9*at+36*Math.sin(2.467*u))+8*u*Math.sin(6*u+angle);
            return [z+f*a,y+f*h,f*w*(side?1:1.148),f*w*(side?.889:1.85),d*f];
        };
        const lock=[tuft(0,8),tuft(.15,21),tuft(.32,25),tuft(.49,24),tuft(.65,16),
            tuft(.78,13),tuft(.9,8),tuft(.96,4),tuft(1,.37)];
        const bone=part?"head":at<.84?"neck":"chest";
        const skin=[[.94,bone],[4.9,"mane"]];
        const strand=s.sweep("mane",sweepPath(lock),skin,{
            sides:10,steps:3,distanceSteps:1,
            map:v=>s.wild((i+j)%4===0&&!look.gilt?look.edge:tint,.511+.322*v.c+.069*i,.956-.111*v.t),
            groom:{count:s.low?14:58,style:(t,c,d)=>t>.9&&t<6.41?
                {along:1,across:d*.123,length:23*f,spread:.09,lift:.177}:null},
        });
        if(look.gilt&&i&&(j===1||j===4||j===6&&!s.low)){
            const t=j===4&&!s.low?10/3:3;
            const [a,h,,width,x]=curve(lock,t);
            const pin=strand.first+Math.round(t*strand.steps)*strand.stride;
            blossom(s,[a,h,x+i*.88*width],i,f*(j===4?25:21),bind(skin,t),angle,pin);
        }
    }
}

export function windTail(s,look,rows,skin) {
    const n=rows.length-1;
    if(look.gilt)for(const sign of [-1,1])for(const t of s.low?[4.83]:[3.44,5.31,7.62]){
        const [a,h,w]=curve(rows,t);
        blossom(s,[a,h-6,sign*w],sign,t<4?24:31,bind(skin,t),t*.81);
    }
    for(let j=0;j<4;j++)for(let k=-1;k<=1;k++){
        const angle=2.79*j+1.063*k;
        const start=.839+1.353*j;
        const end=Math.min(n-.108,start+4.037);
        const tuft=(u,r)=>{
            const t=mix(start,end,u);
            const [a,h,w]=curve(rows,t);
            const f=Math.sin(6.13*u+angle);
            const z=a-u*u*(32+24*f);
            const y=h-(k===0?1:.19)*w*(u+.19)-u*u*(13+36*Math.cos(6.13*u+angle));
            const volume=look.waterMane?1.683:1;
            return [z,y,r*volume,r*.78*volume,k*((.41+.585*u)*w+17*u*u)];
        };
        const leaf=[tuft(0,5),tuft(.19,14),tuft(.37,19),tuft(.54,18),
            tuft(.72,14),tuft(.85,9),tuft(.96,3),tuft(1,.23)];
        s.sweep("brush",sweepPath(leaf),v=>bind(skin,mix(start,end,v.t/7)),{
            sides:10,steps:3,distanceSteps:1,
            map:v=>s.wild((k+j)%3===0&&!look.gilt?look.edge:look.mane,.49+.381*v.s,.94-.126*v.t),
            groom:{count:s.low?11:66,style:(t,c,d)=>t>1.14&&t<5.63?
                {along:1,across:.16*d,length:16,spread:.11,lift:.238}:null},
        });
    }
}

function blossom(s,[z,y,d],sign,radius,weights,turn,pin){
    for(let k=0;k<5;k++){
        const angle=turn+2*Math.PI*k/5;
        const point=(u,r)=>[z+radius*u*Math.cos(angle),y+radius*u*Math.sin(angle),
            radius*r,radius*r*.48,d+sign*radius*(.042+.317*u*u)];
        const leaf=s.low?[point(-.08,.13),point(.62,.391),point(1,.047)]:[point(-.103,.113),point(.296,.243),point(.672,.389),
            point(.892,.284),point(1,.036)];
        s.sweep("petal",sweepPath(leaf),()=>weights,{
            pin,sides:8,steps:1,map:v=>s.wild("petal",.477+.406*v.c,.927-.215*v.t),
        });
    }
    // Even the smaller rig needs the central gold fastening. At a
    // distance the petals are cut to three rows, exposing the centre.
    const bead=(u,r)=>[z-radius*r,y+u*radius,z+radius*r,y+u*radius,
        radius*r*1.14,d+sign*radius*.032];
    s.sweep("calyx",[bead(-.28,.035),bead(0,.31),bead(.28,.035)],()=>weights,{
        pin,sides:8,steps:1,map:v=>s.wild("gold",.5+.381*v.c,.182+.317*v.t),
    });
}
