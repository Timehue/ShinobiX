// The band is cut around the crown and gathered into a knot behind one
// ear. Its two streamers turn edge-on at different points. Only their
// free lengths use the silk bones. The fabric over the eyes and muzzle
// travels with the skull.
const folds = {
    cuirass:"espresso", bark:"espresso", orange:"orange fold", cobalt:"blue fold", indigo:"navy fold", ruby:"scarlet fold", teal:"green fold",
    pitch:"black fold", charcoal:"black fold", iris:"violet fold", linen:"pale fold",
    "mist silk":"mist silk", "olive spot":"olive spot", marine:"ocean fold", cerulean:"blue fold", silhouette:"navy fold",
};
const hems = { cobalt:"blue hem", cerulean:"blue hem", indigo:"navy hem", ruby:"scarlet hem", teal:"green hem", marine:"navy hem" };
const weave = key => key==="cobalt"?"blue weave":key==="indigo"?"navy weave":folds[key];

export function garmentTiles(look){
    const {band,plate,mask,blind,scarf,tie}=look;
    const tiles=[];
    if(band||blind){
        const key=band??"indigo";
        tiles.push(folds[key],hems[key]??folds[key]);
        if(plate)tiles.push("quicksilver","black iron");
    }
    if(mask)tiles.push(weave(band),folds[band]);
    if(loomNeedsContrast(look))tiles.push("pale fold");
    if(tie)tiles.push(folds[tie]);
    if(scarf)tiles.push(folds[scarf],hems[scarf]??folds[scarf]);
    if(look.surcoat)tiles.push(folds[look.surcoat],folds[look.sash??look.surcoat]);
    return tiles;
}

const loomNeedsContrast = look => look.harness && look.band==="cobalt";
const around = v=>Math.acos(v.c)/Math.PI;
const sq = x=>x*x;
export const cloth = (s,key,n)=>v=>s.wild(folds[key],.06+.89*around(v),.04+.92*v.t/n);

export function bow(s,bone,anchor,scale,colors,reach,angle,offset=1,spread=bone==="head"?23:14) {
    const [z,y,lateral]=anchor;
    const f=scale;
    const center=(h,q)=>[z-q*f,y+h*f,z+q*f,y+h*f,q*1.07*f,lateral];
    s.sweep("silk knot",[center(-10,4),center(-8,9),center(-3,11.6),center(3,11.5),
        center(8,9),center(10,4)],bone,{
        sides:16,steps:2,
        shape(v){
            v.y+=.41*(v.z-z);
            v.d+=offset*f*(1.23*Math.cos(v.t*2)+.78*v.c);
        },
        map:v=>s.wild(folds[colors[0]],.08+.82*v.t/5,.49+.43*v.c),
    });
    for(let i=0;i<2;i++) {
        const sign=i?1:-1, key=folds[colors[i]];
        const cross=(p,w)=>{
            const wave=Math.sin(Math.PI*p);
            const a=z-reach*f*(i?.829:1)*p;
            const h=y+f*(p*(angle+sign*spread)+sign*3.46*Math.sin(4.66*p)+
                8.2*Math.sin(6.45*p+sign*.96)*wave+sign*3.5*wave);
            const x=lateral+f*offset*(34*p+15*wave+sign*6.1*wave);
            const roll=.03+sign*(p*.61+.24*wave);
            return [a+roll*w*f,h+w*f,a-roll*w*f,h-w*f,f*(.74+.074*w),x];
        };
        const path=[cross(0,3),cross(.123,6),cross(.31,11.5),cross(.5,12.8),cross(.67,9.9),
            cross(.829,6.7),cross(.942,3.04),cross(1,.24)];
        s.sweep(bone==="head"?"ribbon":"silk",path,bone,{
            sides:10,steps:3,distanceSteps:1,
            shape(v){
                const fan=Math.sin(Math.PI*v.t/7);
                v.d+=offset*f*fan*((1-v.c*v.c)*4.64+v.c*(3+3.5*Math.sin(v.t*.86)));
                v.y+=f*v.c*v.c*fan*2.58;
            },
            map:v=>s.wild(key,.946-.91*v.t/7,.38+.341*v.c),
        });
    }
}

