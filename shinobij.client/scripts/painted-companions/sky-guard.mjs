import { summitShoulder } from "./summit-armor.mjs";
import { clasp } from "./ironwork.mjs";
import { summitDress } from "./summit-dress.mjs";
import { cloth, guard } from "./companion-silk.mjs";
import { bind, mix, sculpt, smooth } from "./sculpt.mjs";
import { study, sweepPath } from "./trail.mjs";
import { branch, pair } from "./walker.mjs";
import { spar } from "./wing-spar.mjs";

export const skyGuard = [
    {
        id:"legendary-28", gargoyle:true,materials:{2:12,4:15,6:9}, dragon:true, pace:"guardian",
        frame:[0,0,998,0,887],width:1774,ground:839,hip:[349,550,75],shoulder:[667,544,103],
        knee:[398,652],hock:[277,701],ankle:[325,793],elbow:[565,651],wrist:[702,797],
        eye:[1415,479,1.592],brow:[827,448,126],
        ribs:[[257,548,24,22],[291,547,61,61],[348,546,88,94],[406,542,78,86],
            [468,564,61,73],[535,572,71,76],[604,558,98,102],[670,550,123,125],
            [723,529,87,91],[765,491,73,83],[823,487,41,61]],
        trail:[[334,546,31],[293,553,49],[245,560,41],[159,604,38],[85,613,34],[56,548,34],
            [92,471,32],[149,414,24],[205,402,22],[239,430,13],[220,478,.67]],
        wings:[[625,528,82],[582,421,155],[631,132,253],[82,415,428],[319,418,311],[490,482,229]],
        sparWidth:21,coat:{0:[290,156,121,53,true],8:[636,69,64,34,true]},
    },
    {
        id:"mythic-8",storm:true,materials:{2:13,4:14,6:8},cat:true,frame:[0,0,1005,0,887],width:1774,
        ground:815,hip:[354,489,71],shoulder:[613,540,90],
        knee:[388,608],hock:[234,659],ankle:[286,764],elbow:[547,650],wrist:[664,766],
        eye:[1392,471,2.132],brow:[777,481,112],
        ribs:[[289,471,21,27],[316,485,71,61],[355,487,81,94],[404,495,72,78],
            [452,511,59,54],[491,542,76,72],[553,539,105,98],[622,547,101,108],
            [683,546,86,91],[732,512,72,86],[791,507,46,64]],
        trail:[[339,448,23],[296,433,28],[223,436,32],[148,414,45],[102,336,56],[122,225,65],
            [219,149,69],[313,127,56],[408,139,47],[451,206,25],[416,274,1]],
    },
].map(d=>({...study(d),origin:[(d.hip[0]+d.shoulder[0])/2,d.ground],charts:{skull:[672,482]}}));

