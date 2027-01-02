import { interpolate, mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The two planes are registered at the eyes, nose leather and lip. The
// outer cheek turns into the profile after the end of the painted eyelid.
// The brow, socket, jaw and paired whisker cushions are all in the mesh.
const celestial = [[-47,41],[-25,137],[-10,210],[0,257],[10,302],[21,354],[30,405],
    [38,441],[45,482],[56,528],[60,555]];
const inferno = [[-47,37],[-25,126],[-10,191],[0,243],[10,294],[21,356],[30,404],
    [38,433],[45,479],[56,523],[60,537]];

export function lionHead(s, pet) {
    const white = pet.id==="mythic-15";
    const { eye:[z,y], scale:f }=pet.head;
    const front=white?"ivory front":"fire front", side=white?"ivory profile":"fire profile";
    const height=(h)=>interpolate(white?celestial:inferno,h);
    const x0=white?345:342;
    const rows=[
        [-47,-51,-33,11],[-43,-66,-18,23],[-34,-75,-5,33],[-24,-81,4,38],
        [-14,-84,10,40],[-6,-86,12,41],[0,-86,10,42],[7,-85,16,43],
        [14,-82,24,42],[21,-80,31,40],[28,-77,33,37],[34,-73,30,33],
        [38,-69,26,30],[41,-63,24,27],[46,-49,24,23],[53,-33,19,18],
        [57,-13,12,11],[60,0,5,2],
    ];
    const rings=rows.map(([h,a,b,w])=>[z+a*f,y+h*f,z+b*f,y+h*f,w*f]);
    const bump=(x,h)=>Math.exp(-(x*x+h*h));
    const face=(v,profile)=>{
        const x=Math.abs(v.d)/f, h=(v.y-y)/f, a=(v.z-z)/f;
        const v0=height(h);
        if(profile) {
            // Keep the face in the frontal view through the eye corner.
            // The profile supplies the temple, hinge of the jaw and chin.
            const u=(white?424:431)+4.43*(Math.min(-19,a)+15);
            return s.wild(side, Math.max(78,u)/627, Math.min(449,v0)/627);
        }
        const eye=bump((h+1)/16,(x-23)/30);
        // Continue the outer lid around the turn of the orbit. A true
        // side view should show the iris below the brow, even at rest.
        const col=x0-x*(4.55-1.34*eye);
        const level=white?257:243;
        return s.wild(front,Math.max(116,col)/627, (v0+.394*eye*(level-v0))/627);
    };
    s.sweep("skull",rings,"head",{
        sides:56,steps:3,distanceSteps:2,chart:"skull",
        shape(v){
            const x=Math.abs(v.d)/f, h=(v.y-y)/f;
            const bridge=bump(x/9,(h-7)/15);
            const brow=bump((x-22)/17,(h+8+.32*(x-22))/5);
            const eyes=bump((x-24)/11,(h+.22*(x-24))/6.1);
            const lip=bump((x-13)/10,(h-30)/9);
            const split=bump(x/3,(h-34)/5);
            const cheek=bump((x-32)/11,(h-8)/13);
            const gate=smooth((v.c-.18)/.61);
            v.z+=gate*f*(bridge*2.86+brow*1.55+eyes*.96+lip*3.76-split*2.2+cheek*1.31);
            v.y+=gate*f*(bump((x-14)/9,(h-39)/5)*2.3-bump(x/7,(h-38)/5)*.83);
        },
        map:face,
        blend:v=>{
            const h=(v.y-y)/f;
            const pads=smooth((h-10)/14);
            const border=.459+.233*pads;
            return Math.max(smooth((border-v.c)/.349),smooth((1.05-v.t)/1.05));
        },
        groom:{count:552,style:(t,c,d)=>c<.475&&t>2.3&&t<13
            ? {along:.71,across:.75*d,length:10*f,spread:.164,lift:.23}:null},
    });
    // Raise the nose out of the bridge. The centre of row 12 remains the
    // mouth socket in both deliveries, below and behind the nose.
    const nose=[[20.8,23,30,7],[21.71,24,34,12],[23.8,25,37,12.5],
        [26,27,38,10.3],[29.6,28,37,4.15],[32.1,28,34,.15]];
    s.sweep("nose",nose.map(([h,a,b,w])=>[z+a*f,y+h*f,z+b*f,y+h*f,w*f]),"head",{
        sides:24,steps:3,distanceSteps:2,
        shape(v){v.y-=f*1.72*(v.d/(13*f))**2;},
        map:v=>s.wild(front,(x0-4.07*Math.abs(v.d)/f)/627,(height((v.y-y)/f)+1.32)/627),
    });
    for(const sign of [-1,1]){
        const name=sign>0?"ear.L":"ear.R";
        s.joint(name,"head",z-46*f,y-19*f,sign*32*f);
        const pinna=white?
            [[-49,-47,4,1,51],[-48,-45,9,10,50],[-46,-40,12,15,48],
                [-44,-29,13,17,43],[-43,-19,11,13,37],[-42,-12,6,6,30]]
            : [[-56,-55,1,1,62],[-54,-49,7,6,59],[-51,-40,9,11,52],
                [-49,-31,11,16,44],[-44,-16,13,14,32],[-40,-7,5,6,24]];
        s.sweep(name,pinna.map(([a,b,w,r,x])=>[z+f*(a-w),y+f*b,z+f*(a+w),y+f*b,r*f,x*f*sign]),
            [[2.3,name],[5,"head"]],{
                sides:20, steps:3,
                shape(v){
                    v.z-=f*8*Math.max(0,v.c)**4*Math.sin(Math.PI*v.t/5)+.39*(v.d-v.lateral)*sign;
                },
                map:v=>s.wild(front,(white?153-52*sign*v.s:111+14*v.t-29*sign*v.s)/627,
                    (white?81+32*v.t:61+27*v.t)/627),
            });
        for(let i=0;i<4;i++){
            const w=(a,b,x,r)=>[z+a*f,y+b*f,r*f,r*f,sign*x*f];
            const whisker=[w(22,24+i*2.6,10,.47),w(30,24+i*2.1,17,.39),w(28,23+i*3.1,31,.34),
                w(14,20+i*4.7,48,.22),w(-6-i,19+i*6.59,61+3*Math.cos(i*1.77),.035)];
            s.sweep("whisker",sweepPath(whisker),"head",{
                sides:6,steps:3,map:v=>s.wild(white?"ivory coat":"ochre coat",.21,.29+v.c*.078),
            });
        }
    }
}
