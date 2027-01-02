import { clasp } from "./ironwork.mjs";
import { mix } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// Chest pieces roll with the same cross sections and bone weights as the
// scales. Keep their edges high on the neck, clear of the tight belly turn.
export function riverCrown(s,d,look,row,skin) {
    const {plates,rim,stone,top,reach,dip,span,gem}=look.collar;
    const radius=row(top,1)[4];
    const lip=[[0,.966],[.083,1.121],[.198,1.173],[.412,1.16],
        [.702,1.194],[.822,1.217],[.934,1.223],[1,1.142],[.95,.987]];
    const turn=(a,t)=>{
        const front=Math.max(0,1-Math.abs(a-Math.PI)/1.45);
        if(d.crystal)return dip*Math.max(0,1-1.466*Math.abs(Math.sin(a*3)))*front*(.4+.6*t);
        if(d.horns)return dip*front**2+.084*Math.sin(2*a);
        return dip*front**1.73*(.646+.354*t);
    };
    const arc=span*Math.PI;
    for(let i=plates.length-1;i>=0;i--){
        const start=top-reach*(look.crescentRim?.809:.709)*i;
        const path=lip.map(([t,k])=>[...row(start-reach*t,k),k,t]);
        s.sweep("neck lamella",path,v=>skin(v.other[0]),{
            sides:32,steps:3,start:Math.PI-arc*.5,arc,
            shape(v){
                const [index,k,t]=v.other;
                const u=index-turn(v.a,t);
                const crest=.059*Math.cos(2*v.a);
                const ring=row(u,k+crest-(look.crescentRim?.022:.036)*i);
                v.z=mix(ring[0],ring[2],.5+.5*v.c);
                v.y=mix(ring[1],ring[3],.5+.5*v.c);
                v.d=ring[4]*v.s;
                v.other=[u];
            },
            split:p=>p.t<1||p.t>=5&&p.t<7,
            map:(v,edge)=>s.wild(edge?rim:plates[i],.04+.912*Math.abs(v.a-Math.PI)*2/arc,.049+.113*v.t),
        });
    }
    const station=top-reach*.551-turn(Math.PI,.551);
    const [z,y]=row(station,1.258), bone=()=>skin(station);
    clasp(s,bone,[z,y,0],radius*gem,stone,rim,[0,.281,1],d.crystal?.78:1,"river jewel");
    if(!look.crescentRim)return;
    // A crescent guard hugs the round stone from below. Both tips return
    // toward the scarf instead of sticking out into the jaw.
    const k=radius*gem;
    const moon=(a,r)=>[z+k*(.169-.381*Math.sin(a)**2),y+k*(.024+1.075*Math.cos(a)),
        r*k*1.163,r*k,1.042*k*Math.sin(a)];
    const blade=[moon(-2.486,.016),moon(-1.85,.178),moon(-1.233,.298),moon(-.611,.361),moon(0,.426),
        moon(.611,.361),moon(1.233,.298),moon(1.85,.178),moon(2.486,.016)];
    s.sweep("lunar cradle",sweepPath(blade),bone,{
        sides:20,steps:4,
        map:v=>s.wild(look.crescentRim,.048+.113*v.t,.5+.433*v.c),
    });
}
