import { bind, mix, sculpt, smooth } from "./sculpt.mjs";
import { winterHead, winterFur, currentPlate, starPlate } from "./winter-paint.mjs";
import { broadLeg } from "./plantigrade.mjs";
import { sweepPath } from "./trail.mjs";

// A low forehead, broad zygomatic arch and a deep muzzle with a separate
// black nose. Project from the cheek towards the nose. The eye and the
// crease of the lip have separate projection scales and meet on the bridge.
function bearHead(s, pet) {
    const [ex, ey] = pet.head.eye;
    const [nx, ny] = pet.head.nose;
    const skull = [
        [454,1192,1262,46], [478,1163,1287,72], [506,1141,1301,86],
        [534,1131,1308,92], [562,1133,1311,91], [584,1141,1311,82],
        [601,1152,1310,72], [615,1160,1307,60], [627,1173,1304,53],
        [636,1191,1304,50], [648,1202,1302,52], [661,1213,1300,54],
        [675,1223,1296,49], [685,1229,1288,38], [690,1236,1280,24],
        [693,1246,1271,10], [694,1255,1267,2],
    ].map(([z,top,bottom,w])=>[z,bottom,z,top,w]);
    s.sweep("skull",skull,"head",{
        sides:56, steps:4, distanceSteps:2, chart:"skull",
        shape(v) {
            const cheek = Math.exp(-(((v.z-ex+38)/39)**2));
            const brow = Math.exp(-(((v.z-ex)/28)**2+((v.y-ey+20)/11)**2));
            const jaw = smooth((v.z-ex+12)/54);
            v.d *= 1 + .157*cheek*smooth((v.y-ey)/29) + .105*brow;
            v.d *= 1 + jaw*(.138-.077*v.c*v.c);
            v.d *= 1 - .112*jaw*Math.exp(-(((v.y-1272)/5.2)**2));
            v.y += 4.6*brow + jaw*5*smooth((v.c-.55)/.42);
        },
        map(v, back) {
            const z = v.z-ex, y = v.y-ey;
            if (back) return winterFur(s,.05+.89*v.t/16,.036+.91*Math.acos(v.c)/Math.PI);
            const bridge = Math.exp(-(((z-5)/39)**2+((y+5)/46)**2));
            const u = 2.07*z + 1.12*(64-Math.abs(v.d)) - 22*bridge;
            const socket = Math.exp(-((u/82)**2+(y/40)**2));
            const x = 390 + u*(1.02-.338*socket);
            const muzzle = smooth((z-13)/35);
            const mouth = smooth((y-6)/55);
            // Reserve the black leather for the nose mesh. Keep the
            // profile's painted lower lip running all the way to centre.
            const lip = 417+(y-65)*2.57;
            const h = 222+y*(2.24-.64*socket)+.095*u*socket;
            const pigment = mix(h,lip,mouth);
            const end = mix(526,562,smooth((pigment-366)/50));
            const pad = end - 14*Math.log1p(Math.exp((end-x)/14));
            return winterHead(s,pad,Math.min(485,pigment+10*muzzle*(1-mouth)));
        },
        blend: v => Math.max(smooth((4.27-v.t)/2.2),smooth((v.c-.74)/.25),
            smooth((-.57-v.c)/.36)*smooth((v.t-3.7)/2.5)),
        groom:{count:1570,style:(t,c,l)=>t<6.88 && (t<4.88 || c<-.52 || c>.34)
            ? {along:-1, across:.4*l, length:37-3.24*t,lift:.32,spread:.134} : null},
    });
    const nose = [
        [-28,14,9],[-17,24,15],[-5,32,22],[4,33,23],
        [11,30,20],[15,25,16],[18,14,10],[19.6,3,2],
    ].map(([z,w,h])=>[nx+z-5,ny+h,nx+z+5,ny-h,w]);
    s.sweep("snout", nose, "head", {
        sides:36,steps:3,distanceSteps:2,
        shape(v) {
            v.d *= 1+.23*v.c;
            const pit = ((Math.abs(v.d)-16)/7.5)**2+((v.y-ny)/5.6)**2;
            v.z -= 7*Math.exp(-pit)*smooth((v.t-2)/2.08) + 3;
            v.y += 2;
        },
        map:v=>winterHead(s,602-.932*Math.abs(v.d)-.4*Math.max(0,4-v.t),
            347+.975*(v.y-ny) - .27*Math.abs(v.d)),
    });
    for (const [side,sign] of [["L",1],["R",-1]]) {
        const joint = "ear."+side;
        s.joint(joint,"head",524,1164,sign*65);
        const rows = [[0,1,3,70],[.057,7,13,70],[.201,14,21,69],[.406,19,25,68],
            [.64,19,24,67],[.81,16,21,64],[1,14,16,62],[1.21,7,8,57]]
            .map(([u,len,w,x])=>[513-len+u*11,1112+u*59,513+len+u*11,1112+u*59,w,sign*x,u]);
        s.sweep(joint, rows, [[3,joint],[7,"head"]], {
            sides:24, steps:3, distanceSteps:2, split:(a,b)=>a.c+b.c>0,
            shape(v) {
                v.z -= Math.max(0,v.c)**3*v.radius*.833 + sign*(v.d-v.lateral)*.48;
            },
            map:(v,inner)=>inner ? winterHead(s,115-sign*v.s*v.radius*2.66,22+147*v.other[0])
                : winterFur(s,.5+.43*v.s,.12+v.other[0]*.62),
        });
    }
}