export function guard(s,z,y,f,slope=-.19,stamp,seat=0){
    // The iron backing, brushed metal and studs use the same cylindrical
    // bend. Rounded edges keep the plate thin from the side.
    const depth=(x,h)=>20.14+slope*h-.0096*x*x-.37*Math.sin(.11*x);
    const ring=(h,w,a)=>[z+(a-2)*f,y+f*(h-29),z+a*f,y+f*(h-29),w*f];
    for(const rim of [true,false]){
        const h=rim?11.31:10.13,w=rim?28.45:27.11;
        const q=rim?.69:2.1;
        const path=[ring(-h,w-3.1,q-.5),ring(-h+.61,w-1.59,q),
            ring(-h+2.2,w-.26,q),ring(-h+4.1,w,q),ring(h-3.79,w,q),
            ring(h-2,w-.17,q),ring(h-.54,w-1.61,q),ring(h,w-3.1,q-.42)];
        s.sweep(rim?"brow backing":"brow plate",path,"head",{
            sides:32,steps:2,distanceSteps:1,
            shape(v){
                const x=v.d/f;
                v.z+=f*(depth(x,(v.y-y)/f+29)-Math.pow(v.s,10)*.41);
                if(rim&&seat)v.z-=f*seat*sq(Math.max(0,-v.c));
                v.y-=f*(.047*x+.52*sq(x/w));
            },
            map:v=>s.wild(rim?"black iron":"quicksilver",.5+.47*v.d/(f*w),.08+.84*v.t/7),
        });
    }
    if(stamp) {
        // Enamel follows the same curved surface between the rivets.
        const rows=[ring(-8.4,3.9,2.3),ring(-7.2,7.1,2.85),ring(-3.16,10.2,3.24),
            ring(.91,11.36,3.31),ring(5.7,8.87,2.78),ring(8.53,2.63,2.34)];
        s.sweep("enamel",rows,"head",{
            sides:24,steps:2,
            shape(v){
                const x=v.d/f;
                v.z+=f*depth(x,(v.y-y)/f+29);
                v.y-=f*(.047*x+.52*sq(x/27));
            },
            map:v=>s.wild(stamp,.5+v.d/(f*24.9),.041+.182*v.t),
        });
    }
    for(const x of [-21.64,21.64]) for(const h of [-5.76,5.76]){
        const a=depth(x,h)+1.71;
        const b=h-29-.047*x-.52*sq(x/27);
        const pin=(u,w)=>[z+(a+u)*f,y+f*(b+w),z+(a+u)*f,y+f*(b-w),w*f,x*f];
        s.sweep("rivet",[pin(-2.33,1),pin(-.24,2.11),pin(.66,2.09),pin(1.02,1.72),pin(1.76,.86),pin(1.91,.09)],"head",{
            sides:10,steps:2,distanceSteps:1,
            map:v=>s.wild("quicksilver",v.t<3?.924:.36+.306*v.s,.49+.33*v.c),
        });
    }
}

