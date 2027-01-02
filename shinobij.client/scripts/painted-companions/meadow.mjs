import { windMane } from "./steed.mjs";
import { bridle, sunburst } from "./bridle.mjs";
import { equipment } from "./regalia.mjs";
import { bind, curve, mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";
import { antlers, hartLeg } from "./hart.mjs";

// Distances to the carpus, pastern and sole are measured in the
// loaded stance. The dewclaws and hoof wall articulate together.
export function longLeg(s,pet,look,frame,fore,side,sign,hip) {
    const [z,y]=fore?frame.shoulder:frame.hip;
    const depth=frame.paw[fore?0:1];
    const w=frame.leg*(look.boar?49:look.equine?39:34);
    const height=frame.leg*(look.boar?25:look.equine?24:21);
    const toe=z+(fore?look.boar?16:8:-frame.length);
    const leg={joint:[z,y,z-(fore?14:12),0,toe,380-height*.84],x:depth,
        paw:[toe-w*.339,toe+w*.661,380-height,380]};
    hartLeg(s,{...pet,[fore?"fore":"hind"]:leg},fore?"front":"hind",side,sign,look,hip);
}

function bristles(s,pet,look,frame) {
    const {eye:[z,y],scale:f}=pet.head;
    const {shoulder:[arm,ay]}=frame;
    // Guard hairs lay more steeply across the poll than the shoulders.
    // Weight their bases into the neck, then let the tuft tips lag.
    for(let i=0;i<5;i++)for(let k=-2;k<=2;k++){
        const p=i/4, off=k/2, wave=Math.sin(k*2.7+i);
        const a=mix(z-34*f,arm-69,p), h=mix(y-34*f,ay-frame.chest*.725,p);
        const w=(u,r)=>{
            const run=u*(63+p*19+wave*11);
            const crest=look.fiery?87:52;
            const rise=(crest+24*Math.cos(3.14*(p-.16)))*(1-.36*off*off)*u;
            const root=p*p*Math.max(0,1-u/.37)**2;
            return [a-f*run,h+f*(off*off*12-rise-16*Math.sin(u*3.62)+13*p+6*wave*u+11*root),
                f*r,f*r*1.12,f*(19+51*p+31*u-16*root)*off];
        };
        const owner=bind([[0,"head"],[.45,"neck"],[.96,"chest"]],p);
        s.sweep(look.fiery?"spirit crest":"mantle",sweepPath([w(0,7),w(.17,15),w(.37,14),
            w(.61,11),w(.83,6),w(1,.32)]),()=>owner,{
            sides:10,steps:3,distanceSteps:1,
            map:v=>s.wild(look.locks,.47+.18*off+.225*v.c,.964-.178*v.t),
            groom:{count:s.low?14:49,style:t=>t>.91&&t<3.85?
                {along:1,across:.19,length:13,lift:.203,spread:.116}:null},
        });
    }
}

export function boarMuzzle(s,pet,look) {
    const {eye:[z,y],scale:f}=pet.head;
    const rows=[[-12,18,26,29],[7,18,23,24],[21,21,19,21],[32,24,16,19],
        [39,23,13.5,17],[44,22,13,18.32],[48,21.7,13.77,19],[52,21.7,11,16.4],[53,22,6,10],[53,22,.37,.94]];
    const section=([a,h,r,w])=>[z+f*(a-2),y+f*(h+r),z+f*(a+2),y+f*(h-r),w*f];
    s.sweep("snout",rows.map(section),"head",{
        sides:36,steps:4,distanceSteps:2,
        shape(v){
            const t=Math.min(1,v.t/5);
            v.d*=1-.359*t*Math.max(0,v.c);
            v.y+=t*f*1.5*Math.cos(2*v.a)*(1-Math.max(0,v.t-5)/4);
        },
        split:v=>v.t>=5,
        map(v,tip){
            const h=(v.y-y)/f;
            if(!tip)return s.wild(look.coat,.46+.29*v.s,.073+.142*v.t);
            const center=look.fiery?181:186;
            const u=Math.abs(v.d)/f;
            const fold=1.72*Math.exp(-((u-8.88)**2/9+(h-21)**2/33));
            const face=mix(0,1,Math.min(1,(v.t-5)*.3));
            return s.wild("en face",(center-(2.687*u+fold*face))/362,(look.fiery?277:281)/362+(h-21)*.0075);
        },
    });
    // Long ivory canines rise outside the upper lip in opposing arcs.
    for(const sign of [-1,1]){
        const size=look.fiery?1.184:1.004;
        const row=(a,h,r,w)=>[z+f*a,y+f*h,r*f*size,f*r*.88*size,sign*f*w];
        const line=[[7,32,4,18],[17,32,8,23],[21,29,10,28],[23,24,8,32],
            [22,17,6,36],[18,11,2,39],[16,7,.19,41]];
        s.sweep("ivory",sweepPath(line.map(([a,h,r,w])=>row(look.fiery?a+5:a,look.fiery?h*1.32-7:h*size+1.8,r,w))),"head",{
            sides:16,steps:3,distanceSteps:2,map:v=>s.wild("chalk",.5+.26*v.c,.052+.132*v.t),
        });
    }
}

// Bind the hilt guard and the carrying loop to the same point as the
// sheath. Splitting the mesh lets the blade fit under the bristles.
function carryBlade(s,look,profile){
    const [z,y,,w]=curve(profile,5.531);
    carriedSword(s,look,[z+34,y+37,-w*(look.surcoat?1.214:1.064)],w);
}

export function carriedSword(s,look,anchor,w,mount="spine"){
    const reach=look.frog?.671:look.rise?.757:look.boar?.86:1;
    const shaft=(u,r)=>[anchor[0]-u*164*reach,anchor[1]-u*(look.deer?187:226)*reach,
        r,r*.98,anchor[2]+(u-.213)*.165*w];
    const parts=[[-.031,.764,10,look.sash],[-.048,.011,11,"gold"],[.692,.745,11,"gold"],
        [.733,.78,23,"gold"],[.766,1.212,9,look.blade],[1.194,1.243,10,"gold"],
        [.127,.276,13,look.blade],[.126,.154,14,"gold"],[.266,.284,14,"gold"]];
    for(let i=0;i<6;i++)parts.push([.786+.066*i,.805+.066*i,9.6,look.sash]);
    for(const [lo,hi,w,paint] of parts) {
        const point=(u,k)=>shaft(mix(lo,hi,u),w*k);
        s.sweep("scabbard",sweepPath([point(0,.89),point(.125,1.04),point(.84,1),point(1,.964)]),
            mount,{sides:16,steps:2,map:v=>s.wild(paint,.517+.393*v.s,.046+.3*v.t)});
    }
}

function buckle(s,look,profile) {
    const [z,y,,w]=curve(profile,5.494);
    for(const side of [-1,1]){
        if(look.blade&&side===-1)continue;
        const pin=(u,r,k)=>[z-r,y+u,z+r,y+u,k,side*w*(look.surcoat?1.209:1.093)];
        const strength=look.fiery?1.18:1;
        const face=(u,r,k)=>pin(u*strength,r*strength,k*strength);
        const strap=[face(-22,1,1),face(-16,14,5),face(-6,18,8),face(5,17,8),
            face(14,9,5),face(20,1,1)];
        s.sweep("buckle",strap,"spine",{sides:16,steps:2,
            map:v=>s.wild("gold",.5+.446*v.c,.058+.172*v.t)});
        const stud=[face(-12,2,6),face(-5,11,11),face(4,10,11),face(12,1,6)];
        s.sweep("buckle stud",stud,"spine",{sides:12,steps:2,
            map:v=>s.wild(look.sash,.487+.396*v.c,.059+.289*v.t)});
    }
}

function harness(s,look,frame,profile){
    const {hip:[hip],shoulder:[arm]}=frame;
    const spine=[[hip,"pelvis"],[(hip+arm)*.5,"spine"],[arm,"chest"]];
    for(const sign of [-1,1]){
        const strap=(t,u,k)=>{
            const [a,h,r,w]=curve(profile,t);
            return [a,h+r*u+k*13,a,h+r*u-k*13,k*6,sign*w*Math.sqrt(1-u*u)*1.064];
        };
        const line=[strap(5.47,.031,.31),strap(5.69,.023,1),strap(6,.0,1),strap(6.51,-.057,1.09),
            strap(7,-.221,1),strap(7.49,-.362,1),strap(8,-.498,1),strap(8.56,-.599,.64)];
        s.sweep("harness",line,v=>bind(spine,v.z),{sides:12,steps:3,
            map:v=>s.wild(look.sash,.037+.124*v.t,.5+.453*v.c)});
    }
}

function bearCrystals(s,frame,profile){
    const {hip:[hip],shoulder:[arm]}=frame;
    for(const [u,reach,r,d] of [[3.33,94,31,0],[4.91,137,39,0],[6.58,188,53,0],[8.29,116,41,0],
        [5.29,105,34,1],[5.29,105,34,-1],[7.16,73,28,1],[7.16,73,28,-1]]){
        const [a,h,w,b]=curve(profile,u);
        const axis=v=>[a-.49*reach*v,h-w*(d?.53:.69)-reach*v];
        const point=(v,k)=>[...axis(v),r*k,r*.916*k,d*(b*.421+.511*reach*v)];
        s.sweep("ice crystal",sweepPath([point(-.156,.48),point(.196,.94),point(.449,1),
            point(.607,.9),point(.897,.29),point(1,.018)]),()=>bind([[hip,"pelvis"],[(hip+arm)*.5,"spine"],[arm,"chest"]],a),{
            sides:8,steps:2,distanceSteps:1,
            shape(v){v.z+=3.44*v.s;v.d+=v.c*3.6;},
            map:v=>s.wild("sky crystal",.51+.239*v.c+.175*v.s,.97-.186*v.t),
        });
    }
}

// The fawn's narrow second sling passes in front of the sword belt.
// Its top crosses the withers and the point comes down behind the elbow.
function shoulderSling(s,frame,profile,kit) {
    const {hip:[a], shoulder:[b]}=frame;
    const arc=4.615;
    const rows=[[0,.928],[.05,1.042],[.12,1.088],[.26,1.101],
        [.63,1.094],[.876,1.088],[.943,1.042],[1,.921]];
    const strap=rows.map(([u,k])=>{
        const [z,y,r,w]=curve(profile,7.217+u);
        return [z,y+r,z,y-r,w,0,u,k];
    });
    s.sweep("shoulder sling",strap,
        v=>bind([[a,"pelvis"],[(a+b)*.5,"spine"],[b,"chest"]],v.z),{
            sides:36,steps:3,arc,start:-arc/2,
            shape(p){
                const [u,k]=p.other;
                const angle=Math.abs(p.a)*2/arc;
                const t=8.29-1.813*angle+(1.67-1.12*angle**4)*u;
                const [z,y,r,d]=curve(profile,t), taper=k-.154*angle**13;
                p.z=z;
                p.y=y-p.c*r*taper;
                p.d=d*p.s*taper;
            },
            split:v=>v.t<1||v.t>=5,
            map:(p,gilt)=>s.wild(gilt?"gilt":kit.braid,.04+.92*Math.abs(p.a)*2/arc,.054+.126*p.t),
        });
}

export function meadowDress(s,pet,look,frame,profile){
    if(look.boar)bristles(s,pet,look,frame);
    if(look.fiery)harness(s,look,frame,profile);
    if(look.crag)bearCrystals(s,frame,profile);
    if(look.sash)buckle(s,look,profile);
    if(look.blade)carryBlade(s,look,profile);
    const kit=equipment[pet.id];
    if(look.deer&&kit?.braid)shoulderSling(s,frame,profile,kit);
    if(look.antler)antlers(s,pet,look);
    if(kit?.diadem)sunburst(s,pet,kit);
    if(look.equine) {
        windMane(s,pet,look);
        bridle(s,look,frame,profile,kit);
    }
}
