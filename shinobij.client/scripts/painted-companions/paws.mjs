import { sweepPath } from "./trail.mjs";

// A rounded metacarpal pad feeds individually modelled toes.
// Keep every sole on the shared contact plane, right out to the outer
// digit. The paw joint keeps the whole plant level while the hock turns.
export function pawPad(s, joint, x, ankle, floor, scale, fur, clawTone, digits=4, digging=0, knuckle=false,wrapped=false,nails) {
    layPaw(s,joint,x,ankle,floor,scale,fur,{clawTone,digits,digging,knuckle,wrapped,nails});
}

// Carry the shin into the first ring of the pad. The paw joint owns the
// whole rim on both charts, so a planted toe can never lift off the ankle.
export function sewnPaw(s, joint, x, ankle, floor, scale, fur, rim, end, options={}) {
    layPaw(s,joint,x,ankle,floor,scale,fur,{...options,rim,end});
}

export function padPaint(v,x,floor,p) {
    return [.43+.178*(v.d-x)/(24*p),.413+.168*(v.y-floor+27)/(33*p)];
}

function layPaw(s,joint,x,ankle,floor,p,fur,{rim,end,clawTone,digits=4,digging=0,knuckle,wrapped,nails}) {
    const pad=(a,b,d,w)=>[ankle+(a-d)*p,floor+b*p,ankle+(a+d)*p,floor+b*p,w*p,x];
    const paint=v=>s.wild(fur,...padPaint(v,x,floor,p));
    const sole=v=>{v.y=Math.min(floor,v.y);};
    // Keep the heel seated inside the soft wrist wrap as the toes
    // rotate forward under the chest of the smallest runners.
    const heel=rim?[end,pad(4.84,-20.3,22.21,21.4)]
        :wrapped?[pad(0,-29,5,6),pad(2,-22.9,9.4,10.2),pad(5,-19.2,17.6,16.7)]
        :[pad(-1,-41,9,11),pad(0,-32,16,17),pad(4,-25,22,20)];
    const padSection=s.sweep(joint,[...heel,
        pad(9,-15,26,24),pad(10,-7,25,24),pad(10,-2,22,21),pad(9,0,16,16),pad(9,0,3,5)],joint,{
        rim,openStart:!!rim,sides:24,steps:rim?.unroll?2:3,map:paint,shape:sole,
    });
    if(rim){
        const last=rim.stride*rim.rings;
        for(let j=0;j<rim.stride;j++)rim.seam.set(last+j,padSection.first+j);
    }
    for(let i=0;i<digits;i++){
        const a=i-(digits-1)/2,d=a*(digits===5?9.61:digits===3?14.2:10.63);
        const tip=(digits===5?34:33)-Math.abs(a)*6.77;
        const toe=(offset,h,r,w)=>[ankle+(tip+offset)*p,floor+p*Math.min(0,h+r),
            ankle+(tip+offset)*p,floor+p*(h-r),w*p,x+p*(d+a*offset*.084)];
        s.sweep("toe",[toe(-17,-18,4,4),toe(-11,-16,9,7),toe(-4,-13,11,8.72),
            toe(2,-11,11.63,8.89),toe(8,-10,9.59,8.27),toe(11,-9,6.9,5.7),toe(13,-9,1.2,1)],joint,{
            sides:12,steps:3,map:paint,shape:sole,
        });
        if (nails) {
            // A tapir bears weight on short hoof-like nails. Broaden the
            // middle toe and seat the rounded edge on the same plane as
            // the pad, including on the narrower outside digits.
            const size=1-.146*Math.abs(a);
            const nail=(h,sweep,r,width)=>[ankle+(tip+sweep-r)*p,floor+h*p,
                ankle+(tip+sweep+r)*p,floor+h*p,width*size*p,x+p*(d+a*.8)];
            s.sweep("nail",[nail(-17,5,2,3),nail(-14,7,4.76,6),nail(-8,8,6.94,7.11),
                nail(-2.45,8.63,7.46,7.31),nail(-.24,8.78,7.39,7.05),
                nail(0,8.7,5.16,5.19),nail(0,8.2,1.2,1)],joint,{
                sides:12,steps:2,shape:sole,map:v=>s.wild(nails,.52+.372*v.s,.057+.14*v.t),
            });
        } else if (knuckle) {
            // The long middle claws curl under the knuckle while the
            // shorter outside digits spread to carry the animal's weight.
            const curl=(z,y,r)=>[ankle+(tip+z)*p,floor+y*p,r*p,.69*r*p,x+p*(d+a*1.9)];
            s.sweep("claw",sweepPath([curl(3,-19,3),curl(10,-16,6),curl(15,-10,5),
                curl(14,-4,3.75),curl(9,-2,1.72),curl(3,-1.2,.16)]),joint,
                {sides:8,steps:3,shape:sole,map:v=>s.wild(clawTone,.43+.306*v.c,.077+.145*v.t)});
        } else if (digging) {
            // The knuckles of the scoop spread outwards. The curved claws
            // move with the wrist and meet the same plane as the toe pads.
            const length=(.81-.111*Math.abs(a))*(a<0?.96:1)*digging;
            const hook=(u,h,r)=>[ankle+(tip+4+35*u*length)*p,floor+h*p,r*p,.8*r*p,
                x+p*(d+Math.sign(x)*u*u*13.71+a*u*3.46)];
            s.sweep("claw",sweepPath([hook(0,-12,6),hook(.18,-14,7.3),hook(.45,-14,6.8),
                hook(.74,-10,5.04),hook(.92,-4,2.61),hook(1,-.58,.24)]),joint,
                {sides:10,steps:3,map:v=>s.wild(clawTone,.073+.848*Math.acos(v.c)/Math.PI,.935-.179*v.t)});
        } else if (clawTone) {
            const claw=(a,h,r)=>[ankle+(tip+a)*p,floor+h*p,r*p,.92*r*p,x+d*p];
            s.sweep("claw",sweepPath([claw(6,-15,1.8),claw(10,-13,2.8),claw(13,-9,2.3),claw(16,-2,.19)]),joint,
                {sides:8,steps:3,map:v=>s.wild(clawTone,.039+.922*Math.acos(v.c)/Math.PI,.022+.312*v.t)});
        }
    }
}
