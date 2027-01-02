import { clasp } from "./ironwork.mjs";
import { bind, curve, interpolate, mix, sculpt, smooth } from "./sculpt.mjs";
import { study } from "./trail.mjs";
import { bow, cloth } from "./companion-silk.mjs";
import { reefFace } from "./reef-face.mjs";
import { reefDress } from "./reef-dress.mjs";

export function fishStudy(d){
    const pet=study(d);
    pet.origin=[d.center,d.ground];
    pet.charts={flank:[291,742],skull:[419,282]};
    return pet;
}

// Joined basal membrane with a thicker ray every few degrees. Changes
// in silhouette are joint driven, including the fork of the caudal fin.
function minnowFins(s,skin){
    const membrane=(name,points,rig,sign=0)=>{
        const rows=points.map(([u,v,x,y,r,l=0])=>[u,v,x,y,r,sign*l]);
        s.sweep(name,rows,rig,{
            sides:38,steps:4,
            shape:p=>{
                const t=p.t/(rows.length-1);
                const angle=p.c*31;
                p.d+=Math.cos(angle)*Math.sin(p.a)*1.433*t;
                p.z-=Math.sin(angle)*t*t*4.132;
                p.y+=Math.cos(angle)*t*t*1.864;
            },
            map:p=>s.wild("coral fins",.51+.422*p.c,.065+.863*p.t/(rows.length-1)),
        });
    };
    membrane("dorsal",[[346,367,405,360,6],[319,352,436,341,15],[332,332,413,318,7],
        [341,311,385,300,4],[326,289,363,290,3],[308,282,319,284,.36]],p=>skin(p.z));
    for(const sign of [-1,1]){
        const side=sign===1?"L":"R";
        s.joint("front_upper."+side,"chest",480,420,sign*35);
        s.joint("front_lower."+side,"front_upper."+side,432,416,sign*61);
        const ray="front_lower."+side;
        membrane("pectoral",[[486,438,488,416,6,26],[474,444,464,396,11,42],[449,441,444,396,12,52],
            [435,431,414,401,6,78],[398,424,397,409,4,87],[382,415,382,414,.58,96]],
        [[0,"chest"],[1.32,"front_upper."+side],[3.31,ray]],sign);
        membrane("pelvic",[[316,449,386,451,6,14],[318,469,376,469,7,29],[318,489,343,493,6,39],
            [291,517,304,510,1,41]],p=>skin(p.z),sign);
    }
    membrane("anal",[[221,425,285,447,9],[228,447,284,453,8],[221,471,264,467,6],[203,488,226,480,.78]],p=>skin(p.z));
    for(const sign of [-1,1]){
        const f=(z,y)=>[z,411+sign*y];
        const lane=(a,b,c,e,r)=>[...f(a,b),...f(c,e),r];
        membrane("fluke",[lane(197,-7,189,16,8),lane(174,-12,166,31,16),lane(128,-8,126,65,13),
            lane(98,-4,98,91,8),lane(71,27,73,109,7),lane(56,56,61,123,4),
            lane(39,112,38,129,2),lane(15,136,17,138,.13)],[[0,"tail_3"],[2.48,"fluke"]]);
    }
}

function eelFins(s,d,skin){
    const sail=d.line.slice(0,16).map(([z,top],i)=>{
        const t=i/15;
        const lift=(.317+.683*Math.sin(t*Math.PI)**.64)*(39+12*Math.cos(1.781*i));
        return [z,top+18,z-34,top-lift,6-.271*Math.cos(t*4.61)];
    });
    s.sweep("dorsal",sail,p=>skin(p.cz),{
        sides:24,steps:7,
        shape:p=>{
            const t=.5+.5*p.c;
            p.y+=t*(2.103*Math.cos(13.91*p.t)+2.074*Math.sin(4.081*p.t));
            p.d+=.917*t*Math.cos(14.89*p.t)*p.s;
        },
        map:p=>s.wild("sapphire scales",.11+.761*Math.abs(Math.sin(p.t*.587))-.073*p.c,.56-.415*p.c),
    });
}

function scales(s,d,skin){
    const profiles=[1,2,3].map(k=>d.line.map(row=>[row[0],row[k]]));
    const row=(z,r)=>{
        const [top,base,radius]=profiles.map(list=>interpolate(list,z));
        return [z,mix(top,base,.5+r*.5),z,mix(base,top,.5+r*.5),radius*r];
    };
    const pitch=d.eel?25:19;
    for(let z=d.eel?-121:202;z<430;z+=pitch){
        for(const sign of [-1,1])for(let j=0;j<5;j++){
            const angle=sign*(.767+j*.369);
            const x=z+(j&1)*pitch*.5;
            const path=[row(x+1.41*pitch,.93),row(x+.973*pitch,1.031),row(x+.298*pitch,1.086),
                row(x,1.097),row(x-.028*pitch,.96)];
            s.sweep("scale",path,p=>skin(p.z),{
                sides:6,steps:2,arc:.456,start:angle-.228,
                shape:p=>{
                    const a=(p.a-angle)/.228;
                    const f=.055*a*a;
                    p.y=mix(p.y,p.cy,f);
                    p.d*=1-f;
                    p.z+=pitch*(.327*a*a+.091*a);
                },
                map:p=>s.wild(reefDress[d.id].skin,.412+.173*Math.sin(z*.511)+.051*p.t,
                    .161+.149*j+.108*(p.a-angle)*sign/.228-.044*Math.sin(p.t*1.16)),
            });
        }
    }
}