function body(s,d) {
    const g=d.gargoyle,look=summitDress[d.id];
    const [z,y]=d.hip,[u,v]=d.shoulder;
    s.joint("pelvis","root",z,y);
    s.joint("spine","pelvis",mix(z,u,.399),mix(y,v,.47));
    s.joint("chest","spine",u-51,v);
    s.joint("neck","chest",u+59,v-14);
    s.joint("head","neck",d.brow[0]-58,d.brow[1]+22);
    s.sweep("ribs",sweepPath(d.ribs),[[0,"pelvis"],[2.4,"pelvis"],[4.2,"spine"],
        [6.296,"chest"],[7.47,"chest"],[9.6,"neck"],[10,"head"]],{
        sides:42,steps:4,
        map:p=>s.wild(look.skin,.056+.895*p.t/10,.049+.912*Math.acos(p.c)/Math.PI),
    });
    if(!g)for(let i=0;i<3;i++){
        const fold=(t,w)=>[480+i*11+t,535-95*w,486+i*11+t,535+95*w,84*w];
        s.sweep("wrap",[fold(-8,.712),fold(-5,.928),fold(0,1),fold(6,.935),fold(8,.847)],
            "spine",{sides:28,steps:2,map:p=>s.wild("umber weave",.073+.207*p.t,.477+.399*p.c)});
    }
    // The cape folds under the angular jaw and falls to a triangular
    // point on the breast. Both tails emerge from the gathered back.
    const edge=(a,w)=>[u+94+a-41*w,v+4+119*w,u+94+a+53*w,v-127*w,(g?124:142)*w];
    function drape(p) {
        const breast=Math.max(0,-p.c)**4;
        p.y+=p.s*12+13*p.c+35*breast*(1-p.t/9)+14*Math.cos(p.a*2+.438*p.t);
        p.z+=p.c*11+(g?73:109)*breast+9.76*Math.sin(p.a*3+.487*p.t)
            +(g?0:23)*(p.t/9-.23);
        p.d+=(g?2:12)*p.s*Math.sin(2.26*p.t+.869*Math.cos(p.a*2));
    }
    const fold=edge(26,1.127);
    s.sweep("scarf",[edge(-56,.674),edge(-49,1.071),edge(-44,1.16),
        edge(-32,1.153),edge(-21,1.052),edge(-13,1.17),edge(-2,1.119),
        edge(9,1.178),fold,edge(31,.734)],
        [[0,"chest"],[6.88,"neck"]],{
            sides:44,steps:3,distanceSteps:2,
            shape:drape,
            map:p=>s.wild(g?"blue fold":"scarlet fold",.451+.396*p.s,.061+.097*p.t+.053*p.c),
        });
    // Tie the clasp to the eighth ring itself. A fixed offset from
    // the shoulder drifts off the pointed hem in the pounce.
    function hem(a) {
        const c=Math.cos(a),side=Math.sin(a);
        const p={a,c,s:side,t:8,d:fold[4]*side,z:mix(fold[0],fold[2],.5+.5*c),
            y:mix(fold[1],fold[3],.5+.5*c)};
        drape(p);
        return p;
    }
    const pin=hem(1.178*Math.PI);
    clasp(s,"neck",[pin.z+1,pin.y,pin.d-1],
        g?28:32,g?"topaz":"thunder crest","gilt",[-.627,.22,1],1,"sash brooch");
    s.joint("scarf","neck",u+32,v-76);
    for(const i of [0,1]){
        const r=(t,w)=>[u+76-t*(g?326:414)+14*i,v-87-i*(g?27:68)*t-t*(g?13:104)
            +Math.sin(t*6.211+3.2*i)*(g?19:38),w*(g?1.03:1.86),w*.297,(i?1:-1)*((g?24:63)+(g?76:148)*t)];
        const start=r(0,9);
        if(d.storm){
            // Sew into the fold. A fixed neck offset clears the back
            // of the cape during a deep bow.
            const seam=hem(i?.459:-.459);
            start[0]=seam.z;
            start[1]=seam.y;
            start[4]=seam.d;
        }
        s.sweep("ribbon",sweepPath([start,r(.16,22),r(.394,17),r(.531,26),r(.766,19),r(1,.39)]),
            [[0,"neck"],[1.795,"scarf"]],{sides:14,steps:3,
                map:cloth(s,look.scarf,5),
            });
    }
}