export function headdress(s,pet,look){
    const {eye:[z,y],scale:f}=pet.head;
    const {band,blind,plate}=look;
    if(!band&&!blind)return;
    const color=blind?"indigo":band;
    const loops=blind?[[-20,-89,13,44],[-19,-96,21,51],[-15,-98,23,53],
        [-9,-99,21,53],[0,-100,20,52],[4,-97,23,53],[11,-95,21,52],
        [16,-92,24,51],[19,-84,18,45]]:[
        [-43,-78,3,37],[-42,-86,9,43],[-39,-89,12,46],[-33,-94,14,48],
        [-29,-96,13,48],[-26,-98,16,50],[-21,-98,17,51],
        [-18,-95,17,50],[-17,-87,9,44]];
    const ring=([h,a,b,w])=>[z+a*f,y+h*f,z+b*f,y+h*f,w*f*look.width];
    s.sweep(blind?"blindfold":"headband",loops.map(ring),"head",{
        sides:40,steps:3,distanceSteps:2,
        shape(v){
            const u=v.t/8, fold=Math.sin(v.a*2+u*3)*v.s;
            const hang=(blind?2:6.5)*(1-v.c);
            const crease=3.7*fold*Math.sin(Math.PI*u);
            v.y+=f*(hang-2.26*v.s+crease+(blind?2.63*(1-v.c*v.c)-Math.max(0,v.c)**8*2.6:0));
            v.z+=f*(1.06*fold+Math.max(0,v.c)**4*(plate?0:.82));
            v.d+=f*(1.15*v.s*Math.sin(Math.PI*u*3+.26*v.s));
        },
        map:v=>s.wild(hems[color]??folds[color],.039+.908*around(v),.016+.968*v.t/8),
    });
    if(plate)guard(s,z,y,f);
    if(look.studs) for(const n of [-1,0,1]){
        const x=24*n*look.width;
        const pin=(u,r)=>[z+(15+u-7.76*n*n)*f,y+f*(-29+r-1.4*n),
            z+(15+u-7.76*n*n)*f,y+f*(-29-r-1.4*n),r*f,x*f];
        s.sweep("rivet",[pin(-7,3),pin(-2,5),pin(1,5),pin(2.85,4),pin(4.09,2.6),pin(4.49,.2)],"head",{
            sides:14,steps:2,shape(v){v.z-=(v.d-x*f)*.45*n;},
            map:v=>s.wild("silver",.082+.17*v.t,.5+.32*v.s),
        });
    }
    if(look.hoodTop){
        const hat=(h,a,b,w)=>[z+a*f,y+h*f,z+b*f,y+h*f,w*look.width*f];
        s.sweep("silk cap",[hat(-54,-47,-24,11),hat(-52,-63,-11,23),
            hat(-47,-76,1,34),hat(-41,-86,7,41),hat(-33,-91,13,45),hat(-28,-91,9,44)],
            "head",{sides:40,steps:3,distanceSteps:2,
                shape:v=>{v.y+=f*(.83*Math.sin(v.a*3)+.113*v.t*v.t);},
                map:v=>s.wild(weave(band),.5+.43*v.s,.13+.146*v.t),
            });
    }
    if(look.plates==="leaves"){
        // The high collar of scales leaves no room for long ends. A
        // folded side knot follows the temple, clear of the first plate.
        const at=[z-49*f,y-21*f,-50*f*look.width];
        bow(s,"head",at,f*.894,[band,band],38,4,-1);
    }
    if(look.boar){
        if(look.fiery){
            // A doubled cloth panel with a piped edge. Wrap the ends
            // around the forehead so the backing meets the band.
            const layer=(h,r,k)=>[z+(k-4.9)*f,y+h*f,z+k*f,y+h*f,r*f];
            const rows=[layer(-42,19,13),layer(-41.3,22,16.1),layer(-39,24,18.3),
                layer(-37,24.5,19.1),layer(-34,24.6,18.6),layer(-24,24.5,20.7),
                layer(-20,24.3,21.3),layer(-18,23,20.6),layer(-17.2,20,16.2)];
            s.sweep("brow patch",rows,"head",{
                sides:36,steps:3,distanceSteps:2,
                shape(v){
                    const x=v.d/f;
                    v.z-=f*(.0093*x*x-.72*Math.pow(v.s,10));
                    v.y+=f*(.00221*x*x-.036*x);
                },
                map:v=>s.wild(folds[band],.47+.37*v.s,.084+.096*v.t),
            });
        }
        bow(s,"head",[z-71*f,y-17*f,-41*f*look.width],f*.93,[band,band],61,2,-1);
        return;
    }
    if(look.roar||blind||look.plates)return;
    const tie=look.tie??band;
    if(look.shoulderRock) {
        // Lead both ends up from behind the ear, clear of the high
        // stone plates as the head tilts back in the greeting.
        bow(s,"head",[z-63*f,y-28.36*f,-49*f*look.width],f*.887,[tie,tie],89,-59,-1,19);
        return;
    }
    const length=look.young?55:plate?86:look.ruff?96:69;
    bow(s,"head",[z-84*f,y-14*f,-32*f*look.width],f,[tie,loomNeedsContrast(look)?"linen":tie],length,-9,-1);
}

