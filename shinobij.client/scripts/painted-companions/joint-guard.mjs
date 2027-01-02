import { bind, curve, mix } from "./sculpt.mjs";

// All three types of wrap follow the actual limb curve, including its
// side offset. A cap on a moving spar must use the same blend as the spar.
export function sleeveRow(path,t,k) {
    const [z,y,b,h,r,x=0]=curve(path,t),u=.5*(1-k);
    return [mix(z,b,u),mix(y,h,u),mix(b,z,u),mix(h,y,u),k*r,x,t];
}

export function jointGuard(s,part,line,bones,paints,a,b,offset=()=>0,peak=0,clearance=0,seal) {
    const [rim,field]=paints;
    const row=(t,k)=>{
        const p=sleeveRow(line,mix(a,b,t),k);
        p[5]+=offset(p[6]);
        return [...p,t,k];
    };
    const armor=[row(0,.889),row(.029,1.246),row(.096,1.313),row(.182,1.264),row(.24,1.17),
        row(.677,1.147),row(.773,1.188),row(.823,1.26),row(.944,1.242),row(1,.911)];
    function seatGuard(p,angle,station,t,k,relief=0) {
        const c=Math.cos(angle);
        const center=Math.max(0,c);
        const crest=peak*center**4;
        const front=peak*(.149*Math.cos(3*angle)+.047*Math.cos(6*angle));
        const seat=station+crest*(t-.428)+front-.087*c;
        // Fall back into the limb only at the hidden lip. The wide
        // face bridges the ridges on rock and crystal forearms.
        const lift=clearance*Math.min(1,Math.max(0,(k-.942)*6.3));
        const lip=relief?0:clearance*Math.max(0,1-Math.min(p.t,9-p.t)*1.25);
        const bevel=1+(k-1)*.526+.034*crest+.019*Math.cos(3*angle)+lift-lip+relief;
        const [z,y,u,v,r,x]=sleeveRow(line,seat,bevel);
        p.z=mix(z,u,.5+.5*c);
        p.y=mix(y,v,.5+.5*c);
        p.d=x+r*Math.sin(angle)+offset(seat);
        p.other=[seat];
    }
    s.sweep(part,armor,p=>bind(bones,p.other[0]),{
        sides:22,steps:2,
        // Deeply pointed rims on mineral bracers wrap into the arm.
        // A cap across the entire aperture can slice through the hand.
        closedEdges:clearance>0,
        // The long central point protects the knuckles. Taper both
        // rims toward the inside of the joint to keep the silhouette
        // of a bent foreleg, including for the mineral guardians.
        shape(p){
            if(!peak)return;
            seatGuard(p,p.a,...p.other);
        },
        split:p=>p.t<3||p.t>=7,
        map:(p,edge)=>s.wild(edge?rim:field,.5+.441*p.c,.064+.096*p.t),
    });
    if(!seal)return;
    // Raised seed-shaped inlay. Project its back into the cuff and
    // take the exact bone blend at each point around the curved lip.
    const facet=(t,w)=>[...sleeveRow(line,mix(a,b,t),1),t,w];
    const inlay=[facet(.174,.091),facet(.239,.482),facet(.371,1),
        facet(.426,.941),facet(.541,.637),facet(.713,.279),facet(.787,.024)];
    s.sweep("keystone",inlay,p=>bind(bones,p.other[0]),{
        sides:20,steps:2,
        shape(p){
            const [station,t,w]=p.other;
            const angle=seal.sign*.581+.451*w*p.s;
            const relief=.014+w*(.042+.191*p.c);
            seatGuard(p,angle,station,t,1.164,relief);
        },
        split:p=>p.t<1.17||p.t>=4.95||Math.abs(p.s)>.729||Math.abs(p.s)<.113,
        map:(p,edge)=>s.wild(edge?rim:seal.stone,.5+.438*p.s,.068+.144*p.t),
    });
}