export function fish(pet,low){
    const d=pet.design,s=sculpt(pet,low);
    const [ex,ey,,,f]=d.brow;
    const [a,b,c,z,y]=d.body;
    s.joint("pelvis","root",a,y);
    s.joint("spine","pelvis",b,y);
    s.joint("chest","spine",c,y);
    s.joint("neck","chest",z,ey+9);
    s.joint("head","neck",ex-47*f,ey+8*f);
    const stops=[[a,"pelvis"],[b,"spine"],[c,"chest"],[z,"neck"],[ex-39*f,"head"]];
    let parent="pelvis";
    for(const [i,[x,y]] of d.tail.entries()){
        const key=i%2===0&&i<6?"tail_"+(1+i/2):"tail_flex_"+i;
        s.joint(key,parent,x,y);
        stops.unshift([x,key]);
        parent=key;
    }
    s.joint("fluke",parent,...d.fluke);
    stops.unshift([d.fluke[0],"fluke"]);
    const skin=t=>bind(stops,t);
    const line=d.line.map(([z,u,v,w])=>[z,v,z,u,w]);
    const look=reefDress[d.id];
    s.sweep("trunk",line,p=>skin(p.z),{
        sides:36,steps:4,chart:"flank",
        map:(p,plain)=>s.wild(plain?look.belly:look.skin,.05+.886*Math.acos(p.c)/Math.PI,.947-.88*p.t/(line.length-1)),
        blend:p=>smooth((-.077-p.c)/.66),
    });
    if(!d.eel)scales(s,d,skin);
    if(d.eel)eelFins(s,d,skin);
    else minnowFins(s,skin);
    reefFace(s,d);
    const [cz,cy,r,w]=d.collar;
    const wrap=(t,h)=>[cz+t*r*.867,cy+r*h*.948,cz+t*r*.867-w,cy-h*r,r*(d.eel?.841:.805)*h];
    pet.shawl=[wrap(-.418,.879),wrap(-.321,1.111),wrap(-.194,1.139),wrap(.079,1.172),
        wrap(.203,1.147),wrap(.347,.985)];
    s.sweep("wrap",pet.shawl,p=>skin(p.z),{
        sides:32,shape:p=>{p.z+=3.36*Math.cos(p.a*3-.537*p.t);},
        split:p=>p.t<1||p.t>=4,
        map:(p,rim)=>rim?s.wild(d.eel?"gilt":"quicksilver",.504+.411*p.s,.04+.182*p.t):cloth(s,look.scarf,5)(p),
    });
    const near=cz-w*.41;
    for(const sign of [-1,1]){
        clasp(s,()=>skin(near),[near,cy+r*.156,sign*.934*r],r*(d.eel?.303:.258),
            d.eel?"thunder crest":"wave scroll",d.eel?"gilt":"quicksilver",[sign,.172,.076],1,"gill clasp");
    }
    if(d.eel){
        // The old portrait's ochre waist sash wraps the narrowing body,
        // leaving the dorsal lightning and flexing tail unobstructed.
        const band=(t,k)=>{
            const [z,a,b,h,w]=curve(line,t);
            return [z,a+(a-h)*(k-1)*.5,b,h+(h-a)*(k-1)*.5,w*k];
        };
        const rows=[band(8,.94),band(8.06,1.103),band(8.2,1.18),band(8.51,1.114),
            band(8.72,1.191),band(8.923,1.128),band(9.06,.978)];
        s.sweep("eel sash",rows,p=>skin(p.z),{
            sides:26,steps:3,shape:p=>{p.z+=4.273*p.c+1.719*Math.sin(3*p.a+.713*p.t);},
            split:p=>p.t<1||p.t>=5,
            map:(p,rim)=>s.wild(rim?"gilt":"ochre brocade",.06+.872*Math.acos(p.c)/Math.PI,.049+.147*p.t),
        });
    }
    s.joint("scarf","neck",cz-17,cy+12,-r*.837);
    if(!d.eel)bow(s,"scarf",[cz-17,cy+12,-r*.837],.706,[look.scarf,look.scarf],69,54,-1);
    return s.finish();
}