// A continuous covering from the bridge down under the jaw. Give the
// cloth its own thickness at the rolled edge. The mouth socket lies on
// this surface so an elemental breath clears the cloth.
export function faceWrap(s,pet,look){
    const {eye:[z,y],scale:f}=pet.head;
    const reach=22+look.snout;
    const rows=[[17,-78,reach-5,40],[17,-86,reach+1,45],[18,-87,reach+2,46],
        [21,-88,reach+4,46],[25,-87,reach+5.3,44],[33,-81,reach+5,41],
        [39,-72,reach+2,37],[45,-60,reach-1,31],[51,-49,reach-5,25],
        [54,-41,reach-10,16],[55,-36,reach-22,11]];
    s.sweep("face wrap",rows.map(([h,a,b,w])=>[z+a*f,y+h*f,z+b*f,y+h*f,w*look.width*f]),"head",{
        sides:48,steps:3,distanceSteps:2,
        shape(v){
            const u=v.t/10;
            const bridge=Math.pow(Math.max(0,v.c),22);
            const cheek=Math.sin(Math.PI*u);
            v.y+=f*((5.46-5.52*bridge)*(1-u)-6*(1-v.c)*(.44+.73*u)+2.15*cheek*v.s);
            if (pet.id==="starter-lightning-r") {
                const high=(1-u)**2*Math.max(0,v.c);
                v.y-=f*11.82*high;
                v.z-=f*13.34*high**2;
            }
            v.z+=f*(bridge*(1.64-.4*u)+2.02*Math.sin(v.t*1.4+2.75*v.s)*cheek*v.s*v.s);
            // Two tension folds angle up toward each ear. Lift the upper
            // hem off the cheek without moving it across the eyes.
            const pull=Math.abs(v.s);
            const crest=2.5*Math.exp(-sq((v.t-2.8+pull*.73)/.79))
                +2.11*Math.exp(-sq((v.t-6.35+pull*1.72)/.85));
            const ease=crest*(.42+.58*pull);
            v.z+=f*ease*v.c;
            v.d*=1-.067*cheek+.024*Math.sin(v.t*2.01+.83*v.s)*cheek;
            const seam=(look.hoodTop?6.24:4.4)*Math.exp(-sq((v.c-.06)/.354));
            v.d+=f*(ease+seam*(1-.81*u))*v.s;
            // Follow the back of the head above the collar. The chin
            // narrows much faster than the fabric round the nape.
            const draw=Math.min(1,Math.max(0,(.19-v.c)/.82));
            const back=draw*draw*(3-2*draw);
            const tuck=Math.sin(1.46*v.t+.61*v.s);
            const radius=45.2+1.26*tuck-4.5*sq(u);
            v.z+=back*(z+f*(-45+v.c*(radius+3))-v.z);
            v.d+=back*(f*(radius+4.2)*look.width*v.s-v.d);
            v.y+=back*(y+f*(-4+23*u+2.5*v.s)-v.y);
        },
        map:v=>s.wild(weave(look.band),.06+.862*around(v),.045+.906*v.t/10),
    });
}

