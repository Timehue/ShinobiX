import { bind, curve, mix } from "./sculpt.mjs";
import { equipment } from "./regalia.mjs";
import { lames, pinScarf } from "./lames.mjs";
import { neckerchief } from "./companion-silk.mjs";
import { sweepPath } from "./trail.mjs";

// Place cheek tufts outside the orbit. Roots stay close to the ear and
// hinge of the jaw. Only the free ends take the delayed mane movement.
export function mantle(s,pet,look,frame){
    const {eye:[z,y],scale:f}=pet.head;
    const {width,locks,bib,ruff,young}=look;
    const tuft=(pts,sign)=>sweepPath(pts.map(([a,h,d,r,w=r])=>[z+a*f,y+h*f,r*f,w*f,sign*d*f*width]));
    const lock=(paint,n,i)=>v=>s.wild(paint,.48+.162*Math.cos(i*2.1)+.277*v.c,.035+.916*v.t/n);
    for (const side of [-1,1]){
        for(let i=0;i<(look.slick||look.hood?0:look.tufted?3:young?2:look.lug?3:4);i++){
            const t=i/3, length=(look.boar?62:young?49:69)+Math.sin(i*2.41)*9;
            const hold=look.band&&i===0;
            const strand=(p,r)=>[-19-length*(look.lug?.73:1)*p-6*t,2+t*36+(-12+24*t)*p+6*Math.sin(4*p+t*2)+(hold?10*p:0),
                27+(look.lug?13:19)*p+9*Math.sin(p*3.5),r*(hold?.83:1),r*.75];
            const cheek=(p,r)=>{
                const row=strand(p,r);
                if(look.frame==="runner"&&look.scarf&&!look.band){
                    // Comb the lower cheek back over the high collar
                    // while keeping the fabric knot in front of the fur.
                    const root=Math.max(0,1-2.12*p)**2;
                    row[1]-=t*(16*root+10*p+16*Math.sin(p*2.21));
                    row[2]-=12*root;
                    row[2]-=(side<0?(look.tie?19:12):4)*p*t;
                }
                if(look.wolfCheeks){
                    // The white cheek ends before the dark shoulder ruff.
                    row[0]+=p*(23+12*t);
                    row[1]+=p*(8-12*t)-p*p*(9-6*t);
                    row[2]+=p*(15-11*t);
                    row[3]*=.77;
                    row[4]*=.72;
                }
                if(look.frame==="runner"&&look.scarf&&look.band&&bib&&!look.mask){
                    // Fan the pale cheek locks out over the upper fold.
                    // The collar stays visible when the head lowers.
                    row[1]-=t*(11+12*Math.sin(2.23*p));
                    row[2]-=t*(3.2+3.7*p);
                }
                if(look.cat&&look.ear==="soot"&&look.tuft){
                    // The caracal's long ear tufts leave a narrow ledge
                    // above the scarf. Rake these shorter sideburns upward.
                    row[0]+=12*p*t;
                    row[1]-=t*(7+14*p);
                    row[2]-=4*p*t;
                }
                if(look.tufted){
                    row[1]+=2-15*p+5*t;
                    row[2]+=p*(16+6*t)+9*Math.sin(p*2.89);
                    row[0]-=11*p*(1-t);
                }
                if(look.boar||look.crag) {
                    row[1]-=12*t*p;
                    row[2]+=5*p;
                }
                return row;
            };
            s.sweep("cheek fan",tuft([cheek(0,5),cheek(.25,11),cheek(.53,13),cheek(.78,8),cheek(1,.16)],side),
                "head",{sides:12,steps:4,map:lock(i>0||look.wolfCheeks?look.cheek??ruff??locks:locks,4,i),
                    groom:{count:103,style:(t,c,x)=>t>.56&&t<3.18&&!(hold&&c>.23)?{
                        along:.88,across:.243*x,length:f*9,lift:.29,spread:.11}:null}});
        }
        if(look.horns) {
            const shape=[[-21,-15,24,7],[-26,-31,29,12],[-34,-49,35,11],[-42,-64,40,9],
                [-49,-78,42,7],[-51,-92,41,5],[-43,-114,39,.26]];
            s.sweep("horn",tuft(shape,side),"head",{sides:18,steps:4,map:lock("lacquer",6,0)});
        }
        if(ruff){
            for(let i=0;i<9;i++){
                const angle=(i/8)*2.46;
                const a=-Math.cos(angle),d=Math.sin(angle);
                const wave=Math.cos(i*2.193);
                const long=look.roar||look.beak;
                // The lion's lower locks curl out over its shoulders.
                // Keep both the tips and the curl clear of the sleeves.
                const lift=look.roar?Math.max(0,(i-4)/4):0;
                const sweep=(p,r)=>[
                    -44-((long?109:82)+wave*15)*p+9*p*p,
                    12+a*(33+(long?61:39)*p)+p*p*(16+38*(i/8))-(9+5*wave)*Math.sin(p*4.8)-lift*37*p*p,
                    d*(29+(long?35:22)*p+12*Math.sin(p*2.8))+lift*29*Math.sin(p*2.34),r,r*.91];
                s.sweep("hackles",tuft([sweep(0,8),sweep(.28,19),sweep(.46,16),sweep(.68,12),
                    sweep(.87,6),sweep(1,.15)],side),[[.83,"head"],[3,"neck"]],{
                    sides:10,steps:3,map:lock(ruff,5,i),
                    groom:{count:s.low?14:36,style:(t,c,x)=>t>1.1&&t<4.08?
                        {along:.89,across:x*.33,length:f*14,lift:.26,spread:.14}:null},
                });
            }
            if(!look.wolfCheeks&&!look.crescent)for(let i=0;i<2;i++){
                const path=[[-19,-16,21,6],[-28,-21,36,9],[-45,-22-8*i,45,7],
                    [-62,-31-10*i,48,4],[-76+12*i,-38-16*i,52,.09]];
                s.sweep("brow lock",tuft(path,side),"head",{sides:10,steps:3,map:lock(locks,4,i)});
            }
        }
    }
    if(look.tufted){
        // Pale guard hairs part just above the knot. Shorter tips
        // alongside the ears leave room to turn the ears independently.
        for(let i=-2;i<=2;i++){
            const a=i*.5,m=Math.abs(a), high=look.surcoat?77:89;
            const clump=(t,r)=>{
                const x=i*(6+6*t)+7*t*t;
                const h=-29-t*(high-29-24*m)+4*Math.sin(i*4)*t;
                return [-31-t*(12+11*m)-20*t*t,h,x,r,.91*r];
            };
            const rows=[clump(0,7),clump(.266,12),clump(.482,11),clump(.699,7),clump(.864,3.6),clump(1,.12)];
            s.sweep("winter crest",tuft(rows,1),"head",{
                sides:12,steps:3,map:lock(i===0||i===-2?"sky fur":"snow lock",5,i),
            });
        }
    }
    if(ruff||look.blaze){
        for(let i=-3;i<=3;i++){
            const wave=Math.cos(i*2.5),t=i/3;
            const rows=look.blaze?[
                [-24,-21,i*5,6],[-32,-39,i*8,16],[-38+6*t,-56,i*9+6,14],[-51,-83+22*t*t,i*10-2,12],
                [-49+14*wave,-101+35*t*t+wave*7,i*12-10,7],[-56+12*t,-121+49*t*t+wave*9,i*11+5,.18]]
                : [[-30,-29,i*5,6],[-47,-43,i*8,14],[-61,-50-5*wave,i*10,13],
                    [-83,-54-6*wave,i*12,11],[-107+9*wave,-51,i*13,6],[-124+11*wave,-58+14*t,i*16,.18]];
            if(look.ridge)for(const [j,row] of rows.entries()){
                // Part the ridge between the ears. Sweep the long locks
                // towards the rising shoulder behind the head.
                const u=j/5;
                row[0]-=u*37;
                row[1]-=u*(18+14*(1-t*t));
                row[2]*=.86;
            }
            if(look.blaze)for(const [j,row] of rows.entries()){
                // Tuck the outer flames toward the parting so the ears
                // have room to turn independently on either side.
                row[2]=[4*i,5*i,5*i+3,6*i-1,6*i-4,7*i+3][j];
                if(j>0)row[0]-=j*2;
                if(j===4)row[0]=-64+6*wave;
                if(j===5)row[0]=-76+14*t-6*wave;
            }
            if(look.roar||look.beak)for(const [j,row] of rows.entries()){
                row[1]-=(32+21*wave)*(j/5)**2;
                row[0]-=38*(j/5);
                row[3]*=1.26;
            }
            s.sweep(look.blaze?"spirit crest":"crown lock",tuft(rows,1),"head",{
                sides:10,steps:3,map:look.blaze?v=>s.wild("sunfire",.48+.139*t+.273*v.s,1-.189*v.t)
                    :lock(ruff,5,i),
            });
        }
    }
    const { shoulder:[a,b],neck:h }=frame;
    if(look.ridge||look.wolfCheeks||look.crescent){
        // A second row of locks grows from the withers. Its roots stay
        // on the chest as the crown and jaw turn towards an opponent.
        for(let i=-3;i<=3;i++){
            const edge=Math.abs(i)/3, wave=Math.sin(i*2.2);
            const stroke=(p,w)=>[a+19-p*(153-19*edge+15*wave),
                b-frame.chest*(.85+.41*p-.317*edge)-36*Math.sin(3.18*p)+13*wave*p,
                w,w*.941,i*(11+10*p)+7*Math.sin(p*5+i)*p];
            const rows=[stroke(0,7),stroke(.19,17),stroke(.426,19),stroke(.632,13),
                stroke(.814,8),stroke(1,.1)];
            s.sweep("shoulder lock",sweepPath(rows),[[0,"chest"],[3,"chest"],[5,"spine"]],{
                sides:10,steps:3,map:lock(ruff,5,i),
            });
        }
    }
    if (young||!bib) return;
    for(let i=-4;i<=4;i++){
        const d=i/4,c=Math.cos(i*2.4);
        const lockAt=(t,w)=>{
            const rise=look.armor?55:37;
            const gather=look.roar&&look.hood?1-.457*t*t:1;
            const tuck=look.scarf&&look.frame==="runner"?.164*Math.sin(2.2*Math.min(.69,t))**3*(1-Math.max(0,(t-.58)/.33)):0;
            const lower=look.bibFan?Math.sin(Math.min(1,Math.max(0,(t-.41)/.54))*1.57):0;
            return [a+h*(.58+.51*Math.sin(2.8*t)-.33*d*d-tuck+.245*lower)+6*c*t,mix(y+rise,b+h*(1.176-.243*d*d)*gather,t)+18*lower,
                w,w*.97,d*h*gather*(.41+.43*Math.sin(2.48*t))];
        };
        const path=[lockAt(0,10),lockAt(.24,19),lockAt(.48,24),lockAt(.75,14),lockAt(.91,7),lockAt(1,.11)];
        s.sweep("beard",sweepPath(path),[[0,"head"],[1.4,"neck"],[3,"chest"]],{
            sides:12,steps:3,map:lock(bib,5,i),
            groom:{count:s.low?19:53,style:(t,c,x)=>t>1.37&&t<3.99?
                {along:1,across:x*.34,length:16,lift:.24,spread:.18}:null},
        });
    }
}