// Overlap raised lames across the spine and bind them to the same curve
// as the back. The broad painted rim sweeps up above the moving haunch.
function barding(s, torso) {
    const saddle = (z,cy,r,w)=>[z,cy+r,z,cy-r,w];
    const cover = [
        [37,1259,92,91],[51,1268,114,114],[125,1267,125,121],
        [225,1271,120,118],[301,1277,133,127],[382,1276,132,124],
    ];
    s.sweep("lining",cover.map(row=>saddle(...row)),torso,{
        start:-1.313,arc:2.626,sides:26, steps:3,
        map:v=>s.cloth(3,.06+.88*v.t/5,.09+.82*Math.abs(v.a)/1.313),
        shape(v) {v.y-= (12+14*Math.cos(v.t*1.3))*v.s*v.s;},
    });
    for (const [z,y,len,height,width,drop,cut] of [[50,1266,148,125,121,1.456,36],
        [149,1274,161,131,124,1.367,25],[255,1276,149,142,135,1.422,42]]) {
        const rim = (t,extra) => [...saddle(z+t*len,y,height+extra,width+extra),0,t];
        const shape = v=>{
            const u = v.other[0], j = v.a/drop;
            const edge = j*j, tip = Math.sin(Math.PI*u);
            v.y -= 6*u + edge*(cut*(1-tip) - 23*tip);
            v.z += edge*(8 - 19*tip) + 18*(1-v.c) + 13*Math.sin(2*Math.abs(v.a));
            v.d *= 1-.047*edge*(1-tip);
        };
        const arch = {start:-drop,arc:2*drop,shape};
        s.sweep(z===143 ? "mantle" : "ice plate",
            [rim(0,-12),rim(.014,2),rim(.046,8),rim(.31,7),rim(.66,1),rim(.91,-8),rim(1,-19)],
            torso,{...arch,sides:30,steps:3,distanceSteps:2,
                map:v=>currentPlate(s,.017+.967*v.other[0], .072+.906*Math.abs(v.a/drop))});
        s.sweep("rim",[rim(-.008,-15),rim(.019,6),rim(.056,9),rim(.086,7)],torso,
            {...arch,sides:28,map:v=>gild(s,v,3)});
    }
}

const gild = (s,v,steps=2)=>currentPlate(s,.07+.86*v.j/v.n,.941+.051*v.t/steps);
const blue = (s,v)=>currentPlate(s,.015+.97*v.j/v.n,.028+.948*v.t/4);