// Orient the pointed front of a neckerchief along the brisket. Its
// underside tucks inwards and the tie draws the folds up to the nape.
export function neckerchief(s,pet,look,frame,pinScarf){
    const {shoulder:[a,b],neck:r}=frame;
    const {eye:[z,y],scale:f}=pet.head;
    const {scarf,young,ruff}=look;
    if(!scarf)return;
    const sideTie=look.frame==="runner"&&!look.band;
    const snug=young?1.23:ruff?1.221:1.222;
    const az=young?a+11:a+(z-44*f-a)*(look.boar?.438:.474);
    const n=look.boar||look.crag?b+3:young?b-19:y+(b-y)*(look.frame==="burrow"?.821:.686);
    const size=r*(look.boar||look.crag?1.31:snug);
    const row=(h,w)=>[az-w*size,n+h*size,az+w*size,n+h*size,w*size*.969];
    const points=[row(-.341,.821),row(-.35,1.01),row(-.307,1.064),row(-.199,1.089),
        row(-.115,1.008),row(-.07,1.086),row(.045,1.113),row(.112,1.041),
        row(.181,1.129),row(.26,1.108),row(.298,1.037),row(.302,.891)];
    const bend=v=>{
        const u=Math.min(.87,v.t/11);
        const slope=Math.max(0,v.c);
        const point=Math.max(0,1-Math.abs(v.s)*1.04)*slope;
        const tuck=Math.sin(5.72*v.a+1.76*u);
        const drop=(.127+.156*u)*slope+(.19*u+.432*u*u)*point;
        v.y+=size*(drop+tuck*.027+.068*v.s-.152*(1-v.c));
        // Pull the side folds over the top of the shoulder, meeting
        // the knot on the same surface even in a three-quarter view.
        v.d*=1+.054*(1-v.c*v.c);
        v.d+=size*.037*u*slope;
        v.z+=size*((.065+.091*u)*slope+(.057+.13*u)*(1-v.c));
        // Deep manes cover the fastening. Tuck the return inside the
        // hackles so the top of a single pleat cannot pierce the fur.
        if(ruff) v.z+=size*.315*sq(Math.min(0,v.c));
        if(sideTie){
            // Bring the knot around the side of the neck. Let the hem
            // clear the shoulder before the two tails start to trail.
            const rear=Math.max(0,-v.c);
            const setback=Math.max(0,Math.min(1,1.75-(b-y)/frame.chest));
            v.y-=size*(.11+.47*setback+.21*u)*rear;
            // Widen the back edge with the slant of the neck. Without
            // this return only the lip of the top pleat clears the ruff.
            v.z-=size*(.151+.531*u+(look.tie?.124:0))*rear;
            v.d*=1+(.141+.231*u)*rear;
            const close=look.tie?.193:0;
            v.d*=1+(.195+close)*(1-v.c*v.c);
            v.y-=size*(.119+.179*u)*rear*rear;
        }
        if(look.boar||look.reach==="tapir"){
            // Short, heavy necks pitch forwards. Bring the lower fold
            // back to the rib cage and gather the sides over each shoulder.
            const depth=Math.max(0,(v.c+.53)/1.53);
            const tip=look.fiery?.21:.097;
            v.z-=size*depth*(.085+.698*u*u+.126*u);
            v.y-=size*(tip*point+.125+.044*slope+.126*u);
            v.d*=1+(.115+.064*u)*v.s*v.s;
            const back=Math.max(0,-v.c);
            v.z-=size*(.141+.34*u)*back;
            v.d*=1+(.18+.085*u)*back;
            v.y+=size*(.067*Math.sin(3.6*v.a+4.73*u)+.101*u)*v.s*v.s;
            v.y-=size*(.27+.21*u)*Math.max(0,-v.c);
        }
        if(young||look.crag){
            // A cub's chin nearly rests on its chest. Keep the front
            // folds below the jaw while raising the return over the back.
            const rear=Math.max(0,-v.c);
            const lift=look.crag?.72:look.mask?.285:.86;
            const front=look.crag?-.16:look.surcoat?.12:.041;
            v.y+=size*((look.crag?-.073:.135)*slope+.094*v.s*v.s-(lift+.241*u)*rear);
            v.d*=1+(.156+.144*u)*(1-v.c*v.c);
            if(young){
                if(look.tufted){
                    v.y+=size*.185*slope;
                    v.z+=size*.129*slope;
                }
                const side=v.s*v.s;
                v.d*=1+(.088+.082*u)*side;
                v.y+=size*side*(.059+.094*u);
                if(look.mask)v.z-=size*rear*(.115+.171*u);
            }
            v.z-=size*((.383+.39*u)*rear+(.057+.183*u-front)*u*slope);
        }
        if((look.frame==="runner"&&look.band)||look.frame==="scurry"||
            (look.frame==="burrow"&&!look.plates&&look.reach!=="tapir")){
            const rear=Math.max(0,-v.c);
            const seated=look.frame==="burrow";
            const close=look.frame==="runner";
            const raise=look.digging?.477:seated?.723:close?.601:.422;
            const crown=close?.182:.121;
            // Trace the neckline toward the shoulder blades. Bias the
            // loose lower folds back over the faster widening chest.
            v.y-=size*((raise+.183*u)*rear+.056*v.s*v.s);
            v.d*=1+(crown+.129*u)*(1-v.c*v.c)+(.163+.088*u)*rear;
            v.z-=size*((.256+.331*u)*rear+(.128+.106*u)*u*slope);
        }
        if(look.shoulderRock){
            // Slip the return under the stone mantle. Keep the pin and
            // three loose folds in front of the tall leading edge.
            const back=Math.max(0,.25-v.c);
            v.z+=size*.295*back;
            v.d*=1-.264*back;
            v.y+=size*.347*back;
        }
        if(look.frame==="brook"){
            // The long neck slopes back into the shoulder. Turn up the
            // back of the collar above that slope and ease the lower folds
            // over the wider part of the neck, keeping the bib in place.
            const rear=Math.max(0,-v.c);
            const gather=Math.min(.62,(b-y)/r*.18);
            v.y-=size*(gather+.12*u)*rear;
            const backEase=look.tucked?.316:0;
            if(look.harness&&b-y<1.5*r){
                // The high pack covers the return. Taper the last fold
                // under its strap to keep it clear of the shoulder.
                const seat=Math.min(1,1.77*rear);
                v.z+=size*(.094+.114*u)*seat;
                v.d*=1-.148*seat*u;
                v.y+=size*.185*seat;
            }
            v.z-=size*(.118+.44*u+backEase)*rear;
            v.d*=1+(.089+backEase*.66)*rear;
        }
    };
    s.sweep("scarf",points,[[0,"neck"],[5,"scarf"]],{
        sides:44,steps:3,distanceSteps:2,shape:bend,map:cloth(s,scarf,11),
    });
    pinScarf?.(s,pet.id,points,bend,size);
    if(hems[scarf]) {
        const lip=[row(.222,1.09),row(.239,1.126),row(.273,1.121),row(.285,1.087),row(.302,1)];
        s.sweep("stitched edge",lip,"scarf",{
            sides:44,steps:1,shape(v){
                const t=v.t;
                v.t=8.71+.26*t;
                bend(v);
                v.t=t;
            },
            map:v=>s.wild(hems[scarf],.046+.91*around(v),.015+.052*v.t),
        });
    }
    const contrast=look.tie&&!look.band;
    // A second set of streamers disappears under the cheeks of a
    // short-necked animal. Tuck those ends back through the scarf.
    if(look.blind||look.band&&!contrast&&!(young&&scarf==="ruby"))return;
    const sign=-1;
    const place=sideTie
        ? [az-size*.057,n-size*.184,sign*size*(look.tie?1.528:1.296)]
        : look.frame==="brook"
        ? [az-size*.693,n-size*.652,sign*size*.888]
        : young&&look.mask?[az-size*.64,n-size*.362,sign*size*1.048]
        : [az-size*.574,n-size*.424,sign*size*.863];
    const k=Math.max(sideTie?.987:.82,size/69);
    if(contrast)bow(s,"scarf",place,Math.max(1.23,k),[look.tie,look.tie],113,sideTie?-52:-71,sign,sideTie?23:14);
    else if(young||!ruff)bow(s,"scarf",place,k,[scarf,scarf],young?46:sideTie?99:86,young&&look.mask?9:young?-17:-31,sign,sideTie?23:14);
}
