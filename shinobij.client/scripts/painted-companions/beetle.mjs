import { curvedSkin } from "./curved-skin.mjs";
import { bind, mix, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { browClasp, clasp } from "./ironwork.mjs";
import { bow } from "./companion-silk.mjs";
import { pincers, shield, walkingLeg } from "./pebble.mjs";
import { pinions } from "./tidal-limbs.mjs";

export function insect(d){
    const pet=study(d);
    if (d.crab) return {...pet, origin:[300,d.ground], charts:{skull:[723,532]}};
    pet.origin=[d.thorax[0],d.ground];
    pet.charts={skull:[544,391]};
    return pet;
}

const pairs=[["L",1],["R",-1]];

const coat = d=>d.moth?"velvet ash":d.stag?"iron blue":"obsidian shell";
const horn = d=>d.moth?"black iron":d.stag?"marine horn":"gunmetal";
const finish = (s,material,n)=>p=>s.wild(material,.498+.411*p.c,.049+.901*p.t/n);

function tarsus(s,d,side,sign,i){
    const [x,y,l,k,q,a,z,b,u,v,m,w]=d.legs[i];
    const name=k=>"leg_"+["rear","mid","front","outer"][i]+"_"+k+"."+side;
    const upper=name("upper"),lower=name("lower"),foot=name("foot");
    s.joint(upper,"thorax",x,y,sign*l);
    s.joint(lower,upper,k,q,sign*a);
    s.joint(foot,lower,z,b,sign*u);
    const g=d.ground;
    const span=([x,y,l],[z,b,u],t,r)=>[mix(x,z,t),mix(y,b,t),r*w,r*w*.947,sign*mix(l,u,t)];
    const thigh=(t,r)=>span([x,y,l],[k,q,a],t,r);
    const shin=(t,r)=>span([k,q,a],[z,b,u],t,r);
    const toe=(t,r)=>span([z,b,u],[v,g,m],t,r);
    const links=[[x,y-w*1.363,w*.767,w*.931,sign*l*.47],thigh(.041,.913),thigh(.24,1.181),thigh(.61,1.208),
        thigh(.837,.992),thigh(.891,1.119),thigh(.943,.842),thigh(1,.667),
        shin(.074,.782),shin(.244,.898),shin(.488,.921),shin(.556,1.04),
        shin(.612,.703),shin(.809,.616),shin(1,.598),toe(.089,.579)];
    const bones=[[0,"thorax"],[1.818,upper],[6.476,upper],[7.502,lower],
        [13.479,lower],[14.654,foot]];
    if(d.crab) return walkingLeg(s,upper,links,bones,foot,toe);
    const tube=curvedSkin(links.map(([a,h,r,,l])=>[l,h,a,
        r*(d.moth?1.151:d.stag?1.449:1.296)]),[0,-.931,.308]);
    s.sweep(upper,tube.rows,bones,{
        sides:22,steps:3,shape:tube.shape,
        map:finish(s,d.moth?coat(d):horn(d),links.length-1),
    });
    const part=(t,r,dy)=>{
        const pt=toe(t,r*(d.moth?1.09:1.31));
        pt[1]=mix(b,g-w*.463,dy);
        return pt;
    };
    s.sweep("pad",sweepPath([part(-.17,.23,-.169),part(.04,.652,.179),part(.31,.53,.843),
        part(.56,.61,1),part(.698,.444,.956),part(.817,.238,1)]),foot,{
        sides:14,steps:3,shape:p=>{p.y=Math.min(p.y,g);},
        map:finish(s,coat(d),5),
    });
    for(const j of [-1,1]){
        const nail=(t,y,r,o)=>{
            const pt=toe(t,r);
            pt[1]=g-w*y;
            pt[4]+=w*j*o;
            return pt;
        };
        const curve=[nail(.541,.496,.292,.296),nail(.743,.753,.392,.581),
            nail(.912,.721,.221,.814),nail(1,.431,.157,.912),nail(1.079,.037,.031,.959)];
        s.sweep("tip",sweepPath(curve),foot,{
            sides:12,steps:3,map:finish(s,d.moth?horn(d):"chalk",4),
        });
    }
}

function shell(s,d){
    const [x,y,z,q]=d.thorax;
    s.joint("thorax","root",x,y);
    s.joint("abdomen","thorax",z,q);
    s.joint("chest","thorax",...d.collar.slice(0,2));
    s.joint("neck","thorax",...d.pivot);
    s.joint("head","neck",...d.pivot);
    const skin=p=>bind([[z-92,"abdomen"],[z+17,"thorax"]],p.z);
    const rings=d.shell.map(([x,a,b,w])=>[x,b,x,a,w]);
    s.sweep("shell",rings,skin,{
        sides:40,steps:4,shape:p=>{
            const keel=.047*p.radius*Math.cos(3*p.a);
            p.y-=keel;
            p.d*=1+.053*Math.sin(p.a*4)*p.c;
        },
        map:finish(s,coat(d),rings.length-1),
        groom:d.moth?{count:2221,style:(t,c,l)=>t>.559&&t<4.812?{along:-1,across:.271*l,length:26,lift:.712}:null}:null,
    });
    if(!d.moth){
        // Curl the leading rim into its shoulder. The upper and lower lips
        // converge inside the thorax, including at battle resolution.
        const rows=rings.slice(0,7).map(([x,b,,a,w],j)=>j===6?
            [x-12,mix(a,b,.67),x-12,a+16,w*.733]:[x,mix(a,b,.77),x,a-5,w*1.06]);
        s.sweep("elytra",rows,skin,{
            sides:44,steps:4,shape:p=>{
                const groove=smooth((p.c-.929)/.071);
                p.y+=4*groove;
                p.z-=10*smooth((2.377-p.t)/2.377);
                p.z-=48*smooth((p.t-3.51)/2.111)*(1-p.c)*.51;
                p.y-=12*Math.sin(Math.PI*p.t/6);
            },
            map:p=>s.wild(coat(d),.066+.875*Math.acos(p.c)/Math.PI,.063+.145*p.t),
        });
        if (d.rhino) {
            // A stitched red border runs around the lower edge of the shell.
            // It shares the hinge between thorax and abdomen.
            const hem=rings.map(([x,b,,a,w])=>[x,mix(a,b,.82),x,mix(a,b,.23),w*1.089]);
            s.sweep("piping",hem,skin,{
                sides:44,steps:3,
                shape:p=>{p.y+=.09*p.radius*Math.sin(3.1+p.t*.67);},
                map:finish(s,"crimson silk",hem.length-1),
            });
        }
    }
    s.sweep("neck",sweepPath(d.bridge),"thorax",{
        sides:28,steps:3,map:finish(s,d.moth?"ember down":coat(d),d.bridge.length-1),
    });
}

function helm(s,d){
    const [ex,y,,,f]=d.brow;
    const z=ex-26*f, r=f*(d.moth?71:d.stag?73:65);
    const [cx,cy,eye,span]=d.moth?[185,189,112,362]:d.stag?[183,201,111,362]:[312,352,197,627];
    const arch=d.moth?.551:.512;
    // Continuous curved brow, eye sockets, cheeks and mouth shield.
    const rows=[[-1.041,-.207,.012],[-.989,-.164,.369],[-.836,-.148,.68],
        [-.674,-.127,.848],[-.501,-.112,.946],[-.269,-.09,1.022],[-.157,-.073,1.049],
        [-.066,-.051,1.026],[.039,-.033,.997],[.146,-.004,.972],[.278,.036,.916],
        [.391,.051,.841],[.492,.121,.757],[.623,.13,.618],[.752,.173,.387],[.782,.23,.034]];
    s.sweep("skull",rows.map(([t,o,w])=>[z+r*(o-w),y+r*t,z+r*(o+w),y+r*t,w*r*1.053]),"head",{
        sides:64,steps:4,distanceSteps:2,chart:"skull",
        shape:p=>{
            const h=(p.y-y)/r,x=Math.abs(p.d)/r;
            const feature=(a,b,c,g)=>Math.exp(-(((x-a)/c)**2+((h-b)/g)**2));
            const eye=feature(.541,.029,.252,.192);
            const rim=feature(.509,-.174,.291,.087);
            const mouth=feature(0,.278,d.moth?.19:.363,.209);
            p.z+=r*smooth(p.c)*((d.moth?.161:.103)*mouth+.076*rim-(d.moth?.022:.063)*eye+.275*(1-p.c));
        },
        map:(p,rear)=>{
            if(rear)return s.wild(coat(d),.062+.87*Math.acos(p.c)/Math.PI,.057+.059*p.t);
            const t=(p.y-y)/r;
            const across=Math.min((cx-eye)*Math.acos(p.c)/arch,span*.368);
            return s.wild("en face",(cx-across)/span,cy/span+(d.moth?.506:.478)*t);
        },
        blend:p=>Math.max(smooth((.531-p.c)/.262),smooth((5.546-p.t)/2.346),smooth((p.t-12.13)/1.78)),
    });
    if(d.stag) {
        const row=(h,a)=>[z-(a+.147)*r,y+r*h,z+(a+.047)*r,y+r*h,(a+.109)*r];
        s.sweep("headband",[row(-.654,.73),row(-.59,.991),row(-.555,1.059),
            row(-.47,1.086),row(-.403,1.055),row(-.316,1.09),row(-.252,1.102),
            row(-.172,1.113),row(-.143,1.077),row(-.121,.99)],"head",{
            sides:52,steps:3,distanceSteps:2,
            shape:p=>{p.y+=r*(.047*p.s-.003*p.c+.042*Math.sin(2*p.a+.416*p.t));},
            map:p=>s.wild("crimson silk",.499+.417*p.s,.052+.097*p.t),
        });
        browClasp(s,{z,y:y-33,f:1,depth:99,width:27,height:13,drop:3,slope:.063,bend:.005,seat:10},
            {iron:"blue steel",rim:"gilt",crest:"sun coin"});
        bow(s,"head",[z-.711*r,y-.428*r,-.967*r],1.85,["ruby","ruby"],97,-9,-1);
    }
}

function mandibles(s,d){
    if(d.stag){
        for(const [side,sign] of pairs){
            const blade=curvedSkin(d.stag.map(([z,y,r,l])=>[sign*l,y,z,r]),[0,0,1]);
            s.sweep("antler."+side,blade.rows,"head",{
                sides:26,steps:4,shape:blade.shape,map:finish(s,horn(d),6),
            });
            for(const [i,[z,y,w,l]] of d.teeth.entries()){
                const spur=(t,r)=>[z+t*23,y-t*(i===0?21:9),r*w,r*w*.841,sign*(l-t*(i===0?50:35))];
                s.sweep("spur",sweepPath([spur(-.142,.855),spur(.062,1.074),spur(.51,.692),spur(1,.061)]),"head",{
                    sides:16,steps:3,map:finish(s,horn(d),3),
                });
            }
        }
    }
    if(d.rhino){
        s.sweep("horn",sweepPath(d.rhino),"head",{sides:28,steps:4,
            map:finish(s,coat(d),d.rhino.length-1)});
        const crown=[[340,1125,29],[353,1060,42],[368,1021,36],[377,976,27],
            [385,946,21],[395,916,19],[401,898,15],[403,889,3]];
        s.sweep("spike",sweepPath(crown),"thorax",{
            sides:28,steps:4,map:finish(s,coat(d),7),
        });
        for (const [,sign] of pairs) {
            const row=(z,y,x,w)=>[z,y,w,.86*w,x*sign];
            s.sweep("spur",sweepPath([row(372,997,11,18),row(380,983,26,14),
                row(384,964,39,8),row(384,956,45,.1)]),"thorax",{
                sides:16,steps:3,map:finish(s,horn(d),3),
            });
            s.sweep("fork",sweepPath([row(389,931,6,13),row(397,906,11,16),
                row(408,884,17,11),row(418,864,29,6),row(428,856,41,.22)]),"thorax",{
                sides:16,steps:3,map:finish(s,coat(d),4),
            });
        }
        // A rolled silk sash between the elytra and the tall, forked horn.
        const belt=[[310,1147,81,95],[311,1147,108,118],[322,1144,112,125],
            [344,1143,107,121],[351,1140,112,122],[360,1138,106,115],[365,1138,78,77]];
        s.sweep("horn sash",sweepPath(belt),"thorax",{
            sides:44,steps:3,shape:p=>{p.z+=p.c*24+3*Math.sin(p.a*4.4+p.t);},
            split:p=>p.t>=4&&p.t<5,
            map:(p,edge)=>s.wild(edge?"gilt":"crimson silk",.491+.45*p.c,.05+.148*p.t),
        });
        for(const sign of [-1,1]){
            clasp(s,"thorax",[337,1137,119*sign],21,"thunder crest","gilt",[sign,0,.13]);
        }
    }
}

export function beetle(pet,low){
    const s=sculpt(pet,low),d=pet.design;
    if(d.crab) shield(s);
    else {
        shell(s,d);
        helm(s,d);
        mandibles(s,d);
        if(d.moth)clasp(s,"thorax",[497,455,0],25,"topaz","blue steel",[0,.37,1],.842,"ember clasp");
    }
    for(const [side,sign] of pairs){
        for(let i=0;i<d.legs.length;i++)tarsus(s,d,side,sign,i);
        if(d.moth)pinions(s,side,sign);
        if(d.crab)pincers(s,side,sign);
    }
    return s.finish();
}
