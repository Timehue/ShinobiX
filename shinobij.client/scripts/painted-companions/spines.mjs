import { runner } from "./trail.mjs";
import { roundCheek, snout, buttonEar, sailEar } from "./mammal-profiles.mjs";

export const spines = [
    {
        id:"standard-46",frame:[64,34,574,1,375,375],muzzle:"hedgehog",profile:roundCheek,
        brow:[498,186,551,202,124,.988],face:[881,193,974,223,788,108,178],
        leather:[8,7,16,13,1],pinna:buttonEar,
        body:[212,226,375,235,66],ground:356,hipWidth:30,shoulderWidth:30,
        hind:[181,206,51,17,22],fore:[374,361,49,16,20],saddle:[212,310,402],
        plume:[[186,217,12],[165,235,21],[146,250,17],[133,265,12],[118,274,8],[108,280,.3]],
        quills:{dark:[179,155,66,47],light:[193,122,61,34]},
        coat:{0:[747,200,107,95],2:[783,239,95,82],3:[407,206,40,28,true]},
    },
    {
        id:"rare-48",frame:[3,384,586,379,782,756],muzzle:"porcupine",profile:roundCheek,brisket:.465,tuckWrap:true,
        brow:[516,551,567,568,482,1.102],face:[882,576,976,614,788,501,576],
        leather:[11,9,19,17,3],pinna:buttonEar,
        body:[217,610,391,621,74],ground:759,hipWidth:34,shoulderWidth:35,
        hind:[186,214,66,19,28],fore:[389,373,62,21,26],saddle:[218,323,419],
        plume:[[190,589,15],[163,603,23],[147,624,24],[134,641,21],[115,656,14],[94,672,.4]],
        quills:{long:true,dark:[188,483,106,69],light:[142,461,82,34]},
        coat:{0:[708,569,111,94],2:[795,637,119,78],3:[410,579,42,31,true]},
    },
    {
        id:"standard-47",frame:[1,791,628,750,1120,1128],muzzle:"armadillo",profile:snout,
        brow:[549,926,611,957,800,.91],face:[860,958,984,1026,737,759,903],
        leather:[8,8,14,10,1],pinna:sailEar,earSlide:62,
        body:[269,956,422,956,74],ground:1105,hipWidth:34,shoulderWidth:34,
        hind:[225,246,64,22,24],fore:[423,408,63,22,25],saddle:[255,354,452],
        plume:[[238,935,27],[204,949,36],[171,983,29],[133,1023,26],[99,1053,21],
            [69,1071,16],[39,1081,9],[16,1086,1]],
        coat:{0:[832,887,62,45],2:[725,951,114,96],3:[460,922,32,26,true]},
        tailLift:.151,smoothTail:true,slick:true,scales:{banded:true,tile:[267,859,38,92]},
    },
    {
        id:"standard-48",frame:[1,1160,637,1133,1505,1536],muzzle:"pangolin",profile:snout,tuckWrap:true,
        brow:[572,1273,624,1299,1208,.941],face:[889,1290,993,1348,756,1193,1266],
        noEar:true,leather:[9,8,14,14,1],
        body:[286,1313,441,1305,79],ground:1473,hipWidth:34,shoulderWidth:33,
        hind:[229,254,67,23,26],fore:[423,411,63,22,24],saddle:[282,374,468],
        plume:[[261,1297,37],[210,1329,51],[171,1358,47],[132,1391,38],[96,1410,33],
            [60,1430,26],[32,1454,15],[12,1474,.45]],
        coat:{0:[795,1217,83,44],2:[755,1312,89,139],3:[460,1296,51,38,true]},
        tailLift:.226,smoothTail:true,slick:true,scales:{tile:[245,1257,68,54]},
    },
].map(d=>runner({pace:"pup",broad:true,stocky:true,haunch:true,stock:.955,claw:.19,...d}));