function feet(s,d,side,sign,front){
    const g=d.gargoyle,look=summitDress[d.id];
    const [z,y,l]=front?d.shoulder:d.hip;
    const [k,h]=front?d.elbow:d.knee,[a,b]=d.hock;
    const [u,v]=front?d.wrist:d.ankle;
    const x=l*sign, r=front?(g?67:56):g?69:64;
    const end=front?"front":"hind";
    const joint=front?"chest":"pelvis";
    const upper=end+"_upper."+side,lower=end+"_lower."+side,paw=end+"_paw."+side;
    const hock="hock."+side;
    s.joint(upper,joint,z,y,x);
    s.joint(lower,upper,k,h,x);
    if(!front)s.joint(hock,lower,a,b,x);
    s.joint(paw,front?lower:hock,u,v,x);
    const A=(t,w,c=.904)=>[mix(z,k,t),mix(y,h,t),r*w,r*w*c,x];
    const B=(t,w,c=.878)=>[mix(k,front?u:a,t),mix(h,front?v:b,t),r*w,r*w*c,x];
    const C=(t,w)=>[mix(a,u,t),mix(b,v,t),r*w,r*w*.834,x];
    const points=[A(-.469,.46),A(-.292,.911),A(.062,1.087),A(.287,1.106),
        A(.472,.968),A(.763,.864),A(1,.679),B(.209,.813),B(.416,front?.803:.659),B(.663,.556),
        B(.817,.538),B(1,.492),...(front?[B(1.147,.391)]:[C(.271,.513),C(.617,.438),C(1,.429),C(1.21,.355)])];
    const hinges=[[0,joint],[1.512,upper],[4.251,upper],[7.182,lower],...(front?
        [[9.6,lower],[12,paw]]:[[9.836,lower],[11.877,hock],[13,hock],[15,paw]])];
    const skin=(p,leg)=>{
        const t=leg?(p.t-6)/(points.length-7):p.t/6;
        return s.wild(look.skin,.045+.903*Math.acos(p.c)/Math.PI,.055+.743*t+.044*p.s);
    };
    const line=sweepPath(points);
    if(front)summitShoulder(s,look.shoulder,sign,line,hinges);
    s.sweep(upper,line,hinges,{
        sides:28,steps:4,map:skin,split:p=>p.t>=6,
        shape:p=>{
            const q=.05*Math.sin(3*p.a+2.37*p.t);
            p.z+=r*q*p.c;p.d+=r*q*p.s;
        },
    });
    if(!g){
        const band=front?B:C;
        s.sweep("binding",sweepPath([band(.49,.471),band(.524,front?.773:.561),
            band(.643,.643),band(.69,.623),band(.751,.626),band(.895,.568),band(.923,.39)]),
            front?lower:hock,{sides:22,steps:3,map:p=>s.wild("pale fold",.048+.895*Math.acos(p.c)/Math.PI,.056+.147*p.t)});
        for(const j of [-1,0,1]){
            const tuft=(t,q)=>[mix(k,front?u:a,.43)-74*t,(front?h+49:h+26)+t*(j*24-34),q,.667*q,x+j*19];
            s.sweep("tuft",sweepPath([tuft(0,13),tuft(.287,19),tuft(.654,12),tuft(1,.25)]),lower,{
                sides:12,steps:2,map:p=>s.wild(look.shade,.513+.424*p.c,.089+.267*p.t),streak:[.498,.77],
            });
        }
    }
    const w=front?66:56, rise=d.ground-v;
    const pad=(t,q,l)=>[u+t*w,d.ground-l*rise,q*rise,q*w,x];
    s.sweep(paw,sweepPath([pad(-.641,.171,.996),pad(-.401,.772,.902),pad(.096,1,1.027),
        pad(.476,.842,.893),pad(.827,.732,.746),pad(1.009,.469,.57),pad(1.099,.166,.539)]),paw,{
            sides:24,steps:3,
            shape:p=>{p.y=Math.min(d.ground,p.y);},
            map:p=>s.wild(look.skin,.46+.388*p.c,.068+.138*p.t),
        });
    for(const i of [-1,0,1]){
        const claw=(t,h,r)=>[u+w*t*(1-.096*Math.abs(i)),d.ground-rise*h,r*w,r*w*.886,x+i*w*(.438+.191*t)];
        s.sweep("toe",sweepPath([claw(.279,.789,.181),claw(.548,.711,.359),claw(.797,.678,.419),
            claw(1.058,.536,.354),claw(1.216,.464,.194),claw(1.234,.512,.048)]),paw,{
            sides:16,steps:2,map:p=>s.wild(look.skin,.46+.392*p.c,.091+.134*p.t),
            shape:p=>{p.y=Math.min(p.y,d.ground);},
        });
        s.sweep("talon",sweepPath([claw(.946,.655,.126),claw(1.066,.691,.238),
            claw(1.186,.621,.248),claw(1.398,.421,.174),claw(1.56,.041,.009)]),paw,{
            sides:12,steps:3,map:p=>s.wild("chalk",.484+.405*p.c,.056+.213*p.t),
        });
    }
}

