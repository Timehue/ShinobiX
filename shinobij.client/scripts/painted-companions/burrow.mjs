import { runner } from "./trail.mjs";
import { stoutJaw, roundCheek, blunt, snout, sailEar, buttonEar } from "./mammal-profiles.mjs";

export const burrow = [
    {
        id:"rare-45",pace:"guardian",frame:[13,25,600,0,383,396],muzzle:"wombat",socketTurn:11,profile:stoutJaw,heavyMantle:true,
        brow:[526,134,578,161,52,1.235],face:[857,172,957,228,729,8,92],
        body:[149,210,365,201,90],ground:369,leather:[18,23,38,44,1],haunch:true,
        hind:[124,147,82,25,33],fore:[339,351,78,26,34],
        saddle:[124,288,399],hipWidth:44,shoulderWidth:43,
        plume:[[96,199,13],[82,210,19],[73,223,22],[65,238,21],[64,254,10],[67,264,.2]],
        coat:{0:[692,131,111,117],2:[727,255,92,75],3:[376,132,33,45,true]},
    },
    {
        id:"standard-49",pace:"pup",frame:[2,397,600,398,735,745],muzzle:"marmot",socketTurn:7,profile:roundCheek,
        brow:[509,467,560,493,403,1.144],face:[855,473,977,516,740,407,487],
        body:[258,589,411,583,83],ground:718,leather:[11,9,18,16,1],pinna:buttonEar,haunch:true,
        hind:[205,246,73,22,29],fore:[414,399,66,22,27],
        saddle:[210,341,450],hipWidth:43,shoulderWidth:38,tailLift:.08,
        plume:[[204,578,18,19],[174,591,21,25],[152,608,24,29],[129,626,25,32],
            [109,642,23,31],[91,652,17,22],[77,656,11,13],[69,655,.8]],
        coat:{0:[713,501,128,118],2:[804,555,110,103],3:[416,510,47,28,true]},
    },
    {
        id:"rare-49",pace:"guardian",frame:[12,740,601,746,1118,1121],muzzle:"capybara",socketTurn:15,profile:blunt,tuckWrap:true,
        brow:[495,799,579,835,731,1.212],face:[825,835,985,908,729,755,837],
        body:[156,929,367,931,97],ground:1111,pinna:buttonEar,stocky:false,haunch:true,
        hind:[112,156,78,26,32],fore:[340,345,78,26,33],
        saddle:[81,246,424],hipWidth:43,shoulderWidth:44,stock:.97,
        plume:null, hindToes:3,
        coat:{0:[690,853,139,174],2:[680,866,160,183],3:[358,837,58,43,true]},
        hem:[[77,897],[111,869],[154,877],[175,932],[218,915],[278,909],[308,955],[358,925],[407,928]],
    },
    {
        id:"rare-47",pace:"hound",frame:[0,1119,630,1080,1536,1536],muzzle:"aardvark",profile:snout,tuckWrap:true,
        brow:[547,1247,614,1285,1123,.871],face:[846,1332,983,1420,723,1094,1289],
        body:[235,1328,397,1319,67],ground:1507,leather:[14,14,27,27,4],trumpet:true,
        pinna:sailEar,earSlide:116,earRoot:57,quartz:[260,1216,44,28],ridge:.64,
        hind:[169,207,66,23,25],fore:[374,366,62,22,25],
        saddle:[187,296,407],hipWidth:32,shoulderWidth:30,stock:.89,tailLift:.177,smoothTail:true,
        plume:[[196,1308,25],[161,1332,29],[131,1374,27],[103,1425,22],[73,1465,18],
            [41,1488,10],[12,1498,.35]],
        coat:{0:[692,1334,109,106],2:[748,1378,109,86],3:[430,1255,34,35,true]},
    },
].map(d=>runner({stock:1.06,stocky:true,broad:true,round:true,claw:.193,...d}));
