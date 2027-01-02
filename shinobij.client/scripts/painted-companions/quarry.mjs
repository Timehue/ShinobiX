import { bind, curve, mix, smooth } from "./sculpt.mjs";
import { sleeveRow } from "./joint-guard.mjs";

// The high cap rests on top of the deltoid, with a second articulated
// plate over the upper arm. Turn the inboard lip under the scarf.
export function mountainPlate(s,path,bones,sign,paints) {
    const [rim,enamel,iron]=paints;
    const rows=[
        [[.006,.17],[.086,.721],[.466,1.148],[1.124,1.337],[1.997,1.359],
            [2.764,1.352],[3.104,1.394],[3.286,1.399],[3.457,1.253],[3.346,.727]],
        [[1.874,.794],[2.135,1.104],[2.489,1.206],[3.291,1.244],[3.789,1.251],
            [4.066,1.29],[4.139,1.327],[4.31,1.338],[4.462,1.272],[4.359,.668]],
    ];
    for(const layer of [1,0]){
        const shell=rows[layer].map(([t,w])=>[...sleeveRow(path,t,w),w]);
        s.sweep("summit plate",shell,p=>bind(bones,p.other[0]),{
            sides:32,steps:3,distanceSteps:1,
            shape(p){
                const [t,w]=p.other, side=sign*p.s;
                const inner=smooth(-side);
                const flare=smooth(p.t/6);
                const drape=(side*.51+.228*side**3-.063*p.c)*flare;
                const station=t+drape;
                const [a,y,b,h,r,x]=curve(path,station);
                const span=(b-a)*.5;
                const lip=w*(1-.774*inner);
                // Keep the crown high and sweep the skirt away from the
                // forward swing of the elbow when the hand is raised.
                const lift=layer?0:1-smooth(p.t/4);
                const dome=lift*smooth(p.t/1.422);
                const arc=(span*lip+41*dome)*(.891-.051*p.c);
                p.z=(a+b)*.5+p.c*arc-13*flare-16*lift;
                p.y=mix(y,h,.5+.5*p.c*lip)-lift*21+14*inner+5*flare;
                p.d=x+sign*(r*.178+side*(r*lip+27*dome)+.409*r*inner+29*lift);
                p.other=[station];
            },
            split:p=>p.t>=6&&p.t<8,
            map:(p,gold)=>{
                const u=.5+.477*Math.cos(p.a+sign*.306);
                if(gold)return s.wild(rim,u,.071+.414*(p.t-6));
                return s.wild(layer?iron:enamel,u,.037+.146*p.t);
            },
        });
    }
}