function face(s,d) {
    const [z,y,r]=d.brow,g=d.gargoyle,look=summitDress[d.id];
    const [cx,cy,px]=look.eye;
    const ring=[[-1.164,-.126,.059,.065],[-1.072,-.147,.456,.593],
        [-.883,-.126,.731,.801],[-.658,-.131,.932,.926],[-.429,-.112,1.048,1.058],
        [-.268,-.063,1.082,1.071],[-.107,-.061,1.034,1.023],[.073,-.031,.993,1.031],
        [.212,-.013,.963,1.002],[.339,.021,.953,.938],[.438,.061,.924,.81],
        [.53,.079,.866,.743],[.591,.14,.835,.634],[.709,.271,.582,.463],[.776,.376,.167,.194]];
    s.sweep("skull",ring.map(([h,a,b,c])=>[z+r*(a-b),y+r*h,z+r*(a+b),y+r*h,r*c]),"head",{
        sides:74,steps:4,distanceSteps:2,chart:"skull",
        shape:p=>{
            const x=Math.abs(p.d)/r,t=(p.y-y)/r;
            const section=(a,b,c,h)=>Math.exp(-(((x-a)/c)**2+((t-b)/h)**2));
            const eye=section(g?.481:.433,.043,.183,.093);
            const ridge=section(.473,-.154,.362,.126);
            const nose=section(0,.337,.129,.119);
            const muzzle=section(0,.38,g?.579:.396,.278);
            const chin=section(.147,.61,.284,.127);
            p.z+=r*smooth(p.c)*((g?.29:.453)*muzzle+.077*nose+.086*ridge-.062*eye+.107*chin);
            p.z+=r*smooth((p.c-.093)/.508)*(1-p.c)*.417;
        },
        map:(p,back)=>{
            const a=Math.acos(p.c),t=(p.y-y)/r;
            if(back)return s.wild(look.skin,.065+.87*a/Math.PI,.057+.057*p.t);
            const reach=Math.min(a*(cx-px)/(g?.544:.456),g?131:116);
            const across=g?1:1+.7*smooth((t-.143)/.547);
            return s.wild("en face",(cx-reach*across)/362,(cy+(g?152:t<0?164:111)*t)/362);
        },
        blend:p=>Math.max(smooth((.489-p.c)/.322),smooth((2.712-p.t)/2.5),smooth((p.t-12.88)/1.06)),
    });
    for (const [side,sign] of pair){
        const e="ear."+side;
        s.joint(e,"head",z-14,y-22,sign*78);
        const point=(a,b,c,w)=>[sign*r*a,y+r*b,z+r*c,r*w];
        branch(s,"ear",[point(.597,.124,-.421,.222),point(.848,-.127,-.226,.372),
            point(1.146,-.296,-.174,.316),point(1.331,-.569,-.239,.261),
            point(1.51,-.928,-.341,.173),point(1.583,g?-1.236:-1.508,-.438,.013)],
            [[0,"head"],[1.937,e]],(p,inner)=>s.wild(inner?"ruby":look.skin,.491+.4*p.s,.082+.171*p.t),
            {sides:24,steps:4,split:g?null:(p,q)=>p.c+q.c>1.111});
        const q=g?.925:.747;
        branch(s,"horn",[point(.329,-.439,.381,.216*q),point(.538,-.634,.424,.334*q),
            point(.754,-.889,.348,.344*q),point(.877,-1.183,.265,.264*q),
            point(.854,-1.479,.176,.153*q),point(.767,-1.71,.127,.081*q),point(.648,-1.903,.044,.006)],
            "head",p=>s.wild(look.edge,.487+.422*p.c,.936-.147*p.t),
            {sides:18,steps:3,streak:[.58,g?.304:.351,.181,.861]});
        for(let j=0;j<(g?3:6);j++){
            const sprout=(t,w)=>point(.623+t*(.816+.167*Math.sin(j*5.9)-.032*j),
                -.291+.153*j+(.174*j-.631)*t+.111*Math.sin(4.315*t+2*j),.534-t*(1.064+.106*j),w);
            branch(s,"cheek fan",[sprout(0,.116),sprout(.214,.231),sprout(.5,.256),
                sprout(.784,.126),sprout(1,.004)],"head",
                p=>s.wild(j%2?look.skin:look.shade,.487+.421*p.c,.934-.214*p.t),
                {sides:14,steps:3,streak:j%3===0?[.48,.226]:undefined});
        }
    }
    if(g){
        for(let i=0;i<3;i++){
            const row=(t,w)=>[z+49-i*35-103*t,y-57-i*12-74*t,w,w*1.308];
            s.sweep("brow scale",sweepPath([row(0,15),row(.229,41),row(.49,38),row(.79,24),row(1,1)]),
                "head",{sides:10,steps:2,map:p=>s.wild(look.edge,.49+.421*p.s,.068+.214*p.t)});
        }
    }else{
        s.joint("mane","neck",z-49,y-31);
        for(let j=0;j<2;j++)for(let i=-5;i<=5;i++){
            const a=i*.347+.132*j;
            const tuft=(t,w)=>{
                const reach=66+96*t+31*Math.sin(Math.PI*t);
                return [z-32*j+46-t*(202+62*j+34*Math.sin(i*5)),
                    y-22-reach*Math.cos(a)+23*Math.sin(t*6.512+i)-26*j,
                    w,w*.841,reach*Math.sin(a)+31*t];
            };
            s.sweep("crown lock",sweepPath([tuft(0,18),tuft(.211,36),tuft(.41,39),tuft(.639,27),tuft(.819,16),tuft(1,.13)]),
                [[0,"head"],[3,"mane"]],{sides:14,steps:3,streak:i%4===0?[.412,.762]:[.586,.079],
                    map:p=>s.wild(i%3?look.shade:look.skin,.486+.31*p.c+.034*i,.1+.145*p.t+.047*p.s)});
        }
        const band=(h,w)=>[z-w-8,y+h,z+w-2,y+h,w*1.063];
        s.sweep("crown plate",[band(-72,99),band(-67,118),band(-61,123),band(-49,125),
            band(-37,128),band(-25,123),band(-21,104)],"head",{
            sides:48,steps:3,shape:v=>{v.y+=5.1*v.s+3.49*Math.cos(v.a*2+.938*v.t);},
            map:v=>s.wild(look.edge,.052+.871*Math.acos(v.c)/Math.PI,.032+.148*v.t),
        });
        guard(s,z+84,y+13,2.09,.134,"thunder crest",5.921);
    }
}

