import { riverCrown } from "./river-crowns.mjs";
import { clasp } from "./ironwork.mjs";
import { bind, curve, mix, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { neckTie } from "./mantle.mjs";
import { reefFace } from "./reef-face.mjs";
import { reefDress } from "./reef-dress.mjs";
import { bow, cloth } from "./companion-silk.mjs";
import { seaCrown, tideMantle } from "./sea-crown.mjs";

export function snakeStudy(d){
    const pet=study(d);
    pet.origin=[303,d.ground];
    pet.charts={scales:[318,732],skull:[428,247]};
    return pet;
}

function wrappings(s,pet,skin) {
    const d=pet.design;
    const look=reefDress[d.id];
    if(look&&!look.scarf)return;
    const [z,y,r,tilt=.342]=d.collar;
    const fold=(t,w)=>{
        const radius=w*r*(d.ocean ? .988 : .948);
        return [z-radius-r*t*tilt,y+r*t-radius*tilt,z+radius-r*t*tilt,y+r*t+radius*tilt,radius];
    };
    pet.shawl=[fold(-.342,.818),fold(-.298,1.112),fold(-.207,1.171),fold(.017,1.183),
        fold(.062,1.129),fold(.208,1.209),fold(.348,1.112),fold(.397,.914)];
    s.sweep("kerchief",pet.shawl,[[0,"neck"],[7,"chest"]],{
        sides:34,steps:3,shape:p=>{
            p.y-=r*.079*Math.sin(p.a*2+p.t*.876);
            const fold=Math.sin(p.a*2.0+.66*p.t+.8);
            const tuck=.061*fold+.063*Math.sin(p.a*3+1.37*p.t);
            p.z+=r*(tuck*p.c-.186*p.s*p.s);
            p.y-=r*(.123*p.s-.112*Math.cos(p.a*2));
            p.d+=r*p.s*(tuck+.057);
        },
        map:look?cloth(s,look.scarf,7):p=>s.cloth(3,.074+.873*Math.acos(p.c)/Math.PI,.052+.126*p.t),
    });
    if(look) {
        if(d.id==="standard-11"){
            clasp(s,"neck",[z+r*.973,y+r*(tilt-.141),r*.569],.284*r,"wind scroll","gilt",[.513,.216,1]);
        }
        s.joint("scarf","chest",z+34,y+15,-r*.651);
        bow(s,"scarf",[z+34,y+15,-r*.651],r/64,[look.scarf,look.scarf],45,51,-1);
    }else neckTie(s,pet);
    if (!d.ocean) return;
    const segments=sweepPath(d.line);
    for(let j=0;j<2;j++){
        const hi=13.147-j*1.328;
        const section=(t,wide)=>{
            const index=hi-1.62*t;
            const i=Math.floor(index),a=d.line[i],b=d.line[i+1];
            const sample=k=>mix(a[k],b[k],index-i);
            const rad=sample(2)*wide*(1.089-.019*j);
            const slice=segments[i].map((v,k)=>mix(v,segments[i+1][k],index-i));
            const edge=(j,k)=>mix(slice[j],slice[k],(1-rad/sample(2))*.5);
            return [edge(0,2),edge(1,3),edge(2,0),edge(3,1),rad*1.057,0,index];
        };
        const rows=[section(-.047,.947),section(.009,1.084),section(.284,1.116),section(.704,1.14),
            section(.84,1.183),section(.956,1.174),section(1,1.207),section(1.039,1.17),section(.99,.936)];
        const arc=3.139;
        s.sweep("plate",rows,p=>skin(p.other[0]),{
            sides:32,steps:3,arc,start:-arc*.5,shape:p=>{
                p.z+=p.radius*(.116*Math.cos(p.a*3)-.141*p.c);
                p.y+=p.radius*(.11*Math.cos(p.a*4)-.117);
                p.y+=p.radius*(.093-.292*Math.cos(p.a*2.417));
                p.d*=1.074;
            },
            split:(p,q)=>Math.max(Math.abs(p.a),Math.abs(q.a))<arc*.39&&p.t<5.22,
            map:(p,inlay)=>inlay?s.cloth(4,.074+.863*Math.min(1,p.t/5.392),.083+.739*Math.abs(p.a)/(arc*.5)):
                s.cloth(6,.051+.891*Math.min(p.t,7)/7,.083+.381*Math.abs(p.a)/(arc*.5)),
        });
    }
}

function cobra(s,d){
    const [ex,ey,,,f]=d.brow;
    const look=reefDress[d.id];
    const plates=[[-45,-19,9,14],[-66,-16,11,36],[-79,-7,13,69],[-84,8,16,93],
        [-96,31,16,123],[-103,59,14,131],[-98,89,12,117],[-93,118,10,93],[-81,141,9,73],
        [-73,177,8,44],[-71,195,6,18]];
    const rows=plates.map(([z,y,r,x])=>[ex+f*(z-r),ey+f*y,ex+f*(z+r),ey+f*y,f*x]);
    s.sweep("hood",rows,[[0,"head"],[2,"head"],[8,"neck"],[11,"chest"]],{
        sides:50,steps:4,shape:p=>{
            p.z+=f*(39*p.s*p.s+3.13*Math.sin(p.a*16));
        },split:(p,q)=>p.c+q.c<-.482,
        map:(p,back)=>{
            const lane=Math.abs(p.s);
            const t=p.t/10;
            return s.wild(back?look.skin:look.mane,.05+.883*lane,.054+.88*t);
        },
    });
}

export function serpent(pet,low){
    const d=pet.design,s=sculpt(pet,low);
    const [ex,ey,,,f]=d.brow;
    // Give the narrowing length of a snake room to turn back outside the
    // collar. The original elevation remains the source for the scales.
    const lengthened = d.ocean ? d.line : d.line.map(([z,y,r]) =>
        [z - Math.max(0,d.line[10][0]-z)*.541, y, r]);
    const grid=lengthened.map(([z,y,r],i)=>[z,d.ocean||i<3||i>11?y:d.ground-.926*r,r,r*1.067]);
    if(!d.ocean)grid[2][1]=mix(d.ground-grid[2][2],grid[2][1],.623);
    const joint=(name,parent,i)=>s.joint(name,parent,...grid[i].slice(0,2));
    joint("pelvis","root",10);
    joint("spine","pelvis",11);
    joint("chest","spine",13);
    joint("neck","chest",15);
    s.joint("head","neck",ex-56*f,ey+7*f);
    const stops=[[10,"pelvis"],[11.76,"spine"],[13.518,"chest"],[15.499,"neck"],[18.447,"head"]];
    let parent="pelvis";
    for(let i=1;i<=9;i++){
        const name=i%3===1?"tail_"+((i+2)/3):"tail_flex_"+i;
        joint(name,parent,10-i);
        stops.unshift([10-i-.542,name]);
        parent=name;
    }
    const skin=t=>bind(stops,t);
    serpentSkin(s,d,grid,skin);
    wrappings(s,pet,skin);
    if(d.hood)cobra(s,d);
    if(d.ocean)seaCrown(s,pet);
    else reefFace(s,d);
    return s.finish();
}

// Follow a pliant centre line from the floor into the jaw. Even where
// the neck flexes sharply the belly and its side scales sample the same
// spline and the same blend of spine, chest and neck bones.
function serpentSkin(s,d,grid,skin){
    const look=reefDress[d.id];
    const base=grid.map(p=>p.slice());
    for(let i=9;i<=17;i++) {
        const [z,y,r]=grid[i];
        const [az,ay]=grid[i-1], [bz,by]=grid[i+1];
        const weight=i===17?.113:.184;
        const crown=i===17?.981:i<10?1:i>14?.923:i===13?.849:.902;
        const left=d.ground-y;
        const radius=r*crown;
        base[i]=[mix(z,az+bz-z,weight),mix(y,ay+by-y,weight)+
            Math.max(0,1-(left-r)/r)*.87*(r-radius),radius,radius*(d.horns?1.101:1.046)];
    }
    const path=sweepPath(base);
    const row=(t,r)=>{
        const [z,y,a,b,w]=curve(path,t);
        const k=(1-r)*.5;
        return [mix(z,a,k),mix(y,b,k),mix(a,z,k),mix(b,y,k),w*r,0,t];
    };
    const floor=p=>{p.y=Math.min(d.ground,p.y);};
    s.sweep("tail",path,p=>skin(p.t),{
        sides:40,steps:6,distanceSteps:d.ocean?2:3,chart:"scales",shape:floor,
        map:(p,inner)=>{
            if(look)return s.wild(inner?look.belly:look.skin,.041+.911*Math.acos(p.c)/Math.PI,.961-.922*p.t/(path.length-1));
            if(inner)return s.cloth(7,.452+.413*Math.abs(p.s),.52+.41*Math.cos(p.t*.936));
            return s.cloth(5,.047+.911*Math.acos(p.c)/Math.PI,.961-.922*p.t/(path.length-1));
        },
        blend:p=>smooth((-.612-p.c)/.281)*smooth((p.t-6)/2.1),
    });
    // The overlapping outer lip is very shallow. Taper each end into
    // the flank and let the centre droop to a chevron in front view.
    const count=d.ocean?28:d.hood?29:d.horns?24:27;
    const start=d.ocean?8.119:10.267;
    const spacing=(d.ocean?9.432:7.284)/count;
    for(let i=0;i<count;i++){
        const root=start+spacing*i;
        const arc=(d.ocean?1.92:d.hood?1.571:d.horns?1.696:1.482)+.126*Math.sin(i*.23);
        const edge=[1.81,1.273,.522,.194,.021,-.136];
        const radii=[.951,1.02,1.047,1.058,1.043,.976];
        const rows=edge.map((k,j)=>row(root+k*spacing,radii[j]));
        if(d.seal && s.low)rows.splice(1,1);
        s.sweep("belly scale",rows,p=>skin(p.other[0]),{
            arc,start:Math.PI-arc*.5,sides:d.ocean?14:16,steps:3,
            shape:p=>{
                const side=Math.abs(p.a-Math.PI)*2/arc;
                const along=p.other[0]+spacing*(.921*side**1.52-.46);
                const ring=row(along,(p.radius/curve(path,p.other[0])[4])*(1-.071*side**3));
                p.z=mix(ring[0],ring[2],(p.c+1)*.5);
                p.y=mix(ring[1],ring[3],(p.c+1)*.5);
                p.d=p.s*ring[4];
                p.other=[along];
                floor(p);
            },
            map:p=>look?s.wild(look.belly,.5+.901*(p.a-Math.PI)/arc,.047+.179*p.t):s.cloth(7,.49+.422*(p.a-Math.PI)/arc*2,.063+(i%5)*.117+p.t*.074),
        });
    }
    if(look.collar)riverCrown(s,d,look,row,skin);
    if(d.seal)tideMantle(s,row,skin);
    // Lay the small scales in running courses. Curve both ends of
    // each leaf inward so that movement never reveals a cut edge.
    for(let i=0;i<29;i++)for(let j=-4;j<=4;j++) {
        const u=1.992+i*.539+(j&1)*.257;
        if(d.ocean && u<2.8)continue;
        // Keep the exposed back plated down to the tail. Thin only the
        // courses enclosed by the gorget and jaw in the battle mesh.
        if(d.ocean && look.collar && s.low && (u>16.306 || u>12.667 && u<13.829))continue;
        if(d.seal && u>9.31 && u<13.43 && Math.abs(j)<3)continue;
        // The mantle covers the breast scales on the adult. Its jaw also
        // encloses the final course, including when the head tips back.
        if(d.seal && s.low && (u>16.32 || (u>12.286 && u<13.134))) continue;
        const center=j*.572;
        // Preserve both attachment rows and the rolled lip on the
        // distance mesh. The middle row only softens the convex face.
        const edge=s.low?[.752,.468,.046,-.063]:[.752,.573,.33,.046,-.063];
        const relief=d.crystal?.081:d.horns?.061:.045;
        const radii=s.low?[.936,1+relief,1+relief*.77,.981]:[.936,1.017,1+relief,1+relief*.77,.981];
        const frac=.351;
        const offset=1+(i*5+j*3+20)%4;
        const level=1+(i*3+Math.abs(j))%5;
        s.sweep("keel scale",edge.map((k,a)=>row(u+k,radii[a])),p=>skin(p.other[0]),{
            arc:frac*2,start:center-frac,sides:8,steps:2,
            shape:p=>{
                const q=(p.a-center)/frac;
                const along=p.other[0]+.27*q*q;
                const ring=row(along,(p.radius/curve(path,p.other[0])[4])*(1-.06*q*q));
                p.z=mix(ring[0],ring[2],(p.c+1)*.5);
                p.y=mix(ring[1],ring[3],(p.c+1)*.5);
                p.d=p.s*ring[4];
                p.other=[along];
                floor(p);
            },
            map:p=>look?s.wild(look.crescent&&i%5<2&&Math.abs(j)<3?look.crescent:look.skin,
                .5+.092*(p.a-center)/frac,.15+.126*level+.041*p.t):s.cloth(5,(offset+.061+.468*(level%2)+.411*(p.a-center)/frac)/5.93,
                (level+.181+.376*p.t)/7.93),
        });
    }
    // The narrow travelling cords roll with the spine, tapering under
    // the body just above the ground.
    if(d.ocean||!look.band)return;
    for (const t of [7.25,7.534,9.442]){
        const band=[row(t-.126,.988),row(t-.104,1.064),row(t-.061,1.107),
            row(t+.061,1.107),row(t+.104,1.064),row(t+.126,.988)];
        s.sweep("binding",band,p=>skin(p.other[0]),{
            sides:28,steps:2,arc:Math.PI*1.293,start:-Math.PI*.646,shape:floor,
            split:v=>v.t<1||v.t>=4,
            map:(v,rim)=>rim?s.wild("gilt",.502+.454*v.s,.073+.161*v.t):cloth(s,look.band,5)(v),
        });
    }
}
