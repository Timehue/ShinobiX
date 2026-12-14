type Point={col:number;row:number};
/** The task still targets its actual ground cell. Only an overlapping button
 * moves, with a visible tether, leaving both the person and work accessible. */
export function lifeWorkMarker(tile:number,point:Point,actors:readonly Point[]=[],guide=true){
    /** Only open work earns an edge pointer. A finished or lapsed story stays
     * on its own ground cell, so it never tugs at the player from afar. */
    const target={col:tile%12,row:Math.floor(tile/12)},x=target.col-point.col,y=target.row-point.row,scale=guide?Math.max(1,Math.abs(x)/4.5,Math.abs(y)/4.5):1;
    let anchor={col:point.col+x/scale,row:point.row+y/scale},tether:undefined|{x1:number;y1:number;x2:number;y2:number};
    // On a connecting road the floating guide used to follow the player
    // straight down the tap lane. Keep it to one side until the board arrives.
    if (scale > 1 && (point.col < -.5 || point.row < -.5 || point.col > 11.5 || point.row > 11.5)) {
        if (Math.abs(anchor.row - point.row) < 1) anchor.row = point.row + (y > 0 ? 1 : -1);
        if (Math.abs(anchor.col - point.col) < 1) anchor.col = point.col + (x > 0 ? 1 : -1);
    }
    const distance=(a:Point,b:Point)=>Math.hypot(a.col-b.col,a.row-b.row);
    const hits=(actor:Point,p:Point)=>Math.abs(actor.col-p.col)<.98&&p.row>actor.row-1.75&&p.row<actor.row+.65;
    if(scale===1&&actors.some(actor=>hits(actor,target))){
        const options=[[1.1,0],[-1.1,0],[0,-1.1],[0,1.1],[1.1,-1.1],[-1.1,-1.1],[1.1,1.1],[-1.1,1.1],[2.2,0],[-2.2,0],[0,-2.2],[0,2.2]].map(([dx,dy])=>({col:target.col+dx,row:target.row+dy})).filter(p=>p.col>=0&&p.col<=11&&p.row>=0&&p.row<=11);
        const occupied=[...actors,point],clearance=(p:Point)=>Math.min(...occupied.map(actor=>distance(p,actor)));
        anchor=options.find(p=>occupied.every(actor=>!hits(actor,p)))??options.sort((a,b)=>clearance(b)-clearance(a))[0]??anchor;
        tether={x1:(target.col+.5)/12*100,y1:(target.row+.5)/12*100,x2:(anchor.col+.5)/12*100,y2:(anchor.row+.5)/12*100};
    }
    return{style:{left:`${(anchor.col+.5)/12*100}%`,top:`${(anchor.row+.5)/12*100}%`},offscreen:scale>1,angle:Math.atan2(y,x),tether};
}