function tail(s,d) {
    const path=d.trail,look=summitDress[d.id];
    s.joint("tail_1","pelvis",path[0][0],path[0][1]);
    s.joint("tail_2","tail_1",path[3][0],path[3][1]);
    s.joint("tail_3","tail_2",path[6][0],path[6][1]);
    const skin=[[0,"pelvis"],[1.2,"tail_1"],[2.3,"tail_1"],[4.33,"tail_2"],[5.29,"tail_2"],[7.57,"tail_3"]];
    s.sweep("tail",sweepPath(path),skin,{sides:28,steps:5,distanceSteps:2,
        map:p=>s.wild(look.skin,.509+.44*p.c,.053+.898*p.t/(path.length-1)),streak:[.493,d.gargoyle?.419:.631]});
    if(d.gargoyle)return;
    for(let i=2;i<9;i++)for(const j of [-1,0,1]){
        const [z,y,r]=path[i],[u,v]=path[i+1];
        const length=Math.hypot(u-z,v-y);
        const a=(u-z)/length,b=(v-y)/length;
        const tuft=(t,q)=>{
            const bend=r*(.491+.91*t+.523*Math.sin(t*3.729));
            return [z+t*a*r*(2.096+.411*Math.sin(i*2.44+j)+.79*t)+b*bend,y+t*b*r*(2.096+.411*Math.sin(i*2.44+j)+.79*t)-a*bend,q*r,q*r*.886,
                j*r*(.419+.58*t)+j*Math.sin(i*3.26)*t*19];
        };
        const w=()=>bind(skin,i);
        s.sweep("brush",sweepPath([tuft(0,.233),tuft(.239,.489),tuft(.444,.511),
            tuft(.651,.316),tuft(.813,.183),tuft(1,.019)]),w,{
            sides:12,steps:3,map:p=>s.wild(look.shade,.569+.252*p.c-.099*j,.09+.154*p.t+.031*p.s),
            streak:(i+j)%4===1?[.46,.937]:[.583,i>6?.653:.096],
        });
    }
}

export function sentinel(pet,low) {
    const d=pet.design,s=sculpt(pet,low);
    body(s,d);
    face(s,d);
    for(const [side,sign] of pair){
        for(const fore of [true,false])feet(s,d,side,sign,fore);
        if(d.wings)spar(s,d,side,sign);
    }
    tail(s,d);
    return s.finish();
}
