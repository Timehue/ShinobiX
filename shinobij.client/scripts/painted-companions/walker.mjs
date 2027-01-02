import { mountainPlate } from "./quarry.mjs";
import { jointGuard, sleeveRow } from "./joint-guard.mjs";
import { summitShoulder, titanBelt } from "./summit-armor.mjs";
import { summitDress } from "./summit-dress.mjs";
import { bind, mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { curvedSkin } from "./curved-skin.mjs";

export const pair = [["L",1],["R",-1]];

export function branch(s,name,points,joint,map,options={}) {
    const {rows,shape}=curvedSkin(points,options.normal??[0,0,1]);
    s.sweep(name,rows,joint,{shape,map,sides:12,steps:2,...options});
}

export function quartz(s,d,bone,x,y,z,ax,ay,az,size) {
    const row=(u,w)=>[x+ax*u,y+ay*u,z+az*u,w*size];
    branch(s,"mineral",[row(-.12,.33),row(.092,.823),row(.462,1),row(.674,.888),row(1,.031)],
        bone,p=>s.wild(summitDress[d.id].edge,.502+.399*p.c,.061+.211*p.t),
        {sides:12,steps:3,streak:[.58,d.stone?.221:.594,.23,.884]});
}

function toes(s,d,sign,x,y,z,foot) {
    const [w,length,count]=d.foot;
    const rise=d.ground-y;
    const pad=(t,r,depth,h)=>[z+length*t,y+rise*h,r*rise,w*depth,x];
    s.sweep("heel",sweepPath([pad(-.52,.16,.185,.27),pad(-.398,.523,.649,.247),
        pad(-.221,.821,.858,.154),pad(.124,.918,.94,.07),pad(.31,.739,1,.25),
        pad(.542,.574,.85,.326),pad(.674,.21,.61,.56)]),foot,{
        sides:26,steps:3,map:p=>s.wild(summitDress[d.id].skin,.454+.42*p.s,.09+.117*p.t+.082*p.c),
        shape:p=>{p.y=Math.min(p.y,d.ground);},
    });
    const root=d.treant||d.ancient;
    for(let i=0;i<count;i++){
        const lane=(i-(count-1)/2)*2/count;
        const span=length*(1-.24*lane*lane)*(1+.045*Math.sin(i*4.3));
        const r=Math.min(rise*.484,w*(root?1.28:1.14)/count);
        const toe=(t,q,h)=>[z+span*t,d.ground-r*h,r*q,r*q,x+sign*w*lane*(.82+(root?.78:.31)*t)];
        const end=root?.994:.947;
        const rows=sweepPath([toe(.12,.387,1.45),toe(.314,.913,1.221),toe(.485,1.091,.956),
            toe(.703,.96,.867),toe(.821,.849,.723),toe(end,root?.358:.534,.61),toe(1.032,.05,.394)]);
        s.sweep("toe",rows,foot,{sides:14,steps:2,map:p=>s.wild(summitDress[d.id].skin,.49+.218*p.s+.151*lane,.312+.094*p.t+.08*p.c),
            shape:p=>{p.y=Math.min(p.y,d.ground);}});
        if(d.stone)continue;
        s.sweep("talon",sweepPath([toe(.709,.413,1.01),toe(.813,.71,1.009),
            toe(.951,.621,.91),toe(1.062,.366,.612),toe(root?1.239:1.174,.016,.013)]),foot,{
            sides:14,steps:3,map:p=>s.wild(summitDress[d.id].edge,.493+.413*p.c,.062+.215*p.t),
        });
    }
}

function hand(s,d,sign,palm) {
    const [z,y,l]=d.wrist, x=l*sign,w=d.hand;
    const open=d.treant;
    const pad=(a,q,r)=>[z+w*(q-r),y+w*a,z+w*(q+r),y+w*a,r*w*.867,x];
    s.sweep("palm",[pad(-.403,-.311,.247),pad(-.172,-.104,.514),pad(.13,.139,.819),
        pad(.399,.324,.949),pad(.68,.394,.923),pad(.891,.411,.601),pad(1.04,.41,.113)],
        palm,{sides:26,steps:3,map:p=>s.wild(summitDress[d.id].skin,.501+.399*p.s,.037+p.t*.15)});
    const n=open?3:4;
    for(let i=-1;i<n;i++){
        const thumb=i<0;
        const lane=(i-(n-1)*.5)*2/n;
        const offset=thumb?1.053:.42+.732*lane;
        const width=thumb?.366:open?.291:.291;
        const reach=thumb?.815:open?1.782-.188*lane*lane:.892-.136*lane*lane;
        const knuckle=(t,q,bend)=>[x+sign*w*((thumb?.27:.584)-bend),
            y+w*((thumb?.29:.45)+reach*t),z+w*(offset+(thumb?.451:open?lane*.36:.122)*t),w*width*q];
        // A curled thumb lies across the index finger. Stagger its
        // two joints separately from the parallel knuckle rows.
        const across=(t,u,a,r)=>[x+sign*w*t,y+w*u,z+w*a,w*r];
        const points=thumb&&d.stone?[
            across(.053,.314,.78,.219),across(.084,.502,1.043,.337),
            across(.063,.719,1.199,.317),across(-.137,.892,1.214,.311),
            across(-.381,.978,1.042,.287),across(-.522,1.029,.837,.246),
            across(-.551,1.041,.687,.111)]:
            open?
            [knuckle(-.149,.561,.11),knuckle(.103,1.23,.109),knuckle(.44,.9,.061),
                knuckle(.547,1.071,.093),knuckle(.691,.749,.216),knuckle(.812,.664,.442)]:
            [knuckle(-.141,.52,.193),knuckle(.211,1.039,-.028),knuckle(.427,1.011,-.049),
                knuckle(.643,.863,.169),knuckle(.748,.974,.43),knuckle(.712,.873,.846),
                knuckle(.58,.821,1.108),knuckle(.406,.399,1.147)];
        branch(s,"knuckle",points,palm,p=>s.wild(summitDress[d.id].skin,.459+.358*p.s+.076*lane,.06+.88*p.t/(points.length-1)),{sides:14,steps:3});
        if(open)branch(s,"claw",[knuckle(.729,.683,.27),knuckle(.81,.71,.406),
            knuckle(.863,.64,.582),knuckle(.932,.351,.816),knuckle(.921,.01,1.081)],palm,
            p=>s.wild(summitDress[d.id].edge,.473+.41*p.c,.075+.202*p.t),
            {sides:12,steps:3});
    }
}

function ornaments(s,d,sign,upper,lower,rows,weights) {
    const [z,y,l]=d.shoulder,[ez,ey,e]=d.elbow;
    const stone=d.stone, frost=d.frost;
    const scale=frost?1.293:stone?.836:.72;
    if(frost){
        // Cap each shoulder with overlapping flakes and pick out the
        // fractures with the warm light on the crystal side of the plate.
        for(const i of [-1,0,1]){
            const point=(t,q)=>[sign*(l+d.arm*(.041+t*.944)),y+d.arm*(-.68+.757*t*t+.124*i*i),z+i*56-22*t,q];
            branch(s,"shard",[point(-.131,26),point(.131,57),point(.473,53),
                point(.711,41),point(.879,32),point(1.141,.63)],upper,
                p=>s.wild(summitDress[d.id].shade,.51+.314*p.s+.09*i,.038+p.t*.169),
                {sides:14,steps:3,streak:[.481,.442]});
        }
    }
    if(!d.treant){
        if(stone){
            // Three mineral ridges sweep back from the rear lip.
            for(const [i,up] of [106,132,114].entries()){
                quartz(s,d,upper,sign*(l+32+31*i),y-39,z-32+2*i,sign*(35+17*i),
                    -up*scale,-129-24*i,23+i*3);
            }
        }else for(const [offset,r,slant,up] of [[-55,24,46,143],[5,33,18,171],[64,16,-34,111]]){
            quartz(s,d,upper,sign*(l+.38*d.arm),y-37,z+offset,sign*(67+slant+Math.min(17,offset*.79)),-up*scale+offset*.228,
                -67+slant,r*scale);
        }
        if(!d.stone)for(const n of [0,1,2])quartz(s,d,lower,sign*(e+44+n*15),ey+17+29*n,ez+24*n,
            sign*(65+n*7),-81+14*n,-35,19*scale);
    }
    if(frost){
        // Follow the cuff and the rolling wrist on the same skin as
        // the arm. Bury each tip in the sleeve before it tapers off.
        const seat=t=>10.719-5.416*t;
        for(let j=0;j<2;j++){
            const path=[];
            for(let i=0;i<=16;i++){
                const t=i/16,a=t*5.36+j*Math.PI+1.317;
                const rise=Math.sin(Math.PI*t)**.69;
                const [back,low,front,high,w,x]=sleeveRow(rows,seat(t),.954+.223*rise);
                const u=.5+.5*Math.cos(a);
                path.push([x+sign*w*Math.sin(a),mix(low,high,u),mix(back,front,u),1.3+13.98*rise]);
            }
            branch(s,"silk",path,p=>bind(weights,seat(p.t/16)),
                p=>s.wild("rime locks",.467+.423*p.c,.056+.055*p.t),
                {sides:12,streak:[.53,.921,.139,.88]});
        }
    }
}

function limb(s,d,side,sign,fore) {
    const [z,y,l]=fore?d.shoulder:d.hip;
    const [k,h,e=l*1.196]=fore?d.elbow:d.knee;
    const [u,v,w=l*1.441]=fore?d.wrist:d.ankle;
    const r=fore?d.arm:d.thigh;
    const root=fore?"chest":"pelvis";
    const name=fore?"front":"hind";
    const upper=name+"_upper."+side,lower=name+"_lower."+side,paw=name+"_paw."+side;
    s.joint(upper,root,z,y,l*sign);
    s.joint(lower,upper,k,h,e*sign);
    s.joint(paw,lower,u,v,w*sign);

    const a=(t,rho,q=1)=>[mix(z,k,t),mix(y,h,t),r*rho,r*rho*q,sign*mix(l,e,t)];
    const b=(t,rho,q=1)=>[mix(k,u,t),mix(h,v,t),r*rho,r*rho*q,sign*mix(e,w,t)];
    const wrap=d.stone&&fore;
    const swell=wrap?.904:fore?1.018:.718;
    // The short, heavy limbs of a guardian can be wider than the bend
    // radius. Turning a full circular section through the angle of the
    // joint would fold one ring through the next even at rest. Give
    // the inner crease room by easing the slope over the whole limb.
    const stations=[a(-.469,.316),a(-.284,.819),a(-.034,1.063),a(.244,fore?1.098:1.072),
        a(.526,.926),a(.755,.76),a(1,.717),b(.214,.814),b(.403,swell),
        b(.632,swell*.928),b(.828,wrap?.719:.653),b(1,.611),b(1.198,.423)];
    const rows=stations.map(([a,b,radius,width,x],i)=>{
        const q=(i-6)/6;
        const angle=(fore?1:-1)*.223*q+(wrap&&q>0?.338*q:0);
        const next=stations[i+1]??stations[i],prev=stations[i-1]??stations[i];
        const center=.195*prev[0]+.61*a+.195*next[0];
        const rise=radius*angle;
        return [center-radius,b+rise,center+radius,b-rise,width,x];
    });
    // The ends nest inside the shoulder and the palm. Bending either end
    // toward its neighbour again would turn the inside of the socket out.
    const weights=[[1.329,upper],[10.428,lower]];
    const look=summitDress[d.id];
    if(fore){
        if(d.stone)mountainPlate(s,rows,weights,sign,look.shoulder);
        else if(look.shoulder)summitShoulder(s,look.shoulder,sign,rows,weights);
        if(look.bracer)jointGuard(s,"arm guard",rows,weights,look.bracer,
            d.stone?7.812:d.ancient?7.283:8.247,d.stone?10.594:d.treant?10.227:10.647,undefined,d.stone?.211:d.treant?.56:.784,d.stone?.068:0);
    }else if(d.stone){
        jointGuard(s,"shin guard",rows,weights,["gilt","blue steel"],6.679,10.136,
            undefined,.554,.082,{sign,stone:"pattern steel"});
    }
    s.sweep(fore?"shoulder":"haunch",rows,weights,{
        sides:26,steps:4,
        // One continuous grain through the knee and elbow. Restarting
        // the swatch on the joint cuts a horizontal line through it.
        map:p=>{
            const t=p.t/12;
            const across=Math.acos(p.c)/Math.PI;
            const grain=.046*Math.sin(4.182*t+sign*p.a);
            return s.wild(look.skin,.063+.874*across+grain,.073+.849*t+.061*sign*p.s);
        },
        shape:p=>{
            const ridge=(d.stone?.026:.039)*Math.cos((d.stone?5:3)*p.a+p.t*1.194);
            if(d.stone&&fore){
                // Keep the collar seat clear on the inside of the arm.
                const seat=Math.max(0,1-p.t/5)**2;
                p.d+=sign*p.radius*seat*.173;
                p.z-=p.radius*seat*.209;
            }
            p.d+=p.radius*p.s*ridge;
            p.z+=p.radius*p.c*ridge;
        },
    });
    // The wood follows a twisting fibre from root to tip. The same skin
    // as the limb keeps each crossing attached on the inside of the bend.
    if(d.treant||d.ancient)for(const angle of [0,2.991]){
        const points=[];
        for(let i=0;i<=12;i++){
            const t=i/12,theta=angle+t*5.784;
            const [z,y,r,,x]=i<=6?a(i/6,1):b(i/6-1,1);
            const radius=r*(i<=6?1:-.096*Math.cos(6.28*t)+.912);
            points.push([x+.909*radius*Math.cos(theta),y,z+.849*radius*Math.sin(theta),r*(.153+.11*Math.sin(Math.PI*t))]);
        }
        branch(s,"fibre",points,p=>bind(weights,p.t),p=>s.wild(summitDress[d.id].edge,.423+.37*p.c,.071+p.t*.072),{sides:9,streak:[.556,.121]});
    }
    if(fore){
        hand(s,d,sign,paw);
        ornaments(s,d,sign,upper,lower,rows,weights);
    }else{
        toes(s,d,sign,w*sign,v,u,paw);
        if(!d.treant&&!d.stone)quartz(s,d,lower,sign*(e+.611*r),h+21,k,sign*47,-73,56,35);
    }
}

export function walkBody(s,d) {
    const [z,y]=d.hip;
    const [a,b]=d.shoulder;
    const [x,h]=d.crown;
    s.joint("pelvis","root",z,y);
    s.joint("spine","pelvis",mix(z,a,.376),mix(y,b,.394));
    s.joint("chest","spine",a,b+41);
    s.joint("neck","chest",mix(a,x,.33),mix(b,h,.34));
    s.joint("head","neck",x-45,h+39);
    const rows=d.spine.map(([z,y,r,w])=>[z-r,y,z+r,y,w]);
    const bones=[[0,"neck"],[1.6,"chest"],[3.45,"chest"],[4.81,"spine"],[6.21,"pelvis"]];
    titanBelt(s,d,rows,bones);
    s.sweep("ribs",rows,bones,{
        sides:42,steps:5,
        shape:p=>{
            const seat=d.stone?Math.max(0,1-((p.t-1.943)/2.52)**2):0;
            p.d+=p.radius*p.s*(.06*Math.sin(6*p.a+.93*p.t)-.154*seat);
            p.z-=p.radius*.13*seat*Math.max(0,p.c);
            p.z+=p.radius*p.c*.079*Math.cos(3.61*p.t-1.785*p.a);
        },
        map:p=>s.wild(summitDress[d.id].skin,.067+.894*Math.acos(p.s)/Math.PI,.089+.097*p.t+.049*p.c),
    });
    for(const [side,sign] of pair)for(const fore of [true,false])limb(s,d,side,sign,fore);
}
