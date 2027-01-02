import { runner } from "./trail.mjs";
import { roundCheek, snout, buttonEar } from "./mammal-profiles.mjs";

// A cupped outer ear. The bases sit in front of the occipital ridge and
// the far rim stays above the fur whenever the head tilts to listen.
export const discEar = [[0,-17,1,3,57],[.047,-18,7,18,60],[.19,-19,14,29,61],
    [.4,-18,19,37,59],[.62,-14,17,39,54],[.84,-9,15,35,47],[1,-1,12,24,39],[1.26,1,9,14,31]];
const pin = discEar.map(([t,a,b,r,x])=>[t,a,b*.82,r*.8,x-7]);
const mouse = roundCheek.map(([z,y,h,w])=>[z,y,h*(z>21?.78:1),w*(z>21?.74:1)]);

export const scurry = [
    {
        id:"standard-15",frame:[0,22,634,3,377,398],
        brow:[551,104,619,127,32,1.078],face:[885,154,1004,207,751,16,139],
        body:[223,218,406,196,70],ground:349,hipWidth:29,shoulderWidth:27,
        profile:mouse,pinna:pin,earSlide:32,leather:[8,6,13,10,2],
        hind:[135,201,59,16,18],fore:[401,383,54,16,17],saddle:[212,326,433],
        plume:[[195,213,14],[141,235,16],[92,252,16],[49,237,15],[21,201,14],[18,155,12],
            [35,107,10],[75,70,8],[127,49,7],[173,52,5],[205,70,3],[216,89,1]],
        coat:{0:[721,154,115,120],2:[774,247,83,82],3:[418,133,36,29,true]},
    },
    {
        id:"standard-40",frame:[1,424,628,404,739,751],
        brow:[514,509,618,533,449,1.064],face:[841,532,1006,619,726,437,520],
        body:[227,589,399,579,64],ground:717,hipWidth:27,shoulderWidth:26,
        profile:snout,pinna:buttonEar,leather:[7,6,10,9,2],fineBill:true,tuckWrap:true,
        hind:[150,196,57,16,18],fore:[374,365,54,16,18],saddle:[246,307,421],
        hem:[[251,580],[267,575],[299,568],[325,573],[355,593],[365,576],[376,556],[393,552]],
        shoulderCloth:true,
        forePaint:[[528,385,16],[574,382,18],[608,381,26],[651,365,11],[704,374,9]],
        plume:[[207,584,11],[164,612,12],[121,638,10],[78,656,8],[42,660,7],[17,645,6],
            [16,608,5],[29,569,4],[60,534,3],[93,521,.5]],
        coat:{0:[765,492,47,66],2:[750,590,108,89],3:[383,527,40,27,true]},earRoot:53,
        tailLift:.128,
    },
    {
        id:"standard-41",frame:[4,762,605,750,1143,1147],
        brow:[519,883,583,903,791,1.101],face:[878,937,986,989,717,771,949],
        body:[232,988,405,976,68],ground:1120,hipWidth:30,shoulderWidth:28,
        profile:mouse,pinna:discEar,leather:[7,6,11,10,2],earSlide:31,
        hind:[142,208,63,15,19],fore:[401,382,51,16,19],saddle:[194,312,438],
        plume:[[188,983,9],[143,1011,10],[106,1019,10],[62,1007,9],[30,981,8],[19,940,7],
            [31,897,6],[60,864,5],[99,853,4],[140,863,3],[174,897,.4]],
        coat:{0:[718,956,96,67],2:[778,1009,99,98],3:[409,926,46,31,true]},
    },
    {
        id:"standard-42",frame:[2,1170,593,1160,1521,1536],
        brow:[515,1268,581,1293,1196,1.328],face:[867,1294,988,1344,745,1197,1273],
        body:[180,1350,395,1351,88],ground:1505,hipWidth:39,shoulderWidth:37,
        profile:roundCheek,pinna:buttonEar,leather:[8,7,14,12,1],stocky:true,stock:.927,brisket:.907,
        hind:[126,176,60,19,23],fore:[366,359,64,19,23],saddle:[176,303,425],
        plume:[[127,1359,18],[99,1374,25],[68,1396,33],[49,1412,33],[28,1421,20],[16,1428,.3]],
        coat:{0:[696,1277,145,121],2:[762,1384,123,113],3:[394,1309,42,32,true]},
        smoothTail:false,tailLift:.128,
    },
].map(d=>runner({pace:"pup",muzzle:"rodent",broad:true,slick:true,stock:.792,claw:.268,
    smoothTail:true,vibrissae:true,haunch:true,...d}));
