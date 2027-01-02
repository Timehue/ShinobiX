import { bind, mix } from "./sculpt.mjs";
import { clasp } from "./ironwork.mjs";
import { sleeveRow } from "./joint-guard.mjs";

// Only protect the front and sides. On the back of a neck the roll
// of the wings and the overlapping mane already protect the root.
export function dragonGorget(s,look,path,bones) {
    const {top,depth,dip,tiles,edge,storm,stone}=look.gorget;
    const bindAt=t=>bind(bones,t);
    const arc=storm?2.569:3.782;
    const inner=[[0,.931],[.106,1.109],[.223,1.174],[.679,1.191],
        [.745,1.228],[.93,1.227],[1,1.188],[.967,.933]];
    for(let i=tiles.length-1;i>=0;i--) {
        const at=top-depth*.849*i;
        const rows=inner.map(([t,k])=>[...sleeveRow(path,at-depth*t,k),k,t]);
        s.sweep("dragon gorget",rows,p=>bindAt(p.other[0]),{
            sides:28,steps:3,start:Math.PI-arc*.5,arc,
            shape(p){
                const [u,k,t]=p.other;
                const q=Math.abs(p.a-Math.PI)*2/arc;
                const drop=dip*Math.max(0,1-q)**(storm?1.17:2.13)*(.843+.157*t);
                const station=u-drop;
                const ring=sleeveRow(path,station,k-.058*i-.263*q**8);
                p.z=mix(ring[0],ring[2],.5+.5*p.c);
                p.y=mix(ring[1],ring[3],.5+.5*p.c);
                p.d=ring[4]*p.s;
                p.other=[station];
            },
            split:p=>p.t>=4||!storm&&p.t<2&&i===0,
            map:(p,trim)=>s.wild(trim?edge:tiles[i],.5+.916*(p.a-Math.PI)/arc,.041+.129*p.t),
        });
    }
    if(!stone)return;
    const t=top-depth*.534-dip*.927;
    const [z,y,,,r]=sleeveRow(path,t,1.243);
    clasp(s,()=>bindAt(t),[z,y,0],r*.311,stone,edge,[0,.362,1],.952,"dragon seal");
}
// These two animals bear their own mineral armor. Scallop each plate
// around the shoulder, with a luminous seam or a vein of old sandstone.
export function ridgePlates(s,path,bones,paints,m,sign,lava){
    const [field,rim]=paints;
    const arc=3.386;
    const axis=sign*Math.PI*.5;
    for(let i=1;i>=0;i--){
        const at=.241+i*1.772;
        const band=[[0,.902],[.074,1.178],[.367,1.243],[.703,1.236],
            [.83,1.272],[.909,1.283],[.984,1.229],[1,.902]];
        const rows=band.map(([t,k])=>[...sleeveRow(path,at+t*2.416,k),t,k]);
        s.sweep("ridge plate",rows,p=>bind(bones,p.other[0]),{
            sides:32,steps:3,
            start:axis-arc*.5,arc,
            shape(p){
                const [station,t,k]=p.other;
                const a=p.a-axis;
                const edge=Math.abs(a)*2/arc;
                const peak=1-.316*Math.cos(3*a)+.149*Math.cos(6*a);
                const u=station+t*(.597*peak-.843*edge);
                const lift=lava?.049*Math.sin(5*a):.067*Math.cos(4*a);
                const scale=k+lift-.123*i-.369*edge**6;
                const [z,y,b,h,r,x]=sleeveRow(path,u,scale);
                p.z=mix(z,b,.5+.5*p.c);
                p.y=mix(y,h,.5+.5*p.c)-p.c*m*.194;
                p.d=x+r*p.s;
                p.other=[u];
            },
            split:p=>p.t>=4&&p.t<6,
            map:(p,edge)=>s.wild(edge?rim:field,.502+.919*(p.a-axis)/arc,.028+.131*p.t),
        });
    }
}