// A dark folded wrap sits inside the gorget, which tapers into a
// keystone at the brisket. The white wattle hangs over the top edge.
function gorget(s) {
    const collar = (z,r)=>[z+42,1253+r,z-42,1253-r,r*1.026];
    const neck = v=>bind([[390,"chest"],[478,"neck"]],v.z);
    s.sweep("wrap",[collar(397,101),collar(409,109),collar(422,116),collar(439,115),
        collar(449,111),collar(456,106),collar(466,98)],neck,{
        sides:32,steps:3,map:v=>s.cloth(3,.09+.83*Math.acos(v.c)/Math.PI,.05+.147*v.t),
        shape(v){v.y+=4*Math.sin(v.t*3.1+2*v.s);},
    });
    const bib = (y,z,w)=>[373,y,z,y,w];
    const arc = {start:-1.578,arc:3.156,sides:24,
        shape(v) {v.y-=v.t*6*v.s*v.s;v.z-=16*v.s*v.s;}};
    s.sweep("ice plate",[bib(1287,498,99),bib(1312,515,118),bib(1355,520,117),
        bib(1386,514,110),bib(1411,484,102)],"chest",{...arc,steps:3,map:v=>blue(s,v)});
    s.sweep("rim",[bib(1398,508,109),bib(1409,497,108),bib(1418,478,101)],"chest",{
        ...arc,shape(v){v.y-=26*v.s*v.s;v.z-=16*v.s*v.s;},map:v=>gild(s,v),
    });
    const jewel = (y,z,r)=>[z-41,y,z,y,r];
    s.sweep("crest plate",[jewel(1282,501,34),jewel(1308,524,58),jewel(1346,541,65),
        jewel(1379,535,51),jewel(1427,486,1)],"chest",{
        start:-1.74,arc:3.48,sides:20,steps:3,
        map:v=>starPlate(s,.017+.966*v.j/v.n,.03+.235*v.t),
    });
    s.joint("scarf","chest",443,1266,-96);
    const cords = [[449,1241,13,17,83],[451,1284,17,25,99],[436,1327,15,22,106],
        [445,1368,9,18,109],[439,1393,6,14,119]];
    s.sweep("scarf",sweepPath(cords.map(([z,y,r,w,x])=>[z,y,r,w,-x])),
        [[0,"neck"],[1,"chest"],[3.1,"scarf"]],{sides:14,map:v=>s.cloth(3,.5+.43*v.c,.04+.23*v.t)});
}

function pauldrons(s,side,sign) {
    const upper = "front_upper."+side;
    const cap = (y,z,len,w,offset)=>[z-len,y,z+len,y,w,sign*offset];
    const skin = v=>bind([[1195,"chest"],[1337,upper]],v.y);
    const arc={start:sign>0?-.102:Math.PI-.102,arc:Math.PI+.204,sides:22,
        shape(v){v.y-=36*v.c*v.c;v.z-=17*v.s*v.s;}};
    // Two shorter lower courses move with the foreleg. The enamelled
    // shoulder cap rides over both without cutting across the elbow.
    for (const [top,span] of [[1289,84],[1232,97]]) {
        const plate=(u,h,w)=>cap(top+88*u,367-22*u,span*h,span*w,65);
        s.sweep("ice plate",[plate(0,.58,.49),plate(.25,.86,.71),plate(.61,1,.913),
            plate(.92,1.04,.94),plate(1,.94,.88)],skin,{...arc,steps:3,map:v=>blue(s,v)});
        s.sweep("rim",[plate(.876,1.048,.943),plate(.942,1.032,.966),plate(1.019,.944,.893)],
            skin,{...arc,map:v=>gild(s,v)});
    }
    const raised = { ...arc, sides:32, shape(v) {
        v.y+=v.c*v.c*(24-8*v.t)-v.c*10;
        v.z-=16*v.s*v.s;
    }};
    s.sweep("crest plate",[cap(1146,363,43,49,52),cap(1167,362,86,74,63),
        cap(1211,361,117,97,74),cap(1266,358,110,99,76),cap(1309,344,86,91,76),
        cap(1326,342,72,88,74)],skin,{
        ...raised,steps:4,distanceSteps:2,
        map:v=>starPlate(s,.013+.974*v.j/v.n,.012+.196*v.t),
    });
    for (const [x,z,y,len,w] of [[95,350,1186,91,28],[125,351,1198,77,21],[147,331,1225,53,16]]) {
        const point=(u,r)=>[z-len*u*(.89+.44*u),y-len*u*(.79+.52*u),w*r,w*.622*r,sign*(x+u*23)];
        s.sweep("ice crystal",sweepPath([point(-.153,.33),point(.219,1),point(.5,.79),
            point(.743,.38),point(1,.013)]),"chest",{
            sides:10,steps:2,map:v=>starPlate(s,.5+.048*v.s,.419-.064*v.t),
        });
    }
    const forearm = v=>bind([[1345.57,upper],[1411.08,"front_lower."+side],
        [1441.9,"front_lower."+side],[1472.3,"front_paw."+side]],v.y);
    const band=(y,w)=>cap(y,351+Math.min(13,.49*(y-1406)),56*w,53*w,59);
    s.sweep("ice plate",[band(1397,1.066),band(1407,1.21),band(1421,1.08),band(1441,.948),
        band(1451,.814)],forearm,{sides:22,map:v=>currentPlate(s,.04+.91*Math.acos(v.c)/Math.PI,.025+.233*v.t)});
    for (const [y,w] of [[1407,1.21],[1442,.954]]) {
        s.sweep("rim",[band(y-6,w-.014),band(y,w+.04),band(y+6,w-.067)],forearm,{sides:20,map:v=>gild(s,v)});
    }
}

