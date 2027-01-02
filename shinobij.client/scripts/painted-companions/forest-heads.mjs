import { mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The same painted feature has to line up from in front and from the side.
// Landmark coordinates are in the 627 px detail panels. The crown and rear
// cheek use a patch of uninterrupted fur from the same panel.
export const detail = (s,x,y) => s.mask(...[x,y].map(n=>384*Math.max(8,Math.min(619,n))/627));

const studies = {
    cub: { eye:[417,274], nose:[590,328], ear:[129,126], lip:416,
        brow:1.14, weight:1.015, jaw:45, span:1.17, tilt:9, pad:17.4, sweep:1.02, nape:[181,369] },
    yearling: { eye:[402,244], nose:[587,344], ear:[120,105], lip:446,
        brow:1.017, weight:1.073, jaw:51, span:1.05, tilt:8, pad:19.3, sweep:1.25, nape:[165,451] },
    grizzly: { eye:[399,227], nose:[578,323], ear:[108,100], lip:441,
        brow:1.073, weight:1.141, jaw:57, span:.91, tilt:5, pad:23.1, sweep:1.43, nape:[163,409] },
};

export function forestCoat(s,pet,u,v) {
    const stage=pet.design.headStudy;
    if(stage==="mole")return detail(s,30+216*u,294+178*v);
    const [x,y]=studies[stage].nape;
    return detail(s,x-84+175*u,y-67+137*v);
}

export function winterMuzzle(s,pet) {
    const {head:h,design:d}=pet;
    const {eye:[ex,ey],nose:[nx,ny],scale:f}=h;
    const {eye,nose,ear,lip,brow,weight,jaw,span,tilt,pad,sweep,nape}=studies[d.headStudy];
    const reach=(nx-ex)*1.118, dy=(ny-ey)/f+4;
    const plate=(z,top,lower,w)=>[ex+z,ey+lower*f,ex+z,ey+top*f,w*f*weight];
    const rows = [
        plate(-106*f,-9,11,9),plate(-94*f,-32,37,36),plate(-76*f,-51*brow,47,53),
        plate(-55*f,-59*brow,54,63),plate(-33*f,-56*brow,55,62),
        plate(-15*f,-50*brow,54,58),plate(0,-41*brow,53,49),
        plate(reach*.185,-29*brow,53,43),plate(reach*.319,-19*brow,52,39),
        plate(reach*.414,-11,52,37),plate(reach*.553,dy-22,jaw,36),
        plate(reach*.72,dy-19,jaw,33),plate(reach*.85,dy-15,jaw-2,30),
        plate(reach*.96,dy-10,jaw-6,24),plate(reach*1.013,dy-4,jaw-10,14),
        plate(reach*1.04,dy+3,dy+12,2),
    ];
    const lipY=dy+(jaw-dy)*.54;
    s.sweep("skull",rows,"head",{
        sides:48,steps:4,distanceSteps:2,chart:"skull",
        shape(v) {
            const z=(v.z-ex)/f,y=(v.y-ey)/f;
            const cheek = Math.exp(-(((z+27)/32)**2+((y-16)/28)**2));
            const ridge = Math.exp(-(((z-3)/22)**2+((y+13)/9)**2));
            const groove = Math.exp(-(((y-lipY)/3)**2))*smooth(z/31);
            v.d*=1+.147*cheek+ridge*(sweep-1)*.19-.079*groove;
            v.y+=3*f*ridge*(sweep-1);
        },
        map(v,back) {
            if(back) return forestCoat(s,pet,v.t/15,Math.acos(v.c)/Math.PI);
            const y=(v.y-ey)/f;
            const right = .92*(v.z-ex)/reach;
            const delta = 2.91*(46*weight-Math.abs(v.d)/f);
            const across = right*178+delta-3.18*tilt;
            const soft = Math.exp(-((across/87)**2+(y/23)**2));
            const x=eye[0]+across*(1-(d.headStudy==="cub" ? .217 : .36)*soft);
            const upper = eye[1]+y*(d.headStudy==="cub"?4.37:4.51)-soft*(d.headStudy==="cub"?0:1.024)*y;
            const lower = lip+(y-lipY)*(y<lipY?4.6:6.1);
            const py = mix(upper,lower,smooth((y-7)/(lipY-7)));
            const limit = nose[0]-54+27*smooth((py-nose[1]-33)/45)-49*smooth((nose[1]-23-py)/84);
            const u = limit-10*Math.log1p(Math.exp((limit-x)/10));
            const muzzle=smooth((v.t-8.66)/1.6);
            const bridge=nose[1]-31+(py-nose[1]+31)*.37;
            const noseTop=py+muzzle*smooth((nose[1]-py)/62)*Math.max(0,bridge-py);
            const leather=smooth((v.t-10.42)/3.6)*smooth((-v.c+.7)/1.1);
            return detail(s,u,Math.min(lip+69,noseTop+leather*13));
        },
        blend:v=>Math.max(smooth((4.55-v.t)/2.8),smooth((v.c-.739)/.24),
            smooth((-.625-v.c)/.343)*smooth((v.t-3)/3)),
        groom:{count:1176,style:(t,c,l)=>t<6.32 && (t<4.94||c<-.57||c>.32) ?
            { along:-1, across:.4*l, length:f*(22-t*1.53)*sweep, lift:.317, spread:.142 } : null},
    });
    const rim=(z,w)=>[nx+(z+1)*f,ny+(4+pad*w*.717)*f,nx+(z+5)*f,ny+(4-pad*w*.717)*f,f*pad*w];
    s.sweep("snout",[rim(-14,.52),rim(-9,.784),rim(-3,1),rim(2,1),rim(7,.78),
        rim(9,.52),rim(10,.07)],"head",{
        sides:30,steps:3,
        shape(v) {
            v.d*=1+v.c*.22;
            const pit=((Math.abs(v.d)/(f*pad)-.51)/.22)**2+((v.y-ny)/(f*pad*.214))**2;
            v.z-=f*3.1*Math.exp(-pit)*smooth((v.t-2)/1.8);
        },
        map:v=>detail(s,nose[0]+11-27*Math.abs(v.d)/(f*pad),nose[1]+1.46*(v.y-ny-4*f)),
    });
    for(const [side,sign] of [["L",1],["R",-1]]) {
        const name="ear."+side;
        const z=ex-49*f, height=34*f*span;
        const y=ey-f*36*brow;
        s.joint(name,"head",z,y,sign*44*f);
        const pts=[[0,2,2,58],[.041,6,9,58],[.19,11,16,57],[.394,14,20,55],
            [.638,15,20,52],[.93,13,17,48],[1.19,9,12,41],[1.327,7,8,39]];
        const rows=pts.map(([t,h,w,x])=>[z-h*f,y+(t-1)*height,z+h*f,y+(t-1)*height,f*w*span,sign*f*(x-6)*weight,t]);
        s.sweep(name,rows,[[3,name],[7,"head"]],{
            sides:20,steps:3,distanceSteps:2,split:(a,b)=>a.c+b.c>0,
            shape(v){v.z-=v.radius*.63*Math.max(0,v.c)**3+.42*sign*(v.d-v.lateral);},
            map:(v,inside)=>inside?detail(s,ear[0]-sign*v.s*84,ear[1]+(v.other[0]-.53)*161)
                :detail(s,nape[0]+54*v.s,nape[1]-88+103*v.other[0]),
        });
    }
}

// A mole has a continuous, tapered head. The mobile pad turns upwards
// just beyond its lip. The roots of the whiskers sit inside the cheeks.
export function moleHead(s,pet) {
    const shape=[
        [377,1316,16,11],[392,1306,58,52],[422,1302,77,78],[459,1302,81,81],
        [493,1301,76,74],[515,1304,65,61],[538,1310,51,46],
        [556,1315,36,35],[568,1317,28,29],[582,1316,21,23],
        [597,1313,16,19],[609,1308,13,16],[615,1306,11,13],[619,1303,4,6],
    ];
    s.sweep("skull",shape.map(([z,y,h,w])=>[z,y+h,z,y-h,w]),"head",{
        sides:36,steps:4,distanceSteps:2,chart:"skull",
        shape(v) {
            const flare=smooth((v.t-7)/3);
            v.d*=1+.126*flare*v.c;
            v.y+=v.c**2*flare*3;
        },
        map(v,back) {
            if(back)return detail(s,32+v.t*15,344-112*v.c);
            const z=v.z-524,y=v.y-1293;
            const face = 269+2.45*z+1.337*(51-Math.abs(v.d));
            const root = (v.t-6.84)/6.16;
            const t=smooth((v.t-6.2)/3.82);
            return detail(s,mix(face,406+137*root,t),mix(266+y*2.46,358+1.37*(v.y-v.cy),t));
        },
        blend:v=>Math.max(smooth((4.326-v.t)/2.4),smooth((Math.abs(v.c)-.51)/.47))*(1-smooth((v.t-7)/2)),
        groom:{count:1380,style:(t,c,l)=>t<7.39?{
            along:-1,across:.21*l,length:12+3*c,lift:.238,spread:.09,
        }:null},
    });
    const pad=[[596,1311,10,11],[604,1309,14,16],[614,1307,14,16],[623,1304,13,14],
        [627,1303,10,13],[629,1302,6,8],[630,1302,1,2]];
    s.sweep("snout",pad.map(([z,y,h,w])=>[z+4,y+h,z-4,y-h,w]),"head",{
        sides:20,steps:3,
        shape(v) {
            const hole = ((Math.abs(v.d)-8)/3.4)**2+((v.y-v.cy)/4.8)**2;
            v.z-=4*Math.exp(-hole)*smooth((v.t-1)/2);
        },
        map:v=>detail(s,576+2.41*Math.abs(v.d)-2*Math.max(0,3-v.t),351+1.52*(v.y-v.cy)),
    });
    for(const sign of [-1,1]) for(const i of [-1,0,1]) {
        const point=(t,r)=>[563+13*t-57*t*t+i*5,1321-8*i-i*t*17+8*t*t,r,r*.73,sign*(22+54*t)];
        s.sweep("whisker",sweepPath([point(0,1.15),point(.28,1.04),point(.644,.628),point(1,.05)]),"head",{
            sides:6,steps:4,map:v=>s.cloth(5,.4+.13*v.c,.087+.255*v.t),
        });
    }
}