export function regalia(s,pet,look,frame){
    neckerchief(s,pet,look,frame,pinScarf);
    lames(s,pet,frame);
    if(look.coral) reef(s,frame);
    if(look.armor) protect(s,frame,look,equipment[pet.id]);
}

function reef(s,{shoulder:[a,b],chest:r}){
    // A small colony of branching blue coral rises through the mantle.
    // The individual pearly buds sit on the same joint as their branches.
    for (let i=-2;i<=2;i++){
        const t=i/2, z=a-54+18*Math.cos(i*3.7), y=b-r+16*t*t;
        const branch=(x,h,w)=>[z-x*.81,y-h,w,w,t*(25+.49*h)];
        const coat=v=>s.wild("midnight",.16+.4*v.s+.29,.112+.77*v.t/5);
        for(const offset of [-1,1]){
            const l=37+9*Math.sin(i*4.2+offset);
            const v=(k,w)=>branch(33*k+19*k*k*offset,l*k,w);
            s.sweep("sea fan",sweepPath([v(-.58,6),v(.12,7),v(.59,5),v(.82,8),v(.96,7),v(1.046,.21)]),
                "chest",{sides:10,steps:3,map:coat});
        }
    }
}

function protect(s,{shoulder:[a,b]},look,kit){
    // Three overlapping scalloped lames on the outside of each scapula.
    const metal=look.armorPaint??"cuirass";
    for(const [side,sign] of [["L",1],["R",-1]]){
        for(let i=2;i>=0;i--){
            const ring=(t,w)=>{
                const z=a-16-3*i;
                const x=[47,72,82][i]+[39,18,11][i]*Math.sin(t*1.55);
                const y=b-97+37*i+[52,50,45][i]*t;
                const reach=[62,60,56][i]*(.905+.16*t)*w;
                return [z-reach,y,z+reach,y,9*w,sign*x];
            };
            const path=[ring(0,.71),ring(.12,.92),ring(.31,1),ring(.76,1),ring(.91,1.07),ring(1,.973),ring(1,.77)];
            // Keep the three plates nested. A common shoulder rotation
            // at each overlap lets the fasteners slide with the arm
            // without twisting the rear edge of each plate through it.
            const binding=[[-i*4,"chest"],[32-i*4,"front_upper."+side]];
            s.sweep("shoulder plate",path,binding,{
                sides:24,steps:3,distanceSteps:1,
                shape(v){
                    v.y+=v.c*v.c*(12-5*v.t/5)-3*v.c;
                    v.d+=sign*(14-22*v.c*v.c);
                },
                map:v=>s.wild(metal,.5+.46*v.c,.021+.159*v.t),
            });
            // The edge seam stays visible on the distant mesh. Each
            // fastener is subpixel at that scale.
            if (!s.low) for(const k of [-1,1]){
                // Follow ring 3. Rigid fasteners travel with the skin at
                // their centre, even as the shoulder rotates on a lunge.
                const c=k*.62;
                const [rear,h,front,,depth,lateral]=path[3];
                const z=mix(rear,front,.5+c*.5);
                const height=h+c*c*9-3*c;
                const x=lateral+sign*(14-22*c*c+depth*Math.sqrt(1-c*c));
                const rivet=(u,w)=>[z-w,height+u,z+w,height+u,w,x];
                s.sweep("rivet",[rivet(-4,.5),rivet(-2,3.4),rivet(0,4),rivet(2,3.4),rivet(4,.5)],
                    ()=>bind(binding,3),{sides:8,steps:2,map:v=>s.wild("gold",.49+.26*v.s,.126+.194*v.t)});
            }
        }
        const tassel=(t,w)=>[a+59-t*24,b-58+t*51,w,w,(79+t*22)*sign];
        s.sweep("silk",sweepPath([tassel(0,6),tassel(.13,7),tassel(.27,4),tassel(.91,10),tassel(1,8)]),
            "chest",{sides:10,steps:3,map:v=>s.wild("indigo",.5+.41*v.s,.021+.231*v.t)});
    }
    // Turn one continuous cord around the withers. At the middle of
    // the back its tangent runs across the body, so a profile-only
    // sweep would collapse the tube just where the two sides meet.
    const half=[[-66,-82,11,0],[-56,-87,11,31],[-9,-98,11,57],[46,-78,11,77],
        [82,-37,11,62],[95,-22,10,34],[89,-11,11,1]];
    const cord=[...half.slice(1).reverse().map(([z,y,w,d])=>[z,y,w,-d]),...half];
    const last=cord.length-1;
    s.sweep("braid",cord.map(([z,y,w,d])=>[a+z,b+y+w,a+z,b+y-w,w,d]),"chest",{
        sides:16,steps:4,distanceSteps:2,
        shape(v){
            const [z0,y0,,d0]=curve(cord,Math.max(0,v.t-.02));
            const [z1,y1,,d1]=curve(cord,Math.min(last,v.t+.02));
            const dx=d1-d0,dy=y1-y0,dz=z1-z0;
            const base=Math.hypot(dx,dz), length=Math.hypot(base,dy);
            const up=v.c*v.radius/length;
            v.z=v.cz-(dz*dy*up+dx*v.radius*v.s)/base;
            v.d=v.lateral+(dz*v.radius*v.s-dx*dy*up)/base;
            v.y=v.cy+up*base;
        },
        split:(v,q)=>{
            const d=Math.abs((v.t+q.t)*.5-last*.5);
            return d>=3&&d<3.5||d>=5&&d<5.5||d<=.5;
        },
        map:(v,rim)=>s.wild(rim?kit.trim:kit.braid,.089+.81*Math.acos(v.c)/Math.PI,.026+.156*Math.abs(v.t-last*.5)),
    });
    const seal=(t,w)=>[a+96+10*t,b-7+24*w,a+96+10*t,b-7-24*w,24*w];
    const face=v=>[.5+.017*v.d,.5+.017*(v.y-b+7)];
    s.sweep("medallion",[seal(-1,.61),seal(-.3,1.08),seal(.79,1.05),seal(.85,.94),seal(.99,.85),seal(1,.06)],"chest",
        {sides:28,steps:3,map:v=>s.wild("cuirass",...face(v))});
    s.sweep("bezel",[seal(.83,.934),seal(1.12,.958),seal(1.29,.894),seal(1.23,.774),seal(.93,.751)],"chest",
        {sides:28,steps:2,map:v=>s.wild("gold",...face(v))});
    s.sweep("mirror",[seal(.91,.84),seal(1.22,.694),seal(1.28,.501),seal(1.31,.061)],"chest",
        {sides:24,steps:3,map:v=>s.wild("silver",...face(v))});
}