function iceArmour(s,torso) {
    barding(s,torso);
    gorget(s);
    pauldrons(s,"L",1);
    pauldrons(s,"R",-1);
}

function whiteCoat(s, pet, torso) {
    // Hindquarters rise above the shoulder. The brisket rolls under
    // the breastplate and meets the weight-bearing front legs.
    const body = [[-12,1244,1274,27], [1,1205,1324,65], [38,1166,1362,101],
        [101,1149,1384,116],[171,1157,1387,114],[261,1175,1393,107],
        [348,1168,1408,118],[395,1169,1412,124],[439,1181,1397,107],
        [476,1207,1364,74],[497,1250,1322,29]];
    s.sweep("torso",body.map(([z,top,base,w])=>[z,base,z,top,w]),torso,{
        sides:28, steps:4, chart:"chest",
        blend:v=>smooth((v.t-6)/3),
        map:v=>winterFur(s,.06+.87*v.t/10,.055+.89*Math.acos(v.c)/Math.PI),
        groom:{count:1120,style:(t,c,l)=>c<.09 || t<2.21
            ? { along:-.76, across:.63*l, length:26, spread:.178, lift:.24 } : null},
    });
    const neck = [[356,1173,1354,78], [397,1159,1360,105], [426,1153,1347,106],
        [462,1148,1333,102], [499,1150,1319,92], [537,1159,1309,82],
        [565,1171,1292,66],[583,1189,1263,44],[595,1204,1249,29]];
    const skin = v=>bind([[369,"chest"],[454,"neck"],[532,"head"]],v.z);
    s.sweep("ruff",neck.map(([z,top,base,w])=>[z,base,z,top,w]),skin,{
        sides:30,steps:4,chart:"ruff",
        blend:v=>.68*smooth((.46-v.c)/.96),
        map:v=>winterFur(s,.03+.94*v.t/8,.026+.948*Math.acos(v.c)/Math.PI),
        groom:{count:1330,style:(t,c,l)=>t>1.48 && t<7.7 ? {
            along:-1, across:.44*l, length:20+19*(1-t/8), lift:.36, spread:.15,
        } : null},
    });
    for (const [side,sign] of [["L",1],["R",-1]]) {
        broadLeg(s,pet,"hind",side,sign);
        broadLeg(s,pet,"front",side,sign);
    }
    s.joint("tail_1","pelvis",27,1241);
    s.joint("tail_2","tail_1",-22,1258);
    s.joint("tail_3","tail_2",-34,1294);
    s.sweep("tail",pet.tail,[[0,"pelvis"],[1,"tail_1"],[3,"tail_2"],[5,"tail_3"]],{
        sides:16,steps:3,map:v=>winterFur(s,.5+.43*v.s,.08+.16*v.t),
        groom:{count:298,style:()=>({along:1,across:0,length:19,spread:.144,lift:.35})},
    });
}

export function polarBear(pet,low) {
    const s = sculpt(pet,low);
    const {hind,fore,head} = pet;
    s.joint("pelvis","root",...hind.joint.slice(0,2));
    s.joint("spine","pelvis",242,1274);
    s.joint("chest","spine",...fore.joint.slice(0,2));
    s.joint("neck","chest",451,1243);
    s.joint("head","neck",head.back,head.eye[1]);
    const torso = v=>bind([[107,"pelvis"],[242,"spine"],[377,"chest"]],v.z);
    whiteCoat(s,pet,torso);
    bearHead(s,pet);
    iceArmour(s,torso);
    return s.finish();
}
