import { birdStudy } from "./avian.mjs";

// A sinuous neck rises through the knot of each shawl. These small
// radii are independent of the body width and of the length of the legs.
function wader({z,y,foot,x=0,k=.512,sag=0,stretch=0, ...bird}) {
    const delta=y-30, anchor=foot-373;
    const spine=[[140,166,184,12],[181,138,204,28],[214,124,219,39],[252,121,225,52],
        [288,125,220,50],[322,126,206,47],[345,133,186,32],[354,143,174,19],[358,151,162,5]];
    const neck=[[314,175,24],[343,156,33],[357,127,27],[370,114,19],[375,100,16],
        [372,85,14],[361,71,13],[356,56,12],[360,43,14],[377,35,15],[388,31,6]];
    return birdStudy({
        ...bird,ground:foot,crane:true,rook:true,
        back:spine.map(([a,h,b,r])=>[a+x,h+delta,b+delta,r]),
        collar:[363+x,126+delta,31,.375],leg:[268+x,195+delta,242+x,267+anchor,247+x,24,16,5.1],
        skull:[z+stretch,y+sag,478+stretch,y+15+sag,k],
        neck:neck.map(([a,b,r],i)=>[a+x+(z-388-x)*Math.min(1,i/8)+stretch*Math.max(0,(i-7)/3),b+delta+sag*Math.max(0,(i-4)/6),r+(i===9?3:0)]),
        wing:[314+x,151+delta,49,190+x,175+delta,246+x,148+delta,60+x,252+delta],
        fan:[214+x,164+delta,77+x,286+delta,16,54,46],
        train:1,tailLift:.098,bill:[.06,.815],
    });
}
export const waders=[
    {
        id:"standard-14",frame:[41,2,512,4,382,382],z:388,y:30,foot:374,period:1.141,
        face:[752,92,974,186,833,139],resolution:3.018,depth:.944,
        coat:{0:[642,57,62,54],2:[624,106,49,99],3:[333,123,30,17,true],9:[199,171,54,27,true]},
        flight:[133,167,96,56],shoulder:[241,129,55,27],
        nape:[636,74,73,65,37,16],cap:.36,crown:[734,46,48,18],
    },
    {
        id:"rare-14",frame:[31,381,512,381,768,767],z:391,y:411,foot:754,period:1.092,
        face:[783,506,965,595,850,550],resolution:3.021,depth:.94,
        coat:{0:[660,442,78,61],2:[683,516,49,111],3:[335,501,29,17,true],9:[175,551,73,39,true]},
        flight:[114,555,108,48],shoulder:[249,510,56,27],
        nape:[589,455,105,89,59,37],cap:1.019,crown:[783,481,39,14],
    },
    {
        id:"legendary-14",frame:[26,762,496,765,1150,1153],z:383,y:792,foot:1139,k:.541,period:1.182,
        face:[795,855,985,941,867,896],resolution:2.92,depth:.921,
        coat:{0:[618,894,79,98],2:[705,883,57,118],3:[332,887,28,17,true],9:[178,950,71,28,true]},
        flight:[109,939,93,46],shoulder:[236,889,61,34],
        nape:[624,876,67,158,78,55],cap:.911,crown:[747,797,55,27],filaments:3,
    },
    {
        id:"standard-33",frame:[33,1148,511,1156,1536,1536],z:385,y:1173,foot:1525,sag:22,stretch:26,period:1.124,
        face:[775,1242,988,1335,856,1282],resolution:3.12,depth:.939,
        coat:{0:[668,1187,79,43],2:[676,1263,69,124],3:[331,1265,31,19,true],9:[174,1334,61,33,true]},
        flight:[149,1327,76,44],shoulder:[247,1278,51,32],
        nape:[665,1182,79,38,52,3],cap:.718,filaments:2,
    },
].map(wader);
